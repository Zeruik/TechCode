// Isolated, scripted lead + worker. No live model, shell or personal profile.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/agents-')),project=path.join(base,'Project')
fs.mkdirSync(project)
const file=path.join(project,'repeat.txt')
fs.writeFileSync(file,'original')
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false})
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const e=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
const w=await e.firstWindow(),win=await e.browserWindow(w),errors=[]
await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
await w.emulateMedia({reducedMotion:'reduce'})
w.setDefaultTimeout(14000)
w.on('pageerror',e=>errors.push(e.message))
const rpc=async(op,args)=>{
  const r=await w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])
  assert(!r.error,r.error)
  return r.value
}
const state=()=>rpc('init')
async function wait(done){
  const end=Date.now()+14000
  while(Date.now()<end){
    const s=await state()
    if(done(s))return s
    await w.waitForTimeout(60)
  }
  throw Error('Timeout waiting for '+done)
}
const click=name=>w.getByRole('button',{name,exact:true}).last().click()
const send=async prompt=>{await w.getByLabel('输入任务').fill(prompt);await click('发送')}
const script=(lead,worker=[])=>e.evaluate((_,data)=>{globalThis.mock.queue=data},{lead,worker})
try{
  await w.locator('.engine .on').waitFor()
  await e.evaluate(({net})=>{
    const f=globalThis.mock={requests:[]}
    net.fetch=async(url,opts)=>{
      if(url==='https://api.openai.com/v1/models')return Response.json({data:[{id:'gpt-6.2-astra'},{id:'gpt-6.1-sol'}]})
      if(url!=='https://api.openai.com/v1/responses')throw Error()
      const req=JSON.parse(opts.body),role=req.model==='gpt-6.1-sol'?'worker':'lead'
      f.requests.push({role,tools:req.tools?.map(t=>t.name)})
      const reply=f.queue[role].shift()||'结束'
      const output=Array.isArray(reply)?[{type:'function_call',name:reply[0],arguments:JSON.stringify(reply[1]),call_id:crypto.randomUUID()}]:
        [{type:'message',content:[{type:'output_text',text:reply}]}]
      if(reply?.[0]==='Delegate')output.unshift({type:'message',content:[{type:'output_text',text:'准备分派：'+reply[1].tasks[0].task}]})
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:10,output_tokens:5}}})+'\n\n')
    }
  })
  await rpc('save',{id:'openai',key:'sk-'+'A'.repeat(40),model:'gpt-6.2-astra',use:true,remember:false})
  await rpc('check',{id:'openai'})
  await rpc('mode',{id:'review',access:'ask'})
  await w.reload()
  await w.locator('.agentCounter').click()
  await click('协作设置')
  assert(await w.getByLabel('允许主 Agent 分派任务').isChecked())
  await w.locator('.workerFaces summary').click()
  await click('子 Agent 头像 · 熊猫')
  await click('保存协作设置')
  await wait(s=>Object.values(s.teams).some(t=>t.faces.includes(8)))
  await click('关闭')
  await w.locator('.agentsPane [aria-label="关闭"]').click()

  const delegate=(task,files=[])=>['Delegate',{tasks:[{name:'校对',avatar:3,task,files}]}]
  const report='主模型报告\n'+'已核对两轮分派：写入样本完成，再核对一次完成，未发现冲突。'.repeat(4)+'\n⟦TC_NEXT⟧帮我核对样本好吗？'
  await script([delegate('写入样本',['sample.txt']),delegate('再核对一次'),report],
    [['AskUser',{question:'非法请求',options:['A','B']}],['Write',{file_path:'sample.txt',content:'hello'}],
      '第一轮子任务结果',['Read',{file_path:'sample.txt'}],'第二轮子任务结果'])
  await send('准备样本')
  const pending=(await wait(s=>s.pending.length)).pending[0]
  assert.equal(pending.tool,'Write')
  assert.equal(pending.requestedBy,'校对')
  assert(pending.lead&&!pending.rememberable)
  assert.equal(await w.getByRole('button',{name:'始终允许…'}).count(),0)
  await w.locator('.agentCounter').click()
  await w.locator('.agentLink').click()
  assert.equal(await w.locator('.agentsPane textarea').count(),0)
  await click('返回主对话确认')
  await click('允许一次')
  const completed=await wait(s=>s.current?.turns.at(-1)?.status==='done')
  assert.equal(completed.current.turns[0].workers[0].avatar,8)
  const requests=await e.evaluate(()=>globalThis.mock.requests)
  assert.equal(completed.current.turns[0].suggestion,'帮我核对样本好吗？')
  assert(!JSON.stringify(completed.current.turns[0].items).includes('TC_NEXT'))
  assert(requests.filter(r=>r.role==='worker').every(r=>r.tools.every(t=>['Read','Write','Edit','Grep','Glob'].includes(t))))
  assert.equal(fs.readFileSync(path.join(project,'sample.txt'),'utf8'),'hello')
  await w.reload()
  const area=w.getByLabel('输入任务')
  await area.waitFor()
  assert.match(await area.getAttribute('placeholder'),/Tab.*帮我核对样本/)
  await area.press('Tab')
  assert.equal(await area.inputValue(),'帮我核对样本好吗？')
  assert.equal(await e.evaluate(()=>globalThis.mock.requests.length),requests.length)
  await area.fill('')
  await w.locator('.turnAgents').click()
  await w.locator('.assignment').nth(1).waitFor()
  assert.match(await w.locator('.agentsPane').innerText(),/第一轮子任务结果/)
  assert.match(await w.locator('.agentsPane').innerText(),/第二轮子任务结果/)
  await w.locator('.agentsPane [aria-label="关闭"]').click()
  assert.equal(await w.locator('.runLog[open]').count(),0)
  await w.getByText('准备分派：写入样本',{exact:true}).waitFor()
  await w.getByText('准备分派：再核对一次',{exact:true}).waitFor()
  await w.locator('.runLog>summary').click()
  await w.locator('.runLog .tool .elapsed').first().waitFor()
  console.log('Worker tool allowlist, lead approval, avatar, saved rounds and timing OK')

  const write=content=>['Write',{file_path:'repeat.txt',content}]
  await script([write('original'),write('original'),write('changed'),write('changed twice'),['Remember',{text:'keep'}],'完成'])
  await send('继续测试')
  await click('始终允许…');await click('始终允许此操作')
  const changed=await wait(s=>s.pending[0]?.patch?.after==='changed')
  assert(changed.current.turns.at(-1).items.some(i=>i.granted))
  assert.equal(fs.readFileSync(file,'utf8'),'original')
  await click('始终允许…');await click('本对话始终允许文件和命令…');await click('开启完全访问')
  const mustAsk=await wait(s=>s.pending[0]?.tool==='Remember')
  assert.equal(mustAsk.access,'full')
  assert(!mustAsk.pending[0].rememberable)
  assert.equal(fs.readFileSync(file,'utf8'),'changed twice')
  await w.locator('.control.permission').click()
  await click('始终允许与提问选项')
  await click('撤销全部授权')
  await wait(s=>s.access==='ask'&&!s.current.grants.length)
  await click('关闭');await click('拒绝')
  await wait(s=>s.current?.turns.at(-1)?.status==='done')
  assert.deepEqual(errors,[])
  console.log('Exact grants, changed patches, full access exclusions and immediate revocation OK')

  await script([['AskUser',{question:'下一步怎么做？',options:['阅读示例','列出目录']}],write('draft'),'完成'])
  await send('测试方案')
  const ask=await wait(s=>s.pending[0]?.tool==='AskUser')
  const where={chat:ask.chat,turn:ask.current.turns.at(-1).id,id:ask.pending[0].callId}
  assert(ask.pending[0].until>Date.now())
  await click('自行填写')
  const custom=w.getByRole('textbox',{name:'自行填写'})
  await custom.waitFor()
  const value='先核对，再改写。\n请保留原稿。'
  await custom.fill(value)
  assert(await custom.evaluate(el=>document.activeElement===el))
  assert((await state()).pending[0].remaining>0)
  assert(!JSON.stringify((await state()).pending).includes('请保留原稿'))
  await click('返回选项');await click('自行填写')
  assert.equal(await custom.inputValue(),value)
  await click('代码模式')
  await w.locator('.workbench .askCard').waitFor()
  assert.equal(await custom.inputValue(),value)
  await custom.press('Control+Enter')
  const after=await wait(s=>s.pending[0]?.tool==='Write')
  const item=after.current.turns.at(-1).items.find(x=>x.tool==='AskUser')
  assert(item.text.includes(value)&&item.text.includes('不是权限批准'))
  await assert.rejects(()=>rpc('replyQuestion',{...where,id:after.pending[0].callId,kind:'submit',text:'yes'}))
  await assert.rejects(()=>rpc('permission',{...where,id:after.pending[0].callId,yes:true,text:'yes'}))
  assert.equal(fs.readFileSync(file,'utf8'),'changed twice')
  await click('拒绝')
  await wait(s=>!s.pool.length)
  assert.deepEqual(errors,[])
  console.log('Free answer, suspended timer, IDE draft recovery and separate write approval OK')
}finally{
  for(const j of (await state()).pool)await rpc('stop',{id:j.id})
  await wait(s=>!s.pool.length)
  await e.close()
}
