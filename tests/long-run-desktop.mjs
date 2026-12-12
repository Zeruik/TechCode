// Real packaged UI, isolated profile, scripted loopback provider. No cloud requests.
import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import {Store} from '../src/store.mjs'
import {createHash} from 'node:crypto'

const old=process.argv.includes('--before')
const context=process.argv.includes('--large')?131072:16384
const executablePath=path.resolve(process.argv[2]||'out/TechCode/TechCode.exe')
fs.mkdirSync('qa',{recursive:true})
const root=fs.mkdtempSync(path.resolve('qa/unlimited-desktop-'))
const project=path.join(root,'Project'),data=path.join(root,'TechCode')
fs.mkdirSync(project)
const model='test/long-run'
let count=0,phase='write',shrinks=0,last=0,approvals=0
const server=http.createServer(async(req,res)=>{
  assert(!req.headers.authorization&&!req.headers.cookie)
  const reply=data=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(data))}
  if(req.url==='/v1/models')return reply({data:[{id:model,max_model_len:context}]})
  if(req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return}
  let raw=''
  for await(const chunk of req)raw+=chunk
  const {messages}=JSON.parse(raw)
  if(messages.length<last)shrinks++
  last=messages.length
  const n=++count
  const tool=(name,args)=>({role:'assistant',tool_calls:[{type:'function',id:'tc-'+n,index:0,function:{name,arguments:JSON.stringify(args)}}]})
  const message=phase==='cancel'||n<=205?tool('Glob',{pattern:'sample-'+n+'.txt'}):
    n===206?tool('Write',{file_path:'after-200.txt',content:'receipt-206\n'}):
    {role:'assistant',content:'已完成 205 次查找并写入 after-200.txt。'}
  reply({choices:[{message,finish_reason:message.tool_calls?'tool_calls':'stop'}],usage:{prompt_tokens:400,completion_tokens:20}})
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const store=new Store(data,project)
store.change({autoModels:false,autoTitles:false,mode:'review',theme:'light'})
store.select('local',model,{kind:'compatible',url:'http://127.0.0.1:'+server.address().port+'/v1',model,context})
fs.writeFileSync(path.join(data,'update-state.json'),'{"auto":false,"autoDownload":false,"idleInstall":false}')
let app,win
const launch=async()=>{
  app=await _electron.launch({executablePath,args:['--start-hidden'],
    env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:root,USERPROFILE:root}})
  win=await app.firstWindow({timeout:25000})
  await (await app.browserWindow(win)).evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(1140,820)})
  await win.locator('.composer textarea').waitFor({timeout:14000})
}
const state=()=>win.evaluate(async()=>(await window.desktop.call('init',{})).value)
const btn=name=>win.getByRole('button',{name,exact:true})
const send=async text=>{await win.locator('.composer textarea').fill(text);await btn('发送').click()}
const wait=async fn=>{
  for(const end=Date.now()+90000;Date.now()<end;){
    const v=await fn()
    if(v)return v
    await new Promise(r=>setTimeout(r,150))
  }
  throw Error('No progress. Requests: '+count)
}
try{
  await launch()
  const version=await app.evaluate(({app})=>app.getVersion())
  const hash=createHash('sha256').update(fs.readFileSync(path.join(path.dirname(executablePath),'resources','app.asar'))).digest('hex')
  console.log({version,hash,context})
  await send('依次查找 205 个样本，之后将结果保存到 after-200.txt。')
  const result=await wait(async()=>{
    const b=win.getByRole('region',{name:'等待确认'}).getByRole('button',{name:'允许一次',exact:true})
    if(await b.count()===1&&await b.isVisible()){
      assert.match(await b.locator('..').locator('..').innerText(),/after-200\.txt/)
      assert.equal(++approvals,1)
      await b.click()
    }
    const t=(await state()).current?.turns?.at(-1)
    if(['done','stopped','error'].includes(t?.status))return t
  })
  const current=(await state()).current
  const file=path.join(current.project,'after-200.txt')
  assert(current.project.startsWith(root+path.sep))
  console.log({count,approvals,shrinks,status:result.status,error:result.error,tools:result.items.filter(i=>i.kind==='tool'&&!i.failed).length})
  await win.screenshot({path:path.join(root,'result.png')})
  if(old){
    assert.equal(result.status,'error')
    if(context===16384){
      assert.match(result.error,/本轮上下文接近上限/)
      assert(count<200)
    }else{
      assert.match(result.error,/本轮调用上限/)
      assert.equal(count,200)
    }
    assert(!fs.existsSync(file))
  }else{
    assert.equal(result.status,'done')
    assert.equal(count,207)
    if(context===16384)assert(shrinks>0)
    assert.equal(result.items.filter(i=>i.kind==='tool'&&i.done&&!i.failed).length,206)
    assert.equal(fs.readFileSync(file,'utf8'),'receipt-206\n')
    await app.close()
    await launch()
    const reopened=(await state()).current
    assert.equal(reopened.turns.at(-1).status,'done')
    assert.equal(reopened.turns.at(-1).items.filter(i=>i.kind==='tool').length,206)
    assert.equal(count,207)
    phase='cancel';count=0
    await send('持续核验样本，等我停止。')
    await wait(()=>count>20)
    await btn('停止任务').click()
    await wait(async()=>(await state()).current?.turns?.at(-1)?.status==='stopped')
    const stopped=count
    await new Promise(r=>setTimeout(r,900))
    assert.equal(count,stopped)
    assert.equal(fs.readFileSync(file,'utf8'),'receipt-206\n')
    console.log('File, restart and stop verified',stopped)
  }
} catch(e){
  if(win)await win.screenshot({path:path.join(root,'failure.png')}).catch(()=>{})
  throw e
}finally{
  server.close();server.closeAllConnections()
  await app?.close().catch(()=>{})
}
