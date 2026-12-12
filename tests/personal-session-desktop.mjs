// Windows: set TECHCODE_EXE to the packaged TechCode.exe, then
// node tests/personal-session-desktop.mjs
import {_electron} from 'playwright-core'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Store} from '../src/store.mjs'

assert(process.env.TECHCODE_EXE,'Set TECHCODE_EXE to the packaged desktop executable')
const executablePath=fs.realpathSync(process.env.TECHCODE_EXE)
const tmp=fs.realpathSync(os.tmpdir()),base=fs.mkdtempSync(path.join(tmp,'tc-browser-personal-'))
const data=path.join(base,'TechCode'),project=path.join(base,'Project'),roaming=path.join(base,'Roaming')
const env={...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',
  USERPROFILE:base,HOME:base,LOCALAPPDATA:base,APPDATA:roaming}
const marker=randomUUID(),requests=new Map(),errors=[],checks=[]
let app,w,origin,signIns=0,visits=0
// HttpOnly proves that the response after restart really came from a signed-in
// request. The independent localStorage marker is never set during page load.
const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  if(req.method==='POST'&&req.url==='/enter'&&req.headers.origin===origin){
    signIns++
    res.writeHead(204,{'Set-Cookie':'tc_fixture='+marker+'; Max-Age=3600; HttpOnly; SameSite=Lax; Path=/'})
    return res.end()
  }
  if(req.method!=='GET'||!/^\/visit\/\d+$/.test(req.url))return res.writeHead(404).end()
  const signedIn=(req.headers.cookie||'').split(/;\s*/).includes('tc_fixture='+marker)
  requests.set(req.url,signedIn)
  res.setHeader('Content-Type','text/html; charset=utf-8')
  res.end(`<!doctype html><meta charset="utf-8"><title>本机测试</title>
    <output>${signedIn?'已登录':'未登录'}</output><button>登录</button>
    <script>
    document.querySelector('button').onclick=async e=>{
      if(!e.isTrusted)return
      const r=await fetch('/enter',{method:'POST'})
      if(!r.ok)return
      localStorage.setItem('tc_fixture','${marker}')
      location.reload()
    }
    </script>`)
})
const state=()=>w.evaluate(async()=>{
  const r=await window.desktop.call('web',{kind:'webState'})
  if(r.error)throw Error(r.error)
  return r.value
})
async function wait(label,check){
  const deadline=Date.now()+12000
  do{if(await check())return;await w.waitForTimeout(50)}while(Date.now()<deadline)
  const current=await state()
  console.log('navigation state',label,current?.personal,current?.busy,current?.url===origin+'/visit/'+visits,
    current?.error,await w.locator('.webError').allTextContents(),await w.evaluate(()=>document.activeElement?.getAttribute('aria-label')))
  throw Error('Timed out: '+label)
}
const click=(name,scope=w)=>scope.getByRole('button',{name,exact:true}).click()
const prefs=()=>w.locator('.webPrefs')
async function launch(){
  app=await _electron.launch({executablePath,env,args:['--start-hidden']})
  w=await app.firstWindow()
  w.on('pageerror',e=>errors.push(e.message))
  w.setDefaultTimeout(12000)
  const win=await app.browserWindow(w)
  await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
  const profile=await app.evaluate(({app})=>app.getPath('sessionData'))
  assert.equal(fs.realpathSync(profile),fs.realpathSync(data),'Must use an isolated profile')
  await click('TechCode 浏览器')
  await w.getByLabel('首页搜索').waitFor()
  const s=await state()
  assert.equal(s.tabs.length,1)
  return s.personal
}
async function quit(){
  // No manual cookie flush: test the application's normal shutdown path.
  await app.close()
  app=null
}
async function newTab(personal,plus=false){
  const before=await state()
  const label=personal?'新建个人标签页':'新建临时标签页'
  if(plus)await w.locator('.webHead > button').filter({has:w.locator('svg.lucide-plus')}).click()
  else{
    await click('浏览器设置')
    await click(label,prefs())
  }
  await wait(label,async()=>{
    const s=await state()
    return s.id!==before.id&&s.tabs.length===before.tabs.length+1
  })
  assert.equal((await state()).personal,personal,label)
  await w.getByLabel('首页搜索').waitFor()
}
async function visit(){
  const url=origin+'/visit/'+(++visits)
  const bar=w.getByLabel('网址',{exact:true})
  await bar.click()
  await bar.fill(url)
  assert.equal(await bar.inputValue(),url)
  await bar.press('Enter')
  await wait('navigate',async()=>{const s=await state();return s.url===url&&!s.busy})
  return url
}
async function verify(url,signedIn,label){
  await wait(label,async()=>{
    if(requests.get(new URL(url).pathname)!==signedIn)return false
    return app.evaluate(async({webContents},[url,marker,signedIn])=>{
      const wc=webContents.getAllWebContents().find(v=>v.getURL()===url)
      if(!wc||wc.isLoadingMainFrame())return false
      const [text,stored,hidden]=await wc.executeJavaScript(
        '[document.querySelector("output")?.textContent,localStorage.getItem("tc_fixture"),!document.cookie.includes("tc_fixture=")]')
      return hidden&&text===(signedIn?'已登录':'未登录')&&stored===(signedIn?marker:null)
    },[url,marker,signedIn])
  })
  checks.push(label);console.log('PASS',label)
}
async function signIn(url){
  // Send native Chromium input to this fixture only. The page rejects JS .click().
  await app.evaluate(async({webContents},url)=>{
    const wc=webContents.getAllWebContents().find(v=>v.getURL()===url)
    const {x,y,width,height}=await wc.executeJavaScript('document.querySelector("button").getBoundingClientRect().toJSON()')
    const channel=wc.debugger
    channel.attach()
    try{
      for(const type of ['mouseMoved','mousePressed','mouseReleased'])
        await channel.sendCommand('Input.dispatchMouseEvent',{type,x:x+width/2,y:y+height/2,
          ...(type==='mouseMoved'?{}:{button:'left',clickCount:1})})
    }finally{channel.detach()}
  },url)
}
try{
  fs.mkdirSync(project);fs.mkdirSync(roaming)
  new Store(data,project).change({autoModels:false,autoTitles:false})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  origin='http://127.0.0.1:'+server.address().port
  assert.equal(await launch(),false,'First manual tab should be temporary')
  await newTab(true)
  const account=await visit()
  await verify(account,false,'clean personal session')
  await signIn(account)
  await verify(account,true,'one trusted click signed in')
  await quit()

  assert.equal(await launch(),true,'Manual browser should remember personal mode')
  await verify(await visit(),true,'personal session survives full restart')
  await newTab(true,true)
  await verify(await visit(),true,'plus inherits personal session')
  await newTab(false)
  await verify(await visit(),false,'temporary page has neither credential nor local storage')
  await newTab(true)
  const retained=await visit()
  await verify(retained,true,'returning to personal keeps its session')
  await click('浏览器设置')
  await click('清除个人会话',prefs())
  await click('取消',prefs())
  await click('浏览器设置')
  await verify(await visit(),true,'cancel keeps personal session')
  await click('浏览器设置')
  await click('清除个人会话',prefs())
  await click('确认',prefs())
  await wait('close personal tabs',async()=>!(await state())?.tabs.some(t=>t.personal))
  await wait('clear persistent cookies',()=>app.evaluate(async({session},url)=>
    !(await session.fromPartition('persist:techcode-personal').cookies.get({url,name:'tc_fixture'})).length,origin))
  await quit()

  if(!await launch())await newTab(true)
  await verify(await visit(),false,'personal session stays signed out after clearing and restarting')
  assert.equal(signIns,1)
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({version:await app.evaluate(({app})=>app.getVersion()),checks,signIns}))
}finally{
  server.closeAllConnections();server.close()
  if(app)await quit()
  assert.equal(path.dirname(fs.realpathSync(base)),tmp)
  assert(path.basename(base).startsWith('tc-browser-personal-'))
  fs.rmSync(base,{recursive:true,force:true,maxRetries:6,retryDelay:200})
}
