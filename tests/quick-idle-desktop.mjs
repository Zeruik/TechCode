import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/quick-idle-')),project=path.join(base,'Project')
fs.mkdirSync(project)
const store=new Store(path.join(base,'TechCode'),project)
store.select('local','test-model');store.change({autoModels:false,autoTitles:false})
const chat=store.begin('Offline fixture',[]),t=chat.turns[0]
t.status='done';t.items.push({kind:'text',content:Array.from({length:80},(_,i)=>'Line '+i).join('\n\n')});store.save(chat)
const dev=process.argv.includes('--dev'),executablePath=dev?createRequire(import.meta.url)('electron'):path.resolve('out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
const w=await app.firstWindow(),errors=[]
app.on('window',p=>p.on('pageerror',err=>errors.push(err.message)))
async function rpc(page,op,a){const reply=await page.evaluate(([op,a])=>window.desktop.call(op,a),[op,a]);assert(!reply.error,reply.error);return reply.value}
const spawn=async(op,a,selector)=>{
  const newPage=app.waitForEvent('window',{timeout:12000})
  await rpc(w,op,a)
  const page=await newPage
  await (await app.browserWindow(page)).evaluate(win=>win.webContents.setBackgroundThrottling(false))
  await page.locator(selector).first().waitFor()
  return page
}
try{
  await (await app.browserWindow(w)).evaluate(win=>win.webContents.setBackgroundThrottling(false))
  await w.getByRole('button',{name:'代码模式'}).waitFor()
  const pet=await spawn('pet',{enabled:true},'.cat')
  const q=await spawn('quick',{},'.qTurn')
  await q.locator('textarea').fill('My draft')
  await q.locator('.qScroll').evaluate(el=>{el.scrollTop=128;el.dispatchEvent(new Event('scroll'))})
  await rpc(q,'collapse')
  await w.waitForTimeout(12500)
  assert(!q.isClosed())
  await rpc(w,'quick')
  assert.equal(await q.locator('textarea').inputValue(),'My draft')
  assert.equal(await q.locator('.qScroll').evaluate(el=>el.scrollTop),128)
  await q.locator('textarea').fill('')
  await q.getByLabel('滚到底部').click()
  const closed=q.waitForEvent('close',{timeout:19000})
  await rpc(q,'collapse');await closed
  assert(!pet.isClosed())
  const p=await spawn('quick',{},'.qTurn')
  assert((await p.locator('.qTurn').innerText()).includes('Line 79'))
  // Synthetic pool notification: no command, provider call or credential.
  await (await app.browserWindow(p)).evaluate((win,id)=>win.webContents.send('change',{
    type:'brief-pool',pool:{count:1,target:id,status:'approval',waiting:0,start:Date.now()},chat:id
  }),chat.id)
  await p.locator('.approveHint').waitFor({timeout:5000})
  assert.deepEqual(errors,[])
  console.log('Quick-chat drafts, scroll, conditional teardown, reconstruction and pending-task notifications passed.')
}finally{await app.close().catch(()=>{})}
