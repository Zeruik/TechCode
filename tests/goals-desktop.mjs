// Isolated project, clipboard, dialog picker and scripted model. No cloud calls.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/goal-ui-'))
const project=path.join(base,'Project'),linked=path.join(base,'资料'),data=path.join(base,'TechCode')
fs.mkdirSync(project);fs.mkdirSync(linked)
const file=path.join(linked,'清单.csv'),csv='日期,名称,数量\n周一,纸笔,2\n周二,画夹,3'
fs.writeFileSync(file,csv)
new Store(data,project).change({autoModels:false,autoTitles:false,projectTitles:{[project]:{source:'manual',title:'表格校验'}}})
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
const pick=folder=>app.evaluate((_,folder)=>{globalThis.mock.folder=folder},folder)
const projectMenu=async name=>{
  await w.locator('.projectLink.active .mainLink').click({button:'right'})
  await btn(name).click()
}
const command=async(name,key='Enter')=>{
  await area.fill('/'+name)
  await w.locator('.slashList').waitFor()
  await area.press(key)
}
try{
  await w.locator('.engine .on').waitFor()
  await app.evaluate(({net,dialog,clipboard})=>{
    const f=globalThis.mock={requests:[],queue:[]}
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f.folder]})
    clipboard.readText=async()=>'模拟粘贴内容'
    net.fetch=async(url,opts)=>{
      if(url==='https://api.openai.com/v1/models')return Response.json({data:[{id:'gpt-6.2-astra'}]})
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
  await rpc('check',{id:'openai'})
  await rpc('mode',{id:'review',access:'auto'})
  await w.reload()
  await projectMenu('项目设置')
  await pick(linked)
  await btn('添加文件夹',dialog).click()
  await dialog.getByText(linked,{exact:true}).waitFor()
  for(const dir of [project,linked,base,data]){
    await pick(dir)
    await assert.rejects(rpc('folders',{project}))
  }
  await close()
  const memory='本项目的清单数量按件统计。'
  await projectMenu('项目记忆')
  await dialog.getByLabel('项目记忆').fill(memory)
  await btn('保存',dialog).click()
  await wait(s=>s.memories[project]===memory)
  await close()
  console.log('Linked folders and shared project memory saved')

  await area.fill('/')
  await w.locator('.slashList').waitFor()
  await area.press('ArrowDown')
  await area.press('Escape')
  await w.locator('.slashList').waitFor({state:'hidden'})
  await command('plan','Tab')
  assert.equal(await area.inputValue(),'/plan ')
  await command('team')
  assert.equal(await area.inputValue(),'/分工 ')
  await command('capture')
  await w.waitForFunction(()=>document.querySelector('.composer textarea').value==='模拟粘贴内容')
  await command('目标')
  assert.equal((await requests()).length,0)
  const goal='检查清单的三列表头，核对数量合计并报告结果。'
  await dialog.locator('textarea').fill(goal)
  await dialog.getByRole('spinbutton').fill('11')
  assert(await btn('开始目标',dialog).isDisabled())
  await dialog.getByRole('spinbutton').fill('1')
  const report=(state,evidence)=>['GoalStatus',{state,evidence}]
  await script([['Read',{file_path:file}],report('active','已核对表头，日期、名称和数量三列齐全。'),
    '接下来核对数量合计。',report('review','共两条记录。纸笔 2 件，画夹 3 件，合计 5 件。'),'清单核对完毕。'])
  await btn('开始目标',dialog).click()
  const s=await wait(s=>s.current?.turns[0]?.status==='done'&&!s.pool.length)
  const g=s.current.turns[0].goal
  assert.equal(g.state,'review')
  assert.equal(g.used,1)
  const req=await requests()
  assert.equal(req.length,5)
  assert(JSON.stringify(req[0].input).includes(memory))
  assert(JSON.stringify(req[1].input).includes('画夹,3'))
  assert(!req.at(-1).tools?.length)
  await assert.rejects(rpc('goalState',{chat:s.chat,id:'old',state:'done'}))
  await w.reload()
  await badge.click()
  assert.match(await dialog.innerText(),/合计 5 件/)
  const accept=btn('验收通过',dialog)
  const r=await accept.boundingBox()
  assert(r.y>0&&r.y+r.height<=await w.evaluate(()=>innerHeight))
  await capture(app,w,'goal-acceptance')
  await accept.click()
  await wait(s=>s.current.turns[0].goal.state==='done')
  console.log('Slash command keyboard actions, one continuation, memory, goal evidence and acceptance OK')

  await command('goal')
  await dialog.locator('textarea').fill('检查关联目录写入权限')
  await script([['Write',{file_path:file,content:'overwrite'}]])
  await btn('开始目标',dialog).click()
  const waiting=await wait(s=>s.pending[0]?.linked)
  const t=waiting.current.turns.at(-1),q=waiting.pending[0]
  assert(!q.rememberable)
  await assert.rejects(rpc('permission',{chat:s.chat,turn:t.id,id:q.callId,yes:true,grant:'exact'}))
  await assert.rejects(rpc('folders',{project,remove:linked}))
  await assert.rejects(rpc('goalState',{chat:s.chat,id:t.goal.id,state:'done'}))
  await btn('终止本轮').click()
  await wait(s=>s.current.turns.at(-1).goal.state==='paused'&&!s.pool.length)
  await badge.click()
  await script([report('review','原文件未改动。'),'等待验收。'])
  await btn('继续',dialog).click()
  await wait(s=>s.current.turns.at(-1).goal.state==='review'&&!s.pool.length)
  await badge.click()
  await btn('结束目标',dialog).click()
  await badge.waitFor({state:'hidden'})
  await projectMenu('项目设置')
  await btn('移除',dialog).click()
  await wait(s=>!s.folders[project].length)
  await close()
  assert.equal(fs.readFileSync(file,'utf8'),csv)
  assert.deepEqual(errors,[])
  console.log('Stop and resume, cancellation, linked write lock and unlink OK')
}finally{
  for(const job of (await rpc('init')).pool)await rpc('stop',{id:job.id})
  await wait(s=>!s.pool.length)
  await app.close()
}
