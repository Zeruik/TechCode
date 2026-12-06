// Real permission picker and file operations, scripted SDK responses. No remote model.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/assist-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,freshAccess:'ask',access:'ask'})
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
const w=await app.firstWindow(),errors=[]
await (await app.browserWindow(w)).evaluate(x=>x.webContents.setBackgroundThrottling(false))
await w.emulateMedia({reducedMotion:'reduce'})
w.setDefaultTimeout(12000)
w.on('pageerror',e=>errors.push(e.message))
async function call(op,args){
  const result=await w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])
  assert.ok(!result.error,result.error)
  return result.value
}
async function wait(predicate){
  for(let i=0;i<180;i++){
    const s=await call('init')
    if(predicate(s))return s
    await w.waitForTimeout(60)
  }
  throw Error('Timed out: '+predicate)
}
const last=s=>s.current?.turns.at(-1)
const done=prompt=>wait(s=>last(s)?.prompt===prompt&&last(s).status==='done'&&!s.pool.length)
const button=name=>w.getByRole('button',{name,exact:true})
const write=(file_path,content)=>({file_path,content})
async function send(prompt,...writes){
  await app.evaluate((_,queue)=>{globalThis.assistMock={queue,tools:[]}},writes)
  await w.getByLabel('输入任务').fill(prompt)
  await button('发送').click()
}
try{
  await w.locator('.control.permission').waitFor()
  await app.evaluate(({net})=>{
    net.fetch=async(url,opts)=>{
      if(url==='https://api.openai.com/v1/models')return Response.json({data:[{id:'gpt-6.2-astra'}]})
      if(url!=='https://api.openai.com/v1/responses')throw Error('Unexpected request')
      const f=globalThis.assistMock
      f.tools.push((JSON.parse(opts.body).tools||[]).map(t=>t.name))
      const args=f.queue.shift()
      const output=args?[{type:'function_call',name:'Write',arguments:JSON.stringify(args),call_id:crypto.randomUUID()}]:
        [{type:'message',content:[{type:'output_text',text:'本轮结束'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
    }
  })
  await call('save',{id:'openai',model:'gpt-6.2-astra',key:'sk-'+'A'.repeat(40),use:true,remember:false})
  await call('check',{id:'openai'})
  await call('policy',{project,writes:true,questions:'auto'})
  await w.reload()
  await w.locator('.control.permission').click()
  await w.locator('.popOption b').getByText('帮我批准',{exact:true}).click()
  await wait(s=>s.access==='assist'&&s.policies[project].writes)

  await send('检查批准范围',write('draft.md','项目草稿'),write('app.js','const x=1'),write('next.txt','后续笔记'))
  let s=await wait(s=>s.pending.length)
  const chat=s.chat
  assert.equal(s.pending[0].summary,'app.js')
  assert.equal(fs.readFileSync(path.join(project,'draft.md'),'utf8'),'项目草稿')
  assert(!fs.existsSync(path.join(project,'app.js')))
  assert.equal(last(s).items.filter(i=>i.assisted).length,1)
  await button('拒绝').click()
  s=await wait(s=>s.pending[0]?.summary==='next.txt')
  assert(!fs.existsSync(path.join(project,'next.txt')))
  assert(last(s).items.some(i=>i.denied))
  await button('允许一次').click()
  s=await done('检查批准范围')
  assert.equal(last(s).items.filter(i=>i.assisted).length,1)
  assert(!fs.existsSync(path.join(project,'app.js')))
  assert.equal(fs.readFileSync(path.join(project,'next.txt'),'utf8'),'后续笔记')

  await send('/plan 只读规划',write('plan.md','测试违规调用'))
  s=await done('/plan 只读规划')
  assert(last(s).plan&&last(s).mode==='read')
  assert(last(s).items.some(i=>i.tool==='Write'&&i.failed))
  assert(!fs.existsSync(path.join(project,'plan.md')))
  const tools=await app.evaluate(()=>globalThis.assistMock.tools)
  assert(tools.length&&tools.every(round=>!round.includes('Write')))
  assert.equal(s.access,'assist')

  await send('下一轮笔记',write('resume.md','新笔记'))
  s=await done('下一轮笔记')
  assert.equal(last(s).items.filter(i=>i.assisted).length,1)
  assert.equal(fs.readFileSync(path.join(project,'resume.md'),'utf8'),'新笔记')
  await w.keyboard.press('Control+n')
  await wait(s=>s.standalone&&!s.chat&&s.access==='ask')
  await w.locator('.stage .welcome').waitFor()
  await send('独立对话',write('draft.md','另一份草稿'))
  s=await wait(s=>s.pending[0]?.summary==='draft.md')
  assert.notEqual(s.chat,chat)
  assert(!fs.existsSync(path.join(s.project,'draft.md')))
  await button('拒绝').click()
  await done('独立对话')
  assert.equal((await call('open',{id:chat})).access,'assist')
  await w.reload()
  await w.locator('.control.permission').waitFor()
  await send('修改权限',write('review.js','one'),write('second.js','two'))
  await wait(s=>s.pending.length===1)
  await w.locator('.control.permission').click()
  await w.locator('.popOption b').getByText('完全访问',{exact:true}).click()
  await button('开启完全访问').click()
  s=await done('修改权限')
  assert.equal(s.access,'full')
  assert.equal(fs.readFileSync(path.join(project,'second.js'),'utf8'),'two')
  await w.locator('.control.permission').click()
  await w.locator('.popOption b').getByText('逐项确认',{exact:true}).click()
  await wait(s=>s.access==='ask')
  await send('运行时只读',write('blocked.js','one'),write('later.js','two'))
  await wait(s=>s.pending.length===1)
  await w.locator('.control.permission').click()
  await w.locator('.popOption b').getByText('只读分析',{exact:true}).click()
  await done('运行时只读')
  for(const name of ['blocked.js','later.js'])assert(!fs.existsSync(path.join(project,name)))
  const rows=await call('scan',{})
  assert.equal(rows.filter(r=>r.builtin).length,5)
  assert.deepEqual(errors,[])
  console.log('Assisted notes, project policy precedence, denial, plan, turn and chat boundaries OK')
}finally{
  for(const j of (await call('init')).pool)await call('stop',{id:j.id})
  await wait(s=>!s.pool.length)
  await app.close()
}
