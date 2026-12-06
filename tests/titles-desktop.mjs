// node tests/titles-desktop.mjs [--install | --dev]
// The default build is out/TechCode. The profile, projects and API replies are disposable.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/titles-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false})
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const e=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
try{
  const w=await e.firstWindow(),win=await e.browserWindow(w),errors=[]
  await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
  await w.emulateMedia({reducedMotion:'reduce'})
  w.setDefaultTimeout(14000)
  w.on('pageerror',err=>errors.push(err.message))
  const click=name=>w.getByRole('button',{name,exact:true}).last().click()
  const rpc=async(op,args)=>{
    const r=await w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])
    assert(!r.error,r.error)
    return r.value
  }
  const state=()=>rpc('init')
  async function wait(ok){
    const end=Date.now()+14000
    while(Date.now()<end){
      const v=await state()
      if(await ok(v))return v
      await w.waitForTimeout(60)
    }
    throw Error('Timeout waiting for '+ok)
  }
  const folder=w.locator('.projectLink.active .mainLink')
  const chat=w.locator('.convo.current .mainLink')
  const settled=()=>w.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  async function create(name=''){
    const before=(await state()).project
    await click('创建项目')
    await w.getByLabel('项目名称').fill(name)
    await click('创建')
    const {project:dir,projectTitles}=await wait(v=>v.project!==before&&!v.current)
    assert.equal(path.dirname(dir),project)
    assert.equal(projectTitles[dir].source,name?'manual':'pending')
    await w.getByLabel('项目名称').waitFor({state:'detached'})
    await folder.getByText(projectTitles[dir].title,{exact:true}).waitFor()
    await settled()
    return dir
  }
  async function send(message){
    await w.getByLabel('输入任务').fill(message)
    await click('发送')
    await wait(v=>v.current?.turns.at(-1)?.status==='done'&&v.current.turns.at(-1).prompt===message)
  }
  async function displayed(dir,folderTitle,chatTitle){
    await folder.getByText(folderTitle,{exact:true}).waitFor()
    await chat.getByText(chatTitle,{exact:true}).waitFor()
    assert.equal(await folder.getAttribute('title'),dir)
    assert.equal(await w.locator('.crumb').first().innerText(),folderTitle)
    assert(fs.statSync(dir).isDirectory())
  }
  await w.locator('.engine .on').waitFor()
  assert.equal((await state()).defaultProject,project)
  await e.evaluate(({net})=>{
    const f=globalThis.titleMock={requests:[],replies:['春季行程规划','迟到的标题','夏季行程规划','第二段行程','独自出行']}
    net.fetch=async(url,opts)=>{
      if(url!=='https://api.openai.com/v1/responses')throw Error('Unexpected network request')
      const req=JSON.parse(opts.body)
      let text='已完成。'
      if(!req.tools?.length){
        f.requests.push(req)
        text=f.replies.shift()
        if(f.requests.length===2)await new Promise(resolve=>{f.release=resolve})
      }else f.latest=JSON.stringify(req.input)
      const output=[{type:'message',content:[{type:'output_text',text}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:15,output_tokens:6}}})+'\n\n')
    }
  })
  await rpc('save',{id:'openai',key:'sk-'+'A'.repeat(40),model:'gpt-6.2-astra',use:true,remember:false})
  await w.reload()
  const first=await create()
  await send('安排春季出行。请列出计划。')
  await wait(v=>v.current?.titleSource==='auto'&&v.projectTitles[first]?.source==='auto')
  await displayed(first,'春季行程规划','春季行程规划')
  const requests=()=>e.evaluate(()=>globalThis.titleMock.requests)
  assert.equal((await requests())[0].model,'gpt-6.2-astra')
  assert.deepEqual((await requests())[0].input,[{role:'user',content:'安排春季出行。'}])

  const second=await create()
  await send('安排秋季出行。')
  await wait(()=>e.evaluate(()=>!!globalThis.titleMock.release))
  // Even saving the provisional title unchanged must lock it against a late response.
  const provisional=(await state()).current.title
  await chat.click({button:'right'})
  await click('重命名')
  assert.equal(await w.getByLabel('对话标题').inputValue(),provisional)
  await click('保存')
  await wait(v=>v.current.titleSource==='manual')
  await folder.click({button:'right'})
  await click('重命名项目')
  await w.getByLabel('项目名称').fill('家庭假期')
  await click('保存')
  await wait(v=>v.projectTitles[second].source==='manual')
  await e.evaluate(()=>globalThis.titleMock.release())
  await wait(async()=>(await rpc('metrics')).reduce((total,row)=>total+row.calls,0)===4)
  await w.reload()
  await displayed(second,'家庭假期',provisional)
  const locked=await state()
  assert.equal(locked.current.titleSource,'manual')
  assert.equal(locked.projectTitles[second].source,'manual')

  const third=await create('旅行日记')
  const buried='压缩前的中间段'
  const summer='安排夏季出行。'+'示例'.repeat(420)+buried+'行程'.repeat(400)
  await send(summer)
  await wait(v=>v.current?.titleSource==='auto')
  await displayed(third,'旅行日记','夏季行程规划')
  assert.equal((await state()).projectTitles[third].source,'manual')
  assert.equal((await requests()).length,3)
  console.log('Automatic titles, manual locks after delayed response and refresh, and named projects OK')

  const latest=()=>e.evaluate(()=>globalThis.titleMock.latest)
  const shared='项目内共享的行程规则',privateNote='当前行程专用座位'
  await click('查看上下文')
  await w.getByLabel('项目记忆',{exact:true}).fill(shared)
  await click('保存')
  await wait(s=>s.memories?.[third]===shared)
  await w.getByLabel('记忆范围').getByRole('button',{name:/仅当前对话/}).click()
  await w.getByLabel('对话记忆',{exact:true}).fill(privateNote)
  await click('保存')
  await wait(s=>s.current.memory===privateNote)
  const progress=w.locator('.studioPane progress')
  const before=Number(await progress.getAttribute('value'))
  await click('立即压缩')
  const compacted=await wait(s=>s.current.compression?.count===1)
  assert.equal(compacted.current.turns[0].prompt,summer)
  await w.getByText('查看实际摘录').click()
  assert(Number(await progress.getAttribute('value'))<before)
  assert(!(await w.locator('.summaryBody').innerText()).includes(buried))
  await w.reload()
  await click('查看上下文')
  assert(Number(await progress.getAttribute('value'))<before)
  await click('关闭')
  await send('继续刚才的行程')
  assert((await latest()).includes(shared))
  assert((await latest()).includes(privateNote))
  assert(!(await latest()).includes(buried))
  await click('查看上下文')
  await click('还原完整历史')
  await wait(s=>s.current.compression===null)
  await click('关闭')
  await send('参考完整行程')
  assert((await latest()).includes(buried))
  console.log('Immediate compression, visible estimates, durable request history and restore OK')

  await w.locator('.projectLink.active').getByRole('button',{name:'在项目中新建对话'}).click()
  await wait(s=>s.project===third&&!s.current&&!s.standalone)
  await chat.waitFor({state:'detached'})
  await settled()
  await send('开始第二段行程')
  const sibling=await wait(s=>s.current?.title==='第二段行程')
  assert((await latest()).includes(shared))
  assert(!(await latest()).includes(privateNote))

  await w.locator('nav button').first().click()
  await wait(s=>s.standalone&&!s.current)
  await chat.waitFor({state:'detached'})
  await settled()
  await send('规划独自出行')
  const single=await wait(s=>s.current?.title==='独自出行')
  assert(single.standalone)
  assert(!(await latest()).includes(shared))
  assert(!(await latest()).includes(privateNote))
  await click('查看上下文')
  await w.getByLabel('对话记忆',{exact:true}).fill('独立行程专用规则')
  assert.equal(await w.getByLabel('记忆范围').count(),0)
  await click('保存')
  await wait(s=>s.current.memory==='独立行程专用规则')
  await click('关闭')
  await send('继续独自出行')
  assert((await latest()).includes('独立行程专用规则'))
  console.log('Project and chat memories remain separate across sibling and independent chats OK')

  await rpc('open',{id:sibling.chat})
  await w.reload()
  await w.locator('.convo .mainLink').filter({hasText:'独自出行'}).click({button:'right'})
  await click('为此对话定时')
  assert.equal(await w.getByLabel('任务位置').inputValue(),single.project)
  assert.equal(await w.getByLabel('目标对话').inputValue(),single.chat)
  await w.getByLabel('任务位置').selectOption(third)
  await w.getByLabel('任务位置').selectOption(single.project)
  assert.equal(await w.getByLabel('目标对话').inputValue(),single.chat)
  await w.getByLabel('任务名称').fill('独立行程检查')
  await w.getByLabel('任务内容').fill('检查行程')
  await click('启用任务')
  await wait(s=>s.timers.some(r=>r.config.chat===single.chat&&r.config.project===single.project))
  console.log('Scheduling an independent chat from another project OK')
  assert.deepEqual(errors,[])
}finally{
  await e.evaluate(()=>globalThis.titleMock?.release?.()).catch(()=>{})
  await e.close()
}
