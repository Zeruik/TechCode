// Full desktop test with disposable data, fake audio, scripted cloud responses and a loopback website.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {workflowTests} from './workbench-desktop.mjs'
import {capture} from './capture.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/studio-')),project=path.join(base,'示例项目')
fs.mkdirSync(project)
fs.writeFileSync(path.join(project,'hello.py'),'def welcome(name):\n    return "你好，" + name\n')
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,freshAccess:'ask',access:'ask'})
const dev=process.argv.includes('--dev')
const executablePath=dev?path.resolve('node_modules/electron/dist/electron.exe'):process.argv.includes('--install')?path.resolve('../TechCode.exe'):path.resolve('out/TechCode/TechCode.exe')
const e=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden','--use-fake-device-for-media-stream'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
const w=await e.firstWindow(),win=await e.browserWindow(w),errors=[]
w.setDefaultTimeout(14000)
w.on('pageerror',err=>{console.error(err.message);errors.push(err.message)})
await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
await w.emulateMedia({reducedMotion:'reduce'})
const btn=name=>w.getByRole('button',{name,exact:true}).last(),click=name=>btn(name).click()
const rpc=async(op,args)=>{const r=await w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args]);assert(!r.error,r.error);return r.value}
const state=()=>rpc('init'),snap=name=>capture(e,w,name)
async function wait(ok,timeout=14000){
  const end=Date.now()+timeout
  for(;;){
    const v=await state()
    if(ok(v))return v
    if(Date.now()>end)throw Error('Timeout waiting for '+ok+' '+JSON.stringify(v.current?.turns.at(-1)).slice(-1200))
    await w.waitForTimeout(60)
  }
}
const mock=queue=>e.evaluate((_,scripts)=>{globalThis.scripts=scripts},queue)
const sent=name=>e.evaluate((_,key)=>globalThis.sent[key],name)
async function send(msg){
  await w.getByLabel('输入任务').fill(msg)
  await click('发送')
}
const server=createServer((_,res)=>{
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
  res.end('<p id="display">示例页面</p><input name="query"><button onclick="display.innerText=document.querySelector(\'input\').value">搜索</button><input hidden type="password" value="PRIVATE_TEXT"><script>if(window.desktop)display.innerText="unsafe"</script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
try{
  await w.locator('.engine .on').waitFor()
  // No egress from any simulated cloud requests.
  await e.evaluate(({net})=>{
    globalThis.scripts={};globalThis.sent={lead:[],worker:[],asr:[],tts:[]}
    net.fetch=async(url,opts)=>{
      if(url.endsWith('/models'))return Response.json({data:[{id:'gpt-6.2-astra'},{id:'gpt-6.1-sol'}]})
      if(url.endsWith('/tools/asr')){
        sent.asr.push(opts.body.get('file').size)
        return Response.json({text:'测试语音'})
      }
      if(url.endsWith('/tools/tts')){
        sent.tts.push(JSON.parse(opts.body).text)
        return new Response(Buffer.alloc(24000))
      }
      if(url!=='https://api.openai.com/v1/responses')throw Error()
      const req=JSON.parse(opts.body),role=req.model==='gpt-6.1-sol'?'worker':'lead'
      sent[role].push(req)
      const [name,args]=scripts[role]?.shift()||[]
      const output=name?[{type:'function_call',call_id:crypto.randomUUID(),name,arguments:JSON.stringify(args)}]:
        [{type:'message',content:[{type:'output_text',text:role==='worker'?'已检查项目。':'任务已完成。'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:504,output_tokens:86}}})+'\n\n')
    }
  })
  await rpc('save',{id:'deepseek',key:'sk-'+'d'.repeat(32),model:'deepseek-flash'})
  await rpc('save',{id:'openai',key:'sk-'+'A'.repeat(40),model:'gpt-6.2-astra',use:true})
  await rpc('check',{id:'openai'})
  await w.reload()
  if(!process.argv.includes('--workflows')){
  await click('代码模式')
  await snap('welcome')
  await w.locator('.codeTree button').filter({hasText:'hello.py'}).click()
  const cm=w.locator('.monaco-editor .view-lines')
  await cm.click();await w.keyboard.press('Control+End')
  await w.keyboard.insertText('print(welcome("TechCode"))')
  for(let i=0;i<5;i++){
    await click('对话模式');assert.equal(await w.locator('.workbench').count(),0)
    await click('代码模式');await cm.waitFor()
    assert.equal(await w.locator('.workbench').count(),1)
    assert.equal(await w.locator('.editTabs>div').count(),1)
  }
  assert.match(await cm.innerText(),/TechCode/)
  await cm.click();await w.keyboard.press('Control+s')
  await w.waitForFunction(()=>document.querySelector('[aria-label=保存文件]').disabled)
  assert.match(fs.readFileSync(path.join(project,'hello.py'),'utf8'),/TechCode/)
  await cm.click();await w.keyboard.press('Control+f')
  await w.locator('.find-widget.visible').waitFor();await w.keyboard.press('Escape')
  await w.waitForTimeout(3800)
  await snap('code')
  await click('更改记录')
  await w.locator('.results button').filter({hasText:'hello.py'}).click()
  await w.locator('.monaco-diff-editor').waitFor()
  await snap('diff')
  await click('退出对比')
  await click('文件目录')
  await click('编译或检查')
  assert.match(await w.getByLabel('执行命令').inputValue(),/py_compile/)
  await click('在终端执行')
  await wait(()=>fs.existsSync(path.join(project,'__pycache__')))
  await click('结束此终端')
  await click('运行文件或项目')
  await w.getByLabel('执行命令').fill("python hello.py | Out-File 'result.txt' -Encoding utf8")
  await click('在终端执行')
  await wait(()=>fs.existsSync(path.join(project,'result.txt'))&&fs.readFileSync(path.join(project,'result.txt'),'utf8').includes('TechCode'))
  await click('结束此终端')
  console.log('Diff, real ConPTY compilation and execution OK')
  await click('TechCode 扩展')
  await click('VS Code')
  const info=await rpc('codeInfo')
  if(info.extensions.length){
    await w.getByLabel('搜索 VS Code 扩展').fill(info.extensions[0].id)
    await w.locator('.codePlugins button').first().waitFor()
  }
  console.log('Editor save, mode switching and local extension discovery OK',info.version,info.extensions.length)
  await click('关闭')
  await click('对话模式')
  await w.locator('nav').getByRole('button',{name:'Agent 协作'}).click()
  await w.getByLabel('主 Agent 名字').fill('小满')
  await click('选择白兔')
  await w.getByLabel('主 Agent 思考').selectOption('max')
  await w.getByLabel('允许主 Agent 分派任务').check()
  assert.equal(await w.getByLabel('子 Agent 模型').inputValue(),'gpt-6.1-sol')
  assert.equal(await w.getByLabel('子 Agent 思考').inputValue(),'medium')
  await snap('team')
  await click('保存协作设置')
  await wait(v=>v.lead?.name==='小满')
  assert.equal(await w.locator('.studioNav').count(),0)
  await click('关闭');await click('设置');await click('语音')
  await w.getByLabel('语音输入服务商').selectOption('deepseek')
  await wait(v=>v.voice.asr==='deepseek')
  await w.getByLabel('朗读服务商').selectOption('deepseek')
  assert.equal((await wait(v=>v.voice.tts==='deepseek')).voice.asr,'deepseek')
  await click('关闭')
  await mock({lead:[['Delegate',{tasks:[{name:'校对',avatar:4,task:'核对函数'},{name:'测试',avatar:4,task:'检查输出'}]}]]})
  await w.getByLabel('输入任务').fill('请检查示例代码。')
  await click('先分工')
  await click('发送')
  const done=await wait(v=>v.current?.turns.at(-1)?.status==='done')
  const turn=done.current.turns.at(-1)
  assert.equal(turn.workers.length,2)
  assert.equal(new Set([turn.lead.avatar,...turn.workers.map(a=>a.avatar)]).size,3)
  assert.equal((await sent('lead'))[0].reasoning.effort,'max')
  assert.equal((await sent('lead'))[0].tool_choice.name,'Delegate')
  assert((await sent('worker')).every(r=>r.reasoning.effort==='medium'))
  const usage=await rpc('metrics')
  for(const role of ['lead','worker'])assert.equal(usage.filter(row=>row.role===role).reduce((n,row)=>n+row.calls,0),(await sent(role)).length)
  await snap('delegated')
  console.log('Parent and child models, avatars and usage OK')
  await mock({lead:[['AskUser',{question:'使用哪种颜色？',options:['蓝','白']}]]})
  await send('请选个颜色。')
  const ask=await wait(s=>s.pending[0]?.tool==='AskUser')
  const ms=ask.pending[0].until-Date.now()
  assert(ms>169000&&ms<=180000)
  await w.getByLabel('输入任务').fill('下一条消息')
  await click('排队')
  await w.getByLabel('输入任务').fill('先用绿色')
  await click('插入')
  const after=await wait(s=>s.current.turns.length===3&&!s.pool.length)
  assert(after.current.turns[1].inserts[0].used)
  assert.equal(after.current.turns[2].prompt,'下一条消息')
  await mock({lead:[['CreateSkill',{name:'demo-task',description:'用于检查',instructions:'先搜索，再检查。'}]]})
  await send('创建演示技能')
  await click('允许一次')
  await wait(v=>!v.pool.length)
  assert(fs.existsSync(path.join(base,'Skills/demo-task/SKILL.md')))
  assert((await rpc('scan')).some(r=>r.name==='demo-task'))
  console.log('Steering, follow-up queue, 3-minute question and TechCode skill creation OK')
  const url='http://127.0.0.1:'+server.address().port+'/'
  const actions=[{op:'open',url},{op:'read'},{op:'fill',ref:1,text:'已查到结果'},{op:'read'},{op:'click',ref:2},{op:'read'}]
  const loginRead={op:'read'}
  actions.push(loginRead)
  await mock({lead:actions.map(a=>['Browser',a])})
  await send('打开本机网站，填写并检索。')
  let previous
  for(const action of actions){
    const q=(await wait(v=>v.pending[0]?.tool==='Browser'&&v.pending[0].callId!==previous)).pending[0]
    assert(q.summary.includes(url))
    if(action===loginRead)await e.evaluate(({webContents},url)=>{
      const wc=webContents.getAllWebContents().find(v=>v.getURL()===url)
      return wc.executeJavaScript('document.querySelector("input[type=password]").hidden=false')
    },url)
    if(action.op==='fill')await click('收起右侧栏')
    previous=q.callId
    if(action===loginRead)assert(!(await w.locator('.webPane').count()))
    await click('允许一次')
  }
  // The pane stays hidden until a page needs a manual login. Cancel it.
  await w.locator('.loginAssist').getByRole('button',{name:'取消'}).click()
  await click('收起右侧栏')
  const web=(await wait(s=>!s.pool.length)).current.turns.at(-1).items.filter(x=>x.kind==='tool')
  assert.equal(web.length,7)
  assert(!web.slice(0,6).some(x=>x.failed),JSON.stringify(web))
  assert.ok(web[6].failed)
  assert.match(web[6].text,/手动登录或验证/)
  assert(!JSON.stringify(web).includes('PRIVATE_TEXT'))
  assert.match(web[5].text,/已查到结果/)
  assert.doesNotMatch(web[1].text,/unsafe/)
  assert(!(await w.locator('.webPane').count()))
  await click('TechCode 浏览器')
  await w.waitForFunction(()=>!!document.querySelector('.webBar input')?.value)
  assert.equal((await rpc('web',{kind:'webState'})).url,url)
  await click('关闭网页')
  assert.equal(await rpc('web',{kind:'webState'}),null)
  console.log('Agent-controlled isolated browser open, read, fill, click, read back and credential exclusion OK')
  await click('定时任务')
  await click('添加定时任务')
  await w.getByLabel('任务名称').fill('演示计划')
  await w.getByLabel('任务内容').fill('检查示例项目')
  await click('启用任务');await click('立即运行')
  await wait(v=>v.timers[0]?.history[0]?.status==='done')
  await click('关闭')
  await click('设置');await click('用量统计');await snap('usage');await click('关闭')
  assert.equal((await sent('tts')).length,0)
  await click('朗读回复')
  await w.waitForTimeout(420)
  assert((await sent('tts')).length>0)
  await click('语音输入')
  await btn('结束并转写').waitFor()
  await click('取消录音')
  assert.deepEqual(await sent('asr'),[])
  await click('语音输入');await btn('结束并转写').waitFor()
  await w.waitForTimeout(550);await click('结束并转写')
  await w.waitForFunction(()=>document.querySelector('textarea').value==='测试语音')
  assert.equal((await sent('asr')).length,1)
  console.log('Timed run, manual TTS, microphone cancellation and draft-only ASR OK')
  }
  await workflowTests({project,base,w,win,e,state,send,click,btn,snap,rpc,mock,wait,sent})
  assert.deepEqual(errors,[])
}finally{
  server.closeAllConnections();server.close()
  for(const j of (await state()).pool)await rpc('stop',{id:j.id})
  await wait(v=>!v.pool.length)
  await rpc('editDirty',{count:0})
  await e.close()
}
