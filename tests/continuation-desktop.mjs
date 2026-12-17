// Isolated project, clipboard, dialog picker and scripted model. No cloud calls.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/goal-ui-'))
const project=path.join(base,'Project'),data=path.join(base,'TechCode')
fs.mkdirSync(project)
const profile=new Store(data,project)
profile.change({autoModels:false,autoTitles:false,seenHighlights:'2.9.1'})
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
const w=await app.firstWindow(),errors=[]
w.on('pageerror',e=>errors.push(e.message))
w.setDefaultTimeout(15000)
await (await app.browserWindow(w)).evaluate(x=>x.webContents.setBackgroundThrottling(false))
await w.emulateMedia({reducedMotion:'reduce'})
const rpc=async(op,a)=>{
  const r=await w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
  if(r.error)throw Error(r.error)
  return r.value
}
async function wait(test){
  const end=Date.now()+15000
  do{
    const s=await rpc('init')
    if(test(s))return s
    await w.waitForTimeout(60)
  }while(Date.now()<end)
  throw Error('Timeout '+test)
}
const dialog=w.getByRole('dialog'),area=w.getByLabel('输入任务'),badge=w.locator('.composerWrap>.goalBadge')
const btn=(name,within=w)=>within.getByRole('button',{name,exact:true})
const close=()=>btn('关闭',dialog).click()
const script=queue=>app.evaluate((_,queue)=>{globalThis.mock.queue=queue},queue)
const requests=()=>app.evaluate(()=>globalThis.mock.requests)
try{
  await w.locator('.engine .on').waitFor()
  await app.evaluate(({net,dialog,clipboard})=>{
    const f=globalThis.mock={requests:[],queue:[]}
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f.folder]})
    clipboard.readText=async()=>'模拟粘贴内容'
    net.fetch=async(url,opts)=>{
      if(url==='https://api.openai.com/v1/models')return f.offline?new Response(null,{status:503}): Response.json({data:[{id:'gpt-6.2-astra'}]})
      if(url!=='https://api.openai.com/v1/responses')throw Error()
      f.requests.push(JSON.parse(opts.body))
      const reply=f.queue.shift()
      if(!reply)throw Error()
      const output=Array.isArray(reply)?[{type:'function_call',name:reply[0],arguments:JSON.stringify(reply[1]),call_id:crypto.randomUUID()}]:
        [{type:'message',content:[{type:'output_text',text:reply}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:10,output_tokens:5}}})+'\n\n')
    }
  })
  await rpc('save',{id:'openai',key:'sk-'+'A'.repeat(40),model:'gpt-6.2-astra',use:true,remember:false})
  await rpc('save',{id:'deepseek',key:'sk-'+'B'.repeat(32),model:'deepseek-v4-flash',use:false,remember:false})
  await rpc('check',{id:'openai'})
  await rpc('mode',{id:'review',access:'auto'})
  await (await app.browserWindow(w)).evaluate(x=>{x.setBounds({x:22,y:36,width:948,height:686});x.showInactive()})
  const intro=w.locator('.whatsNew')
  await intro.waitFor()
  const current=await wait(s=>s.seenHighlights===s.version)
  assert.equal(current.version,JSON.parse(fs.readFileSync('package.json')).version)
  await assert.rejects(rpc('highlightsRead',{version:'99999.0.0'}))
  const visible=async el=>{
    const b=await el.boundingBox()
    assert(b&&b.y>=0&&b.y+b.height<=await w.evaluate(()=>innerHeight),'button is visible')
  }
  await visible(btn('知道了',intro))
  await capture(app,w,'whats-new-narrow')
  await intro.getByRole('button',{name:'设置手机接力',exact:true}).click()
  const panel=w.locator('[data-service="companion"]')
  await panel.waitFor()
  const generate=btn('生成配对码',panel)
  await btn('自动连接',panel).waitFor()
  await btn('全选',panel).waitFor()
  assert.equal(await panel.getByLabel('中继地址').count(),0)
  assert.equal(await btn('单个项目',panel).getAttribute('aria-pressed'),'true')
  assert.equal(await btn('全部项目',panel).getAttribute('aria-pressed'),'false')
  assert(await generate.isDisabled())
  await btn('全部项目',panel).click()
  assert.equal(await btn('全部项目',panel).getAttribute('aria-pressed'),'true')
  assert.equal(await btn('本次连接',panel).getAttribute('aria-pressed'),'true')
  assert(await generate.isEnabled())
  await panel.getByLabel('配对名',{exact:true}).fill('ab c')
  assert(await generate.isDisabled())
  await panel.getByLabel('配对名',{exact:true}).fill('relay-01')
  await btn('7 天',panel).click()
  assert.equal(await btn('7 天',panel).getAttribute('aria-pressed'),'true')
  await btn('单个项目',panel).click()
  assert(await generate.isDisabled())
  await btn('新建接力项目',panel).click()
  await w.waitForFunction(()=>document.querySelector('.relayProject')?.value)
  const next=await panel.getByLabel('共享项目').inputValue()
  assert(fs.existsSync(next)&&path.dirname(next)===project)
  assert.equal((await rpc('init')).project,current.project)
  assert(await generate.isEnabled())
  await btn('自动连接',panel).click()
  await btn('专属中继',panel).click()
  assert.equal(await btn('7 天',panel).count(),0)
  assert.equal(await panel.getByLabel('配对名',{exact:true}).count(),0)
  assert(await generate.isDisabled())
  const advanced=panel.locator('.relayAdvanced')
  await btn('自动连接',advanced).click()
  assert(await generate.isEnabled())
  await panel.locator('button.relayChoice').first().click()
  const opts=panel.locator('.mobileProviders input')
  await app.evaluate(()=>{globalThis.mock.offline=true})
  await btn('刷新',panel).click()
  await btn('刷新',panel).waitFor()
  const count=await opts.count()
  assert(count>=2&&count<=3)
  assert.match(await panel.locator('.mobileProviders').innerText(),/GPT API/)
  assert.match(await panel.locator('.mobileProviders').innerText(),/DeepSeek API/)
  assert.equal(await panel.locator('input:checked').count(),0)
  await btn('全选',panel).click()
  assert.equal(await panel.locator('input:checked').count(),count)
  await capture(app,w,'phone-picker-narrow')
  await btn('取消全选',panel).click()
  assert.equal(await panel.locator('input:checked').count(),0)
  await app.evaluate(()=>{globalThis.mock.offline=false})
  await rpc('check',{id:'openai'})
  await w.reload()
  await area.waitFor()
  assert(!await intro.isVisible())
  assert.equal((await requests()).length,0)
  console.log('Upgrade highlights once, automatic or custom relay, project and configured APIs after failed refresh OK')
  const report=(state,evidence)=>['GoalStatus',{state,evidence}]
  const instruction='请依次核对记录后生成结论文件。'
  await area.fill('/persistent '+instruction)
  await area.press('Enter')
  await dialog.locator('textarea').waitFor()
  assert.equal(await dialog.locator('textarea').inputValue(),instruction)
  assert.equal(await btn('持续模式',dialog).getAttribute('aria-pressed'),'true')
  await capture(app,w,'persistent-start')
  const queue=[]
  for(let i=1;i<=12;i++){
    const name='记录-'+i+'.txt'
    fs.writeFileSync(path.join(project,name),'批次 '+i)
    queue.push(['Read',{file_path:name}],'已核到第 '+i+' 批。')
  }
  const output='结果.txt',body='12 批记录齐全。'
  queue.push(['Write',{file_path:output,content:body}],['Read',{file_path:output}],report('review','核对过 12 批记录并回读结果文件。'),'请验收。')
  await script(queue)
  await btn('开始目标',dialog).click()
  const first=await wait(s=>s.current?.turns?.length&&!s.pool.length||s.pending.length)
  if(first.pending.length)await rpc('permission',{chat:first.chat,turn:first.current.turns.at(-1).id,id:first.pending[0].callId,yes:true})
  const done=await wait(s=>s.current?.turns?.length&&!s.pool.length)
  const turn=done.current.turns.at(-1)
  assert.equal(turn.goal.state,'review',turn.goal.reason+' '+turn.error)
  assert.equal(turn.goal.used,12)
  assert.equal(turn.goal.receipts.length,1)
  assert.equal(turn.goal.receipts[0].bytes,Buffer.byteLength(body))
  const result=path.join(project,output)
  assert.equal(fs.readFileSync(result,'utf8'),body)
  await area.fill('无关草稿保留在这里')
  await badge.click()
  const accept=btn('验收通过',dialog)
  await visible(accept)
  await capture(app,w,'persistent-receipt')
  fs.writeFileSync(result,'变更后的内容')
  await accept.click()
  await w.getByText(/成果文件已更改/).first().waitFor()
  assert.equal((await rpc('init')).current.turns.at(-1).goal.state,'review')
  fs.writeFileSync(result,body)
  await accept.click()
  await wait(s=>s.current.turns.at(-1).goal.state==='done')
  assert.equal(await area.inputValue(),'无关草稿保留在这里')
  console.log('12 automatic continuations with progress, disk receipt, blocked stale acceptance and protected draft OK')
  await script(['还在推进。','请等待。','再等一会。'])
  await area.fill('/持续 检测无进展任务')
  await area.press('Enter')
  await btn('开始目标',dialog).click()
  const stopped=await wait(s=>s.current?.turns.length===2&&!s.pool.length)
  assert.equal(stopped.current.turns.at(-1).goal.reason,'stalled')
  assert.deepEqual(errors,[])
  console.log('No-progress pause OK')
}finally{
  for(const job of (await rpc('init')).pool)await rpc('stop',{id:job.id})
  await wait(s=>!s.pool.length)
  await app.close()
}
