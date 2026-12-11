// Optional real Ollama integration. All chats and patch records are synthetic.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {_electron} from 'playwright-core'
import {points} from '../src/logic-points.mjs'
import {Store} from '../src/store.mjs'

if(!process.argv.includes('--local'))throw Error('Pass --local to use an installed Ollama model')
fs.mkdirSync('qa',{recursive:true})
const dir=fs.mkdtempSync(path.resolve('qa/logic-ui-')),data=path.join(dir,'TechCode'),project=path.join(dir,'project')
fs.mkdirSync(project)
const store=new Store(data,project)
store.select('local','fixture:local')
store.change({autoModels:false,autoTitles:false})
const chat=store.begin('Synthetic task',[])
chat.title='Ｖｅｎｕｓ'
chat.turns[0].status='done'
store.save(chat)
const bundle=process.argv.includes('--bundle')?path.resolve('out/TechCode/TechCode.exe'):null
const errors=[]
let app,w
async function start(extra=[]){
  app=await _electron.launch({executablePath:bundle||undefined,args:[...(bundle?[]:[path.resolve('build/app')]),'--start-hidden',...extra],
    env:{...process.env,USERPROFILE:dir,LOCALAPPDATA:dir,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',TECHCODE_TEST_LOCAL_REPAIR:'1'}})
  w=await app.firstWindow()
  w.on('pageerror',e=>errors.push(e.message))
  await app.evaluate(({BrowserWindow,shell,net})=>{
    const win=BrowserWindow.getAllWindows()[0]
    win.webContents.setBackgroundThrottling(false)
    shell.openExternal=net.fetch=net.request=()=>{throw Error('External access disabled in test')}
  })
  w.setDefaultTimeout(12000)
  await w.emulateMedia({reducedMotion:'reduce'})
  await button('帮助与版权').waitFor()
}
const button=name=>w.getByRole('button',{name,exact:true})
const raw=(op,a)=>w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
const view=async()=>(await raw('init')).value.logicView
const desk=async()=>{await button('帮助与版权').click();await button('快速修复').click()}
async function focusFixture(){
  // Only in this hidden test process. Keep physical focus on the user's app.
  await app.evaluate(({BrowserWindow})=>{
    const win=BrowserWindow.getAllWindows()[0]
    win.isVisible=win.isFocused=()=>true
  })
}
async function search(expected){
  await w.keyboard.press('Control+k')
  await w.locator('.searchModal input').fill('venus')
  await w.waitForFunction(n=>document.querySelectorAll('.searchResults > button').length===n,expected)
  await w.getByRole('dialog').getByRole('button',{name:'关闭',exact:true}).click()
}
async function snap(name){
  if(!process.argv.includes('--picture'))return
  await w.mouse.move(0,0)
  await w.waitForTimeout(350)
  const box=await w.getByRole('dialog').boundingBox()
  const rect=Object.fromEntries(Object.entries(box).map(([k,v])=>[k,Math.round(v)]))
  const win=await app.browserWindow(w)
  const data=await win.evaluate(async(win,rect)=>(await win.webContents.capturePage(rect)).toPNG().toString('base64'),rect)
  fs.writeFileSync('qa/logic-'+name+'.png',Buffer.from(data,'base64'))
}
try{
  await start()
  await search(0)
  await desk()
  const models=w.locator('.logicModels select')
  await models.selectOption(process.env.TECHCODE_FIX_MODEL||'qwen3.5:4b')
  await snap('form')
  await button('生成并测试').click()
  await w.waitForFunction(()=>!!document.querySelector('.logicDiff')||!document.querySelector('.logicBody fieldset:disabled'),null,{timeout:160000})
  assert(await w.locator('.logicDiff .plus').isVisible(),await w.locator('.repairFooter').textContent())
  assert(await button('同意应用补丁').isEnabled(),await w.locator('.logicReview').textContent())
  assert.equal((await view()).rows.length,0)
  await snap('preview')
  await button('全部测试').click()
  assert.equal(await w.locator('.logicReview tbody tr').count(),13)
  const footer=await button('同意应用补丁').boundingBox(),viewport=await w.evaluate(()=>window.innerHeight)
  assert(footer.y+footer.height<=viewport)
  assert((await raw('logicApply',{nonce:'forged',confirmed:true})).error)
  await focusFixture()
  await button('同意应用补丁').click()
  await button('一键回滚').waitFor()
  assert.equal((await view()).rows[0].id,'chats')
  const saved=fs.readFileSync(path.join(data,'logic-repairs.json'),'utf8')
  assert(!saved.includes('normalize')&&!saved.includes('Ｔｅｃｈ'))
  await w.getByRole('dialog').getByRole('button',{name:'关闭',exact:true}).click()
  await search(1)
  await app.close()
  await start(['--no-local-repairs'])
  assert((await view()).disabled)
  await search(0)
  await app.close()
  await start()
  await search(1)
  await desk()
  await w.locator('.logicDiff').waitFor()
  await focusFixture()
  await button('一键回滚').click()
  await button('生成并测试').waitFor()
  await w.getByRole('dialog').getByRole('button',{name:'关闭',exact:true}).click()
  await search(0)
  assert.deepEqual((await view()).rows,[])
  if(process.argv.includes('--all'))for(const id of ['files','commands','table','code']){
    const v=await raw('logicPreview',{id,samples:[points[id].demo],model:process.env.TECHCODE_FIX_MODEL||'qwen3.5:4b'})
    assert(v.value?.passed,id+' '+(v.error||'failed checks'))
    console.log(id,v.value.checks.length+' checks passed')
    await raw('logicCancel')
  }
  assert.deepEqual(errors,[])
  console.log('Real Ollama code repair: live chat search, visible diff, focused approval, encrypted restart, safe mode and rollback passed.')
}finally{
  await app?.close().catch(()=>{})
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300})
}
