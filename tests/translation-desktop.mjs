// Opt-in Ollama test. The isolated web session gets only synthetic HTML.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'
fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/reading-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,theme:'dark'})
const dev=process.argv.includes('--dev'),executablePath=dev?createRequire(import.meta.url)('electron'):path.resolve('out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
const w=await app.firstWindow(),errors=[]
w.on('pageerror',e=>errors.push(e.message));w.setDefaultTimeout(15000)
await (await app.browserWindow(w)).evaluate(win=>{win.webContents.setBackgroundThrottling(false);win.showInactive()})
const rpc=async(kind,args={})=>{
  const r=await w.evaluate(([kind,a])=>window.desktop.call('web',{kind,...a}),[kind,args])
  if(r.error)throw Error(r.error)
  return r.value
}
const click=s=>w.getByRole('button',{name:s,exact:true}).click()
try{
  await app.evaluate(({session})=>{
    const s=session.fromPartition('techcode-web',{cache:false})
    // A synthetic protocol response has no network address. Mock only this test origin.
    const register=s.webRequest.onResponseStarted.bind(s.webRequest)
    globalThis.readCount=0
    s.webRequest.onResponseStarted=fn=>register(d=>{
      if(d.resourceType==='mainFrame'&&d.url==='https://guide.example.org/read')globalThis.readCount++
      fn(d.url.startsWith('https://guide.example.org/')?{...d,ip:'93.184.216.34'}:d)
    })
    s.protocol.handle('https',req=>new Response('<html lang="en"><body><h1>About this guide</h1><p>Select a folder to start a new project. The editor and terminal use the same directory.</p><form><p>Additional form text</p></form>'+(req.url.endsWith('/form')?'<div contenteditable="true"></div>':'')+'</body></html>',{headers:{'content-type':'text/html'}}))
  })
  await click('TechCode 浏览器');await w.getByLabel('首页搜索').waitFor()
  await click('浏览器设置');await w.getByRole('checkbox',{name:'自动翻译为界面语言'}).check();await click('浏览器设置')
  assert((await rpc('translationModels')).length)
  const url='https://guide.example.org/read'
  await rpc('open',{url})
  const article=w.locator('.readingArticle')
  await article.waitFor({timeout:85000})
  assert.match(await article.innerText(),/编辑器|编辑/)
  assert.equal(await article.locator('p').count(),2)
  await capture(app,w,'offline-reading')
  const doc=()=>app.evaluate(async({webContents})=>{
    const wc=webContents.getAllWebContents().find(c=>c.getURL()==='https://guide.example.org/read')
    return [globalThis.readCount,wc.navigationHistory.getActiveIndex(),await wc.executeJavaScript('performance.timeOrigin')]
  })
  const start=await doc()
  assert.equal(start[0],1)
  await article.evaluate(el=>el.dataset.redrawTest='kept')
  await click('浏览器设置')
  await click('浏览器设置')
  await click('放大面板')
  await click('恢复面板')
  await w.waitForTimeout(500)
  assert.equal(await article.getAttribute('data-redraw-test'),'kept')
  await click('查看原文');await article.waitFor({state:'detached'})
  await app.evaluate(async({webContents})=>{
    const wc=webContents.getAllWebContents().find(c=>c.getURL()==='https://guide.example.org/read')
    await wc.executeJavaScript("document.body.style.minHeight='4000px';window.scrollTo(0,500);document.title='Guide'")
  })
  await click('离线翻译');await article.waitFor()
  await click('查看原文');await article.waitFor({state:'detached'})
  assert.equal(await app.evaluate(({webContents})=>webContents.getAllWebContents().find(c=>c.getURL()==='https://guide.example.org/read').executeJavaScript('scrollY')),500)
  await click('离线翻译');await article.waitFor()
  assert.deepEqual(await doc(),start,'reading and settings must not reload, navigate or replace the document')
  const id=(await rpc('webState')).id
  await rpc('create',{personal:true})
  await article.waitFor({state:'detached'})
  const current=await rpc('webState')
  assert.equal((await rpc('translate',{tab:current.id,revision:current.revision})).status,'private')
  await rpc('switch',{id});await article.waitFor()
  await rpc('open',{url:'https://guide.example.org/form'})
  await w.getByText('仅翻译公开的无登录正文。此页保持原文。').waitFor()
  await rpc('back');await article.waitFor()
  await app.evaluate(async({webContents})=>{
    const wc=webContents.getAllWebContents().find(c=>c.getURL()==='https://guide.example.org/read')
    await wc.executeJavaScript("history.pushState({},'', '/login')")
  })
  await article.waitFor({state:'detached'})
  await w.getByText('仅翻译公开的无登录正文。此页保持原文。').waitFor()
  assert.deepEqual(errors,[])
  console.log('Local-only reading passed with real Ollama, synthetic HTTPS, tabs, original, back, private form and SPA.')
}catch(e){console.error(errors,await w.locator('body').innerText({timeout:1500}).catch(()=>''));throw e}
finally{await app.close()}
