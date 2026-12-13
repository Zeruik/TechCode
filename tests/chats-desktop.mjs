// node tests/chats-desktop.mjs [--dev | --install]. Synthetic API, isolated profile.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {scope} from '../src/companion-state.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/chats-')),project=path.join(base,'Project')
fs.mkdirSync(project)
const store=new Store(path.join(base,'TechCode'),project)
store.change({autoModels:false,autoTitles:false,memories:{[project]:'PROJECT_ONLY_MARKER'}})
store.newChat()
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
const w=await app.firstWindow(),errors=[]
const raw=(op,a)=>w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
async function rpc(op,a){const r=await raw(op,a);assert(!r.error,r.error);return r.value}
const state=()=>rpc('init')
async function wait(ok){
  const end=Date.now()+12000
  for(;;){
    const s=await state()
    if(ok(s))return s
    if(Date.now()>end)throw Error('Timed out: '+ok+' · '+s.current?.turns.at(-1)?.status)
    await w.waitForTimeout(60)
  }
}
try{
  await (await app.browserWindow(w)).evaluate(x=>x.webContents.setBackgroundThrottling(false))
  await w.emulateMedia({reducedMotion:'reduce'})
  w.on('pageerror',err=>errors.push(err.message))
  w.setDefaultTimeout(10000)
  await w.locator('.engine .on').waitFor()
  await app.evaluate(({net})=>{
    globalThis.steps=[]
    net.fetch=async(url,opts)=>{
      if(url.endsWith('/models'))return Response.json({data:[{id:'gpt-6.2-astra'},{id:'gpt-6.1-sol'}]})
      if(url!=='https://api.openai.com/v1/responses')throw Error('Unexpected request')
      globalThis.projectMarker=opts.body.includes('PROJECT_ONLY_MARKER')
      const [name,args]=globalThis.steps.shift()||[]
      const output=name?[{type:'function_call',call_id:crypto.randomUUID(),name,arguments:JSON.stringify(args)}]:
        [{type:'message',content:[{type:'output_text',text:'示例回复'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:12,output_tokens:3}}})+'\n\n')
    }
  })
  const click=name=>w.getByRole('button',{name,exact:true}).last().click()
  const marker=()=>app.evaluate(()=>globalThis.projectMarker)
  const context=()=>w.locator('.convo.current .mainLink').click({button:'right'})
  const done=prompt=>wait(s=>s.current?.turns.at(-1).prompt===prompt&&s.current.turns.at(-1).status==='done'&&!s.pool.length)
  async function send(prompt,steps=[]){
    await app.evaluate((_,steps)=>{globalThis.steps=steps},steps)
    await w.getByLabel('输入任务').fill(prompt)
    await click('发送')
  }
  async function level(label){
    await w.locator('.control.permission').click()
    await w.locator('.popOption b').getByText(label,{exact:true}).click()
  }
  await rpc('save',{id:'openai',key:'sk-'+'A'.repeat(36),model:'gpt-6.2-astra',use:true,remember:false})
  await rpc('check',{id:'openai'})
  await rpc('team',{key:'openai/gpt-6.2-astra',lead:{name:'甲',avatar:1},effort:'high',
    team:{enabled:true,provider:'openai',model:'gpt-6.1-sol',effort:'medium',limit:2}})
  await w.reload()
  const trust=w.getByRole('dialog',{name:'为当前对话开启完全访问？'})
  await level('完全访问')
  await trust.waitFor()
  assert.equal(await w.evaluate(()=>document.activeElement.textContent),'取消')
  await w.keyboard.press('Enter')
  await trust.waitFor({state:'detached'})
  assert.notEqual((await state()).access,'full')
  assert((await raw('mode',{id:'review',access:'full',scope:scope(await state())})).error)
  await level('完全访问')
  await click('开启完全访问')
  await trust.waitFor({state:'detached'})
  await send('对话甲',[
    ['Write',{file_path:'sample.txt',content:'one'}],
    ['Browser',{op:'open',url:'http://localhost:1234/'}]
  ])
  await wait(s=>s.pending[0]?.tool==='Browser')
  await click('拒绝')
  const a=await done('对话甲')
  assert.equal(a.access,'full')
  assert(a.standalone&&!a.projects.includes(a.project))
  assert.equal(fs.readFileSync(path.join(a.project,'sample.txt'),'utf8'),'one')
  assert.equal(await marker(),false)
  assert((await raw('memory',{project:a.project,text:'unsaved'})).error)

  await w.locator('.sidebar nav button').first().click()
  const blank=await wait(s=>!s.chat)
  assert.equal(blank.access,'auto')
  assert.notEqual(blank.project,a.project)
  assert.equal(path.dirname(blank.project),store.loose)
  assert((await raw('mode',{id:'review',access:'full',trust:true,scope:scope(a)})).error)
  await rpc('select',{id:'openai',model:'gpt-6.1-sol'})
  const changeTeam={key:'openai/gpt-6.1-sol',lead:{name:'乙',avatar:2},effort:'medium',team:{enabled:false}}
  for(const limit of [null,0,11])assert((await raw('team',{...changeTeam,team:{enabled:false,limit}})).error)
  await rpc('team',changeTeam)
  await w.reload()
  await w.locator('.engine .on').waitFor()
  assert.equal((await state()).agentLimit,2)
  await level('逐项确认')
  await send('对话乙',[['Write',{file_path:'sample.txt',content:'two'}]])
  await wait(s=>s.pending[0]?.tool==='Write')
  await click('拒绝')
  const b=await done('对话乙')
  assert(!fs.existsSync(path.join(b.project,'sample.txt')))
  await level('只读分析')
  const savedB=await wait(s=>s.mode==='read')
  for(const expected of [a,savedB,a]){
    await w.locator('.looseChats .mainLink').filter({hasText:expected.current.title}).click()
    const actual=await wait(s=>s.chat===expected.chat)
    assert.deepEqual(scope(actual),scope(expected))
    await w.locator('.convo.current .mainLink').filter({hasText:expected.current.title}).waitFor()
  }

  await context()
  await click('加入项目或新建项目')
  await w.getByRole('combobox').selectOption(project)
  await click('确认加入')
  const grouped=await wait(s=>s.project===project&&s.chat===a.chat)
  await w.locator('.projectGroup .convo.current .mainLink').waitFor()
  assert(!grouped.standalone)
  assert.equal(grouped.access,'ask')
  assert.equal(grouped.current.turns[0].originProject,a.project)
  assert((await raw('group',{id:a.chat,path:project})).error)
  await context()
  await click('移至其他项目')
  assert(!(await w.getByRole('combobox').evaluate(sel=>Array.from(sel.options,x=>x.value))).includes(project))
  await click('取消')
  await send('项目内')
  await done('项目内')
  assert.equal(await marker(),true)
  await context()
  await click('移出项目')
  await w.getByRole('dialog',{name:'移出项目'}).waitFor()
  await click('移出项目')
  const detached=await wait(s=>s.standalone&&s.chat===a.chat)
  await w.locator('.looseChats .convo.current .mainLink').waitFor()
  assert.equal(detached.access,'ask')
  assert.equal(path.dirname(detached.project),store.loose)
  assert.notEqual(detached.project,a.project)
  assert.equal(detached.current.turns[1].originProject,project)
  assert(!fs.existsSync(path.join(detached.project,'sample.txt')))
  assert(fs.existsSync(path.join(a.project,'sample.txt')))
  await send('移出后')
  await done('移出后')
  assert.equal(await marker(),false)
  assert.deepEqual(errors,[])
  console.log('Independent chats, option retention, full access consent and scope, project join, duplicate rejection, detach and memory OK')
}finally{
  for(const j of (await state()).pool)await rpc('stop',{id:j.id})
  await wait(s=>!s.pool.length)
  await app.close()
}
