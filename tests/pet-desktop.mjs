import {capture as image} from './capture.mjs'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/companion-'))
const data=path.join(base,'TechCode'),root=path.join(base,'示例项目')
fs.mkdirSync(root)
const store=new Store(data,root)
if(process.argv.includes('--look'))store.select('local','test-model')
store.project(root)
store.change({autoModels:false,freshAccess:'ask',access:'ask'})
const exe=process.argv.includes('--install')?(process.env.TECHCODE_EXE||path.resolve('../TechCode.exe')):
  path.resolve('out/TechCode/TechCode.exe')
const errors=[]
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const rpc=(p,op,args={})=>p.evaluate(([x,y])=>window.desktop.call(x,y),[op,args])
async function call(p,op,args){
  const result=await rpc(p,op,args)
  assert(!result.error,result.error||op)
  return result.value
}
let e,w,cat,m
async function open(){
  e=await _electron.launch({executablePath:exe,args:['--start-hidden'],env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1'},timeout:30000})
  w=await e.firstWindow()
  await init(w)
  await w.locator('.engine .on').waitFor({timeout:18000})
  assert.equal((await call(w,'init')).dir,data)
}
async function init(p){
  p.setDefaultTimeout(10000)
  p.on('pageerror',err=>errors.push(err.message))
  await (await e.browserWindow(p)).evaluate(win=>win.webContents.setBackgroundThrottling(false))
  await p.emulateMedia({reducedMotion:'reduce'})
}
const bounds=async p=>(await e.browserWindow(p)).evaluate(b=>b.getBounds())
async function idle(){
  await m.waitForFunction(()=>document.querySelector('.send[aria-label="发送"]')&&document.querySelector('.qTurn'),null,{timeout:180000})
  const {current}=await call(w,'init')
  assert.equal(current.turns.at(-1).status,'done',current.turns.at(-1).error)
  return current
}
const capture=(p,name)=>image(e,p,name)
async function getWindow(fn,selector){
  const newWin=e.waitForEvent('window',{timeout:15000})
  await fn()
  const p=await newWin
  await init(p)
  await p.locator(selector).first().waitFor()
  return p
}
await open()
try{
  cat=await getWindow(()=>call(w,'pet',{enabled:true}),'.cat')
  const original=await bounds(cat)
  console.log('Pet window',original)
  const img=await cat.locator('img').evaluateAll(els=>els.every(el=>el.naturalWidth>0))
  assert(img)
  await capture(cat,'pet')
  await cat.mouse.move(original.width/2,115)
  // CDP synthesizes pointer events without moving the Windows hardware cursor.
  if(process.platform==='win32')await e.evaluate(({screen},point)=>{
    globalThis.originalPetCursor=screen.getCursorScreenPoint
    screen.getCursorScreenPoint=()=>point
  },{x:original.x+original.width/2,y:original.y+115})
  await cat.mouse.down()
  if(process.platform==='win32')await e.evaluate(({screen},point)=>{screen.getCursorScreenPoint=()=>point},{x:original.x+original.width/2-24,y:original.y+95})

  await cat.mouse.move(original.width/2-24,95)
  await cat.mouse.up()
  await cat.waitForTimeout(150)
  if(process.platform==='win32')await e.evaluate(({screen})=>{screen.getCursorScreenPoint=globalThis.originalPetCursor})
  const dragged=await bounds(cat)
  assert(dragged.x<original.x&&dragged.y<original.y,JSON.stringify(dragged))
  assert(!(await call(cat,'counts')).open)
  const d=JSON.parse(fs.readFileSync(path.join(data,'pet.json'),'utf8'))
  assert(Math.abs(d.position.x-dragged.x)<=2)
  await call(w,'pet',{size:'large',top:false})
  await cat.waitForFunction(()=>Math.abs(document.querySelector('.cat').offsetWidth-128)<=2)
  await call(w,'pet',{size:'normal',top:true,reset:true})
  assert(Math.abs((await bounds(cat)).x-original.x)<=2)
  m=await getWindow(()=>button(cat,'与小红对话').click(),'.qCard textarea')
  assert((await call(cat,'counts')).open)
  assert.equal((await call(m,'brief')).scope.project,root)
  for(const p of [cat,m]){
    for(const op of ['init','save','permission','send','open','explore','view','list','scan','removeKey','quit','pet']){
      assert.match((await rpc(p,op)).error,/无权/)
    }
  }
  assert((await rpc(cat,'brief')).error)
  await capture(m,'quick-home')
  await m.locator('textarea').fill('这是保留在本地的草稿')
  const old=(await call(m,'brief')).scope
  await call(w,'save',{id:'deepseek',key:'sk-'+'e'.repeat(32),model:'deepseek-flash'})
  await button(m,'切换模型').click()
  await m.locator('.qSelect button[title=deepseek-flash]').click()
  await m.waitForFunction(()=>document.querySelector('.qModel')?.title.startsWith('deepseek-flash'))
  assert.equal(await m.locator('textarea').inputValue(),'')
  await button(m,'思考模式').click()
  await m.getByRole('slider',{name:'思考强度'}).press('End')
  await m.keyboard.press('Escape')
  assert.equal((await call(w,'init')).effort['deepseek/deepseek-flash'],'max')
  assert((await rpc(m,'choose',{scope:(await call(m,'brief')).scope,id:'deepseek',model:'deepseek-unknown'})).error)
  assert((await rpc(m,'submit',{scope:old,prompt:'must not be sent'})).error)
  await call(w,'select',{id:'local',model:old.model})
  await m.waitForFunction(()=>document.querySelector('textarea')?.value.includes('草稿'))
  await call(w,'theme',{theme:'dark'})
  await capture(m,'quick-dark')
  await call(w,'theme',{theme:'light'})
  await m.keyboard.press('Escape')
  await m.locator('textarea').waitFor({state:'detached'})
  assert((await rpc(m,'brief')).error)
  await button(w,'打开快捷对话').click()
  await m.waitForFunction(()=>document.querySelector('textarea')?.value.includes('草稿'))
  assert.equal((await call(w,'init')).current,null)
  console.log('Drag, click, close, sizes, restricted IPC, stale-context protection and draft restore OK')
  if(!process.argv.includes('--look'))await chat()
  await call(w,'pet',{size:'small',enabled:false})
  await e.close()
  await open()
  const p=(await call(w,'init')).pet
  assert(!p.enabled&&p.size==='small')
  cat=await getWindow(()=>call(w,'pet',{enabled:true}),'.cat')
  await cat.waitForFunction(()=>Math.abs(document.querySelector('.cat').offsetWidth-70)<=2)
  console.log('Settings and position restored on restart')
  assert.deepEqual(errors,[])
}finally{
  if(!w.isClosed()){
    for(const j of (await call(w,'init')).pool)await call(w,'stop',{id:j.id})
    for(let i=0;i<100&&(await call(w,'init')).pool.length;i++)await new Promise(r=>setTimeout(r,120))
    await e.close()
  }
}
async function chat(){
  const submit=async prompt=>{
    await m.locator('textarea').fill(prompt)
    await button(m,'发送').click()
    await m.waitForFunction(t=>Array.from(document.querySelectorAll('.qUser')).some(el=>el.textContent.includes(t)),prompt)
  }
  await submit('小红，项目代号是 TANGERINE-578。请用一句话跟我打招呼，带上这个代号。')
  await Promise.any([cat.locator('.work').waitFor(),m.locator('.qTurn .markdown').first().waitFor()])
  await capture(cat,'pet-work')
  const {id,session}=await idle()
  assert.match(await m.locator('.markdown').last().innerText(),/578/)
  assert.match(await w.locator('.markdown').last().innerText(),/578/)
  await capture(m,'quick-answer')
  await button(m,'回到主窗口').click()
  assert.equal((await call(w,'init')).chat,id)
  assert(!(await call(cat,'counts')).open)
  await w.locator('textarea').fill('请用 Write 工具把我刚告诉你的项目代号写入 confirm.txt。路径直接填 confirm.txt。')
  await button(w,'发送').click()
  await button(w,'允许一次').waitFor({timeout:130000})
  await cat.locator('.alert').waitFor()
  await button(cat,'与小红对话').click()
  await m.locator('.approveHint').waitFor()
  await m.locator('.petAsk').getByRole('button',{name:'允许一次'}).waitFor()
  assert.match(await m.locator('.petAsk').innerText(),/confirm\.txt/)
  await capture(m,'quick-review')
  const s=await call(w,'init')
  assert.equal(s.pending[0].tool,'Write')
  assert.equal(path.resolve(root,s.pending[0].summary),path.join(root,'confirm.txt'))
  assert((await rpc(m,'permission',{chat:s.chat,turn:s.current.turns.at(-1).id,id:s.pending[0].callId,yes:true})).error)
  assert(!fs.existsSync(path.join(root,'confirm.txt')))
  await button(m,'新对话').click()
  await m.getByText(/后台任务待确认/).waitFor()
  await m.locator('.approveHint').click()
  await button(w,'允许一次').waitFor()
  assert.equal((await call(w,'init')).chat,id)
  await button(w,'允许一次').click()
  await button(cat,'与小红对话').click()
  const chat=await idle()
  assert.equal(chat.session,session)
  assert.equal(chat.turns.length,2)
  assert.match(fs.readFileSync(path.join(root,'confirm.txt'),'utf8'),/578/)
  await submit('请调用 Write 工具把数字 123 写入 stop.txt。')
  await m.locator('.approveHint').waitFor({timeout:130000})
  await button(m,'停止任务').click()
  await m.getByText('任务已停止').waitFor({timeout:16000})
  await w.getByText('已停止任务').waitFor()
  assert(!fs.existsSync(path.join(root,'stop.txt')))
  console.log('Real local model: same thread, streaming, background approval, write and stop OK')
}
