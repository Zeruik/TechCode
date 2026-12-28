// node tests/perf-packaged-desktop.mjs . 3.2.0 30 soak
// The optional window mode shows the test app without taking focus. Run on
// a dedicated Windows test desktop for visible-frame timing.
// Pass only a trusted, prepared TechCode checkout. Starts an isolated packaged
// Windows app. The loopback server produces fixed responses for UI measurements.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import {setTimeout as delay} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const [outTree,version,opt,phase='trial']=process.argv.slice(2)
assert(['2.11.2','3.0.0','3.0.1','3.1.0','3.1.7','3.2.0','3.2.1'].includes(version))
assert(['trial','series','idle','soak','window'].includes(phase))
const visible=phase==='window'
const optN=Number(opt)
assert(Number.isInteger(optN)&&optN>=1&&optN<=180)
const hash=raw=>createHash('sha256').update(raw).digest('hex')
const ref=fs.realpathSync(outTree),folder=path.join(ref,'out','TechCode')
assert.equal(path.basename(folder),'TechCode')
assert(fs.existsSync(path.join(ref,'package.json')))
assert.equal(JSON.parse(fs.readFileSync(path.join(ref,'package.json'),'utf8')).version,version)
const executablePath=path.join(folder,'TechCode.exe')
const asar=hash(fs.readFileSync(path.join(folder,'resources/app.asar')))
fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/perf-'))
const root=path.basename(base)
console.log('QA',root,version,phase,optN)
const proof={root,version,phase,optN,asar,at:new Date().toISOString(),cpus:os.cpus().length,arch:os.arch(),windows:os.release(),screen:'Electron packaged app, '+(visible?'shown':'hidden')+', 1120x780; OS storage caches not flushed; API is a loopback fixture',events:[],metrics:[],errors:[]}
const save=()=>fs.writeFileSync(path.join(base,'report.json'),JSON.stringify(proof,null,1))
const blob=path.join(base,'sha256-'+'b'.repeat(64)),details={format:'gguf'},model='testbench:demo'
fs.writeFileSync(blob,'GGUF')
let calls=0
const server=http.createServer(async(req,res)=>{
  let raw=''
  for await(const chunk of req) raw+=chunk
  if(req.url==='/api/tags')res.end(JSON.stringify({models:[{model,details,size:2500000}]}))
  else if(req.url==='/api/show')res.end(JSON.stringify({details,modelfile:'FROM '+blob,capabilities:['tools','thinking']}))
  else if(req.url==='/api/version')res.end('{"version":"0.13.0"}')
  else if(req.url==='/api/chat'){
    const text=JSON.stringify(JSON.parse(raw).messages?.at(-1))
    if(!text?.includes('仿真回读')){proof.errors.push('unexpected request');res.writeHead(400);res.end();return}
    calls++
    res.writeHead(200,{'content-type':'application/x-ndjson'})
    const hold=text.includes('等候停止')
    for(let i=0;i<(hold?180:3)&&!res.destroyed;i++){
      res.write(JSON.stringify({model,done:false,message:{role:'assistant',content:'合成样本'+i+'，无写入。'}})+'\n')
      await delay(hold?130:320)
    }
    if(!res.destroyed)res.end(JSON.stringify({model,done:true,message:{role:'assistant',content:'完成回读。'},eval_count:20,prompt_eval_count:400})+'\n')
  }else{res.writeHead(404);res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const service={kind:'ollama',model,url:'http://127.0.0.1:'+server.address().port,context:16384}
const line='先记录来源，核验日期；项目内的样本使用独立编号，分章节复核。'.repeat(6)
const seed=()=>{
  const profile=fs.mkdtempSync(path.join(base,'tmp-')),project=path.join(profile,'Project'),data=path.join(profile,'TechCode')
  fs.mkdirSync(project)
  const db=new Store(data,project)
  db.change({autoModels:false,autoTitles:false,language:'zh-CN',seenHighlights:version})
  db.select('local',model,service)
  for(let n=0;n<20;n++){
    db.project(project)
    const c=db.begin('合成任务 '+n+' 记录回读',[],{localService:service,effort:'none'})
    c.title='观察计划 '+n;c.titleSource='manual'
    const t=c.turns[0]
    Object.assign(t,{status:'done',items:[{kind:'text',content:'第 1 段 '+line}]})
    for(let i=2;i<=8;i++)c.turns.push({...t,id:t.id+'P'+i,prompt:'样本 '+i,items:[{kind:'text',content:'第 '+i+' 段 '+line}]})
    db.save(c)
  }
  assert.equal(db.history.size,20)
  db.ledger?.close()
  fs.writeFileSync(path.join(data,'update-state.json'),'{"auto":false,"autoDownload":false,"idleInstall":false}')
  return {data,profile}
}
let app,w,input,run,t0,once
const event=(op,s,note='')=>proof.events.push({run,op,ms:Math.round((performance.now()-s)*10)/10,note})
const met=async description=>{
 const {metrics,version:actual}=await app.evaluate(({app})=>({
   version:app.getVersion(),metrics:app.getAppMetrics().map(p=>[p.type,p.memory.privateBytes,p.memory.workingSetSize,p.cpu.percentCPUUsage])
 }))
 assert.equal(actual,version)
 assert(metrics.every(a=>Number.isFinite(a[1])&&Number.isFinite(a[2])))
 const privateKB=metrics.reduce((s,p)=>s+p[1],0),sumWorkingSetKB=metrics.reduce((s,p)=>s+p[2],0)
 proof.metrics.push({run,at:Date.now(),t:Math.round(performance.now()-t0),description,privateKB,sumWorkingSetKB,availablePhysKB:Math.round(os.freemem()/1024),metrics})
}
const launch=async()=>{
 const {profile,data}=seed()
 const env={...process.env,LOCALAPPDATA:profile,APPDATA:profile,HOME:profile,USERPROFILE:profile,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}
 t0=performance.now()
 app=await _electron.launch({executablePath,args:['--start-hidden'],env})
 assert(await app.evaluate(({app},dir)=>app.isPackaged&&app.getPath('userData')===dir,data))
 once=app.process().pid
 w=await app.firstWindow()
 w.on('pageerror',e=>proof.errors.push(e.message.slice(0,100)))
 w.setDefaultTimeout(13000)
 await (await app.browserWindow(w)).evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(1120,780)})
 input=w.locator('.composer textarea').first()
 if(visible){
   const instance=await app.browserWindow(w)
   await instance.evaluate(win=>win.showInactive())
   assert(await instance.evaluate(win=>win.isVisible()&&!win.isMinimized()))
   await w.waitForFunction(()=>document.visibilityState==='visible')
 }
 await input.waitFor()
 await w.getByText('样本 8',{exact:true}).first().waitFor()
 event('ready',t0)
 await met('ready')
 await delay(1600)
 await met('settled')
 if(visible){
   const dormant=await w.evaluate(()=>performance.getEntriesByType('resource')
     .map(({name})=>new URL(name).pathname)
     .filter(p=>/^\/(monaco|pdf|worker-(voice|office|pdf|ts|css|editor|html|json))\.js$/.test(p)))
   assert.deepEqual(dormant,[],'optional engines fetched before first input')
   event('idle-resources',t0,'no optional renderer scripts')
 }
}
const close=async()=>{
 if(!app)return
 const t=performance.now();await app.close();event('closed',t)
 app=null
}
const send=async(i,hold)=>{
 const prompt='仿真回读 '+run+' '+i+(hold?' 等候停止':' 正常完成')
 const sent=w.locator('.composer .send[aria-label="发送"]')
 const abort=w.locator('.composer .send[aria-label="停止任务"]')
 const called=calls
 await sent.waitFor()
 await w.evaluate(()=>{
  const prefix='.composer .send'
  const box=document.querySelector('.composer')
  window.__qaTimes={};const row=window.__qaTimes,now=()=>performance.now()
  const expect=e=>{
    if(!e.target.closest(prefix))return
    const stop=e.target.closest(prefix).getAttribute('aria-label')==='停止任务'
    const name=stop?'stop':'run'
    row[name]=now()
    const observer=new MutationObserver(()=>{
      if(document.querySelector(prefix)?.getAttribute('aria-label')!==(stop?'发送':'停止任务'))return
      row[name+'Ack']=now()-row[name];observer.disconnect()
      if(stop)document.removeEventListener('click',expect,true)
    })
    observer.observe(box,{childList:true,attributes:true,subtree:true})
    row.observer=observer
  }
  document.addEventListener('click',expect,true)
  window.__qaClear=()=>{document.removeEventListener('click',expect,true);row.observer?.disconnect();delete row.observer}
  const edit=box.querySelector('textarea')
  edit.addEventListener('input',()=>{
   const when=now();requestAnimationFrame(()=>{row.inputFrame=now()-when})
  },{capture:true,once:true})
 })
 const t=performance.now()
 await input.fill(prompt)
 await sent.click()
 await abort.waitFor()
 await met('run')
 for(let w=0;w<100&&calls===called;w++)await delay(100)
 assert.equal(calls,called+1)
 if(hold)await abort.click()
 await sent.waitFor()
 if(!hold)await w.getByText(/完成回读/).last().waitFor()
 await w.waitForFunction(async({prompt,hold})=>{
    const snapshot=(await window.desktop.call('init',{})).value
    const turn=snapshot.current?.turns?.at(-1)
    return turn?.prompt===prompt&&turn.status===(hold?'stopped':'done')&&
      (hold||turn.items.some(i=>i.kind==='text'&&i.content.includes('完成回读')))
 },{prompt,hold})
 await w.waitForFunction(hold=>Number.isFinite(window.__qaTimes?.runAck)&&
    Number.isFinite(window.__qaTimes?.inputFrame)&&(!hold||Number.isFinite(window.__qaTimes?.stopAck)),hold,{timeout:3500})
 const bench=await w.evaluate(()=>{window.__qaClear();return window.__qaTimes})
 for(const field of ['runAck','inputFrame',...(hold?['stopAck']:[])]){
  assert(Number.isFinite(bench[field]),'no '+field)
  proof.events.push({run,op:field,ms:Math.round(bench[field]*10)/10})
 }
 event(hold?'cancel-run':'fixture-complete',t)
}
const note=async()=>{
 await met('round')
 const m=proof.metrics.at(-1)
 console.log(JSON.stringify([run,m.t,Math.round(m.privateKB/1024),calls]))
 save()
}
try{
 const series=phase==='series'||visible
 const soak=phase==='soak'
 for(run=1;run<=(series?optN:1);run++){
  await launch()
  await w.locator('.engine .on').waitFor()
  if(phase==='idle'){
   for(let i=0;i<optN;i++){
     await delay(1000);await met('idle')
   }
   await note()
  }else if(!soak){
    await send(0,true)
    await send(1,false)
    await note()
  }else{
    const start=performance.now(),end=start+optN*60000
    let n=0,when=start
    while(performance.now()<end){
      if(performance.now()>=when){
        proof.step=n
        const title='观察计划 '+(n%20)
        if(!await w.locator('.sRow.convo .mainLink[title="'+title+'"]').count()){
          await w.locator('.more.link').filter({hasText:'显示更多'}).first().click()
        }
        assert.equal(await w.locator('.sRow.convo .mainLink').count(),20)
        const ts=performance.now()
        await w.locator('.sRow.convo .mainLink[title="'+title+'"]').click()
        await w.locator('.sRow.convo.current .mainLink[title="'+title+'"]').waitFor()
        await w.getByText('样本 8',{exact:true}).first().waitFor()
        const active=await w.evaluate(async()=> (await window.desktop.call('init',{})).value.current.title)
        assert.equal(active,title)
        event('select-row',ts,title)
        await send(n,n%3===0)
        await note()
        n++;when=start+n*30000
      }
      await delay(4800)
      await met('soak')
    }
    await note()
    await delay(8000)
    await met('tail')
  }
  await close();save()
  if(fs.existsSync(path.join(base,'stop')))break
 }
 assert.deepEqual(proof.errors,[])
 proof.pass=true
}catch(e){
 proof.failure=e.message.slice(0,300)
 if(w)try{
   const scope=await w.locator('.composer .send').first().getAttribute('aria-label',{timeout:1000})
   console.log('state',scope,calls)
 }catch{}
 console.log('fail',proof.failure,e.stack.split('\n').find(s=>s.includes('perf-packaged-desktop.mjs')))
 process.exitCode=1
}finally{
 save()
 if(app){
   try{
     if(w&&!w.isClosed()){
       await w.evaluate(async()=>{const v=(await window.desktop.call('init',{})).value
         if(v.pool.length)await window.desktop.call('stop',{id:v.chat})})
       await w.waitForTimeout(500)
     }
   }catch{}
   const instance=app
   const kill=setTimeout(()=>{if(instance.process().pid===once)instance.process().kill()},9500)
   await close().catch(()=>{});clearTimeout(kill)
 }
 server.closeAllConnections();server.close()
 proof.calls=calls
 proof.end=new Date().toISOString()
 save()
}
