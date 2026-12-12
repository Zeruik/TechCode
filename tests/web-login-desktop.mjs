// Synthetic sites and accounts. All website requests and external opens stay local.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'

fs.mkdirSync('qa',{recursive:true})
const dir=fs.mkdtempSync(path.resolve('qa/login-browser-'))
const data=path.join(dir,'TechCode'),project=path.join(dir,'Project')
fs.mkdirSync(project)
const store=new Store(data,project)
store.select('openai','gpt-6.2-astra')
store.change({autoModels:false,autoTitles:false,freshAccess:'ask',access:'ask'})
const url='https://www.canva.com/design/draft'
const auth='https://login.example.org/authorize'
const google='https://accounts.google.com/o/oauth2/v2/auth?state=PRIVATE_CALLBACK'
let app,w
const errors=[]
async function launch(){
  const bundle=process.argv.includes('--bundle')?path.resolve('out/TechCode/TechCode.exe'):null
  app=await _electron.launch({executablePath:bundle||undefined,args:[...(bundle?[]:[path.resolve('build/app')]),'--start-hidden'],
    env:{...process.env,LOCALAPPDATA:dir,USERPROFILE:dir,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
  w=await app.firstWindow()
  w.on('pageerror',e=>errors.push(e.message))
  await app.evaluate(({app,BrowserWindow,shell,net,session},auth)=>{
    const win=BrowserWindow.getAllWindows()[0]
    win.webContents.setBackgroundThrottling(false)
    // Exercise the consent checks in an isolated, hidden test window.
    win.isVisible=win.isFocused=()=>true
    app.on('browser-window-created',(_e,p)=>{p.show=()=>{globalThis.shown=true}})
    globalThis.opened=[];globalThis.requests=[];globalThis.sent=[];globalThis.steps=[]
    shell.openExternal=async target=>{opened.push(target)}
    net.request=()=>{throw Error('Offline test')}
    net.fetch=async(url,opts)=>{
      if(url!=='https://api.openai.com/v1/responses')throw Error('Offline test')
      sent.push(opts.body)
      const args=steps.shift()
      const output=args?[{type:'function_call',name:'Browser',call_id:crypto.randomUUID(),arguments:JSON.stringify(args)}]:
        [{type:'message',content:[{type:'output_text',text:'Done'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:80,output_tokens:24}}})+'\n\n')
    }
    for(const id of ['techcode-web','persist:techcode-personal']){
      const ses=session.fromPartition(id,{cache:false})
      ses.protocol.handle('https',req=>{
        requests.push(req.url)
        const body=req.url===auth?'<title>Pretend window title</title><input type="password" value="NEVER_READ_THIS">':
          '<title>工作画布</title><p id="statusLine">Welcome</p>'+
          '<script>window.mouseProof=[];for(const t of ["pointerdown","pointerup","click"])addEventListener(t,e=>mouseProof.push([e.type,e.isTrusted]),true)</script>'+
          '<button onclick="const w=window.open(\'about:blank\',\'choose\',\'width=600,height=420\');setTimeout(()=>w.location=\''+auth+'\',30)">Continue</button>'+
          '<script>onmessage=e=>{if(e.origin==="https://login.example.org")statusLine.textContent=e.data}</script>'
        return new Response(body,{headers:{'content-type':'text/html; charset=utf-8'}})
      })
    }
  },auth)
  w.setDefaultTimeout(12000)
  await w.emulateMedia({reducedMotion:'reduce'})
  await w.locator('.engine .on').waitFor()
}
const click=name=>w.getByRole('button',{name,exact:true}).last().click()
const raw=(op,a)=>w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
const rpc=async(kind,a={})=>{const r=await raw('web',{kind,...a});assert(!r.error,r.error);return r.value}
const state=()=>rpc('webState')
const wait=async f=>{
  for(let i=0;i<250;i++){if(await f())return;await w.waitForTimeout(50)}
  throw Error('Timeout: '+f+' '+JSON.stringify(await state()))
}
const website=(at,js)=>app.evaluate(({webContents},[at,js])=>{
  const wc=webContents.getAllWebContents().find(c=>c.getURL()===at)
  return wc?wc.executeJavaScript(js,true):null
},[at,js])
const list=kind=>rpc('libraryList',{list:kind})
async function snap(name){
  if(!process.argv.includes('--picture'))return
  await w.mouse.move(0,0)
  await w.waitForTimeout(330)
  const box=await w.locator('.webPane').boundingBox()
  const rect=Object.fromEntries(Object.entries(box).map(([k,v])=>[k,Math.round(v)]))
  const win=await app.browserWindow(w)
  const data=await win.evaluate(async(win,rect)=>(await win.webContents.capturePage(rect)).toPNG().toString('base64'),rect)
  fs.writeFileSync('qa/web-'+name+'.png',Buffer.from(data,'base64'))
}
try{
  await launch()
  const saved=await raw('save',{id:'openai',key:'sk-'+'Z'.repeat(40),model:'gpt-6.2-astra',use:true,remember:false})
  assert(!saved.error,saved.error)
  await w.reload()
  await click('TechCode 浏览器')
  await rpc('open',{url})
  const id=(await state()).id
  await click('收藏网页')
  await wait(async()=> (await list('bookmarks')).length===1)
  assert.equal((await list('history'))[0].url,url)

  // A real agent turn reads a mock site and clicks its sign-in button.
  await app.evaluate(()=>{steps.push({op:'read'},{op:'click',ref:1},{op:'read'})})
  assert.equal((await raw('init')).value.provider,'openai')
  await w.getByLabel('输入任务').fill('Open the demo.')
  await click('发送')
  await click('允许一次')
  await click('允许一次')
  await wait(()=>website(auth,'!!window.opener'))
  assert.deepEqual(await website(url,'window.mouseProof.slice(-3)'),[['pointerdown',true],['pointerup',true],['click',true]])
  await wait(async()=>(await state()).handoff?.waiting)
  assert.equal(await website(auth,'typeof window.desktop+":"+typeof require'),'undefined:undefined')
  const child=await app.evaluate(({webContents,BrowserWindow},auth)=>{
    const child=webContents.getAllWebContents().find(c=>c.getURL()===auth)
    const sessionOK=child.session===webContents.getAllWebContents().find(c=>c.getURL().startsWith("https://www.canva.com/")).session
    return {sessionOK,title:BrowserWindow.fromWebContents(child).getTitle(),shown:globalThis.shown}
  },auth)
  assert(child.title.includes('https://login.example.org')&&child.shown&&child.sessionOK,JSON.stringify(child))
  await website(auth,'window.opener.postMessage("SUCCESS","https://www.canva.com");setTimeout(window.close,25);true')
  await wait(async()=>(await state()).handoff?.kind==='finished')
  assert.equal(await website(url,'statusLine.textContent'),'SUCCESS')
  assert.equal((await state()).id,id)
  assert((await state()).handoff.waiting)
  await click('交回 AI')
  await click('允许一次')
  await wait(async()=>!(await raw('init')).value.pool.length)
  const sent=await app.evaluate(()=>globalThis.sent.join(' '))
  assert(sent.includes('SUCCESS')&&!sent.includes('NEVER_READ_THIS'))
  console.log('Agent click, blank→identity popup, opener, trusted title, postMessage, manual return and new approval passed.')

  await website(url,'window.open('+JSON.stringify(google)+',"google");true')
  await wait(async()=>(await state()).handoff?.kind==='google')
  assert.equal((await state()).handoff.external,'https://www.canva.com/login/')
  assert.deepEqual(await app.evaluate(()=>opened),[])
  assert((await raw('web',{kind:'externalLogin',key:'stale',tab:id})).error)
  await snap('google')
  await click('用系统浏览器登录')
  await wait(async()=>(await state()).handoff?.kind==='external')
  assert.deepEqual(await app.evaluate(()=>opened),['https://www.canva.com/login/'])
  assert(!(await app.evaluate(()=>requests.some(u=>u.includes('accounts.google.com')))))
  await click('取消')
  // Exercise a second common provider flow: the SDK opens a blank chooser
  // before assigning a Google authorization URL. It must be intercepted too.
  await app.evaluate(({webContents},url)=>{
    const wc=webContents.getAllWebContents().find(w=>w.getURL()===url)
    wc.emit('before-mouse-event',{}, {type:'mouseUp'})
  },url)
  await website(url,'const pane=window.open("about:blank","select","popup");setTimeout(()=>pane.location='+JSON.stringify(google)+',30);true')
  await wait(async()=> (await state()).handoff?.kind==='google'&&!(await state()).handoff.popup)
  assert(!(await app.evaluate(()=>requests.some(u=>u.includes('accounts.google.com')))))
  await click('取消')
  await rpc('open',{url:'https://www.canva.cn/login/'})
  await click('Canva 国际版')
  assert.equal((await app.evaluate(()=>opened)).at(-1),'https://www.canva.com/login/')
  await click('取消')
  await rpc('open',{url:google})
  await wait(async()=>(await state()).handoff?.kind==='google')
  assert.equal((await state()).handoff.external,'https://www.google.com/')
  await click('取消')
  await rpc('open',{url:'https://www.canva.com/login/?state=PRIVATE_CALLBACK'})
  await wait(async()=>(await state()).handoff?.site==='https://www.canva.com')
  await click('在个人标签页中登录')
  await wait(async()=>(await state()).personal&&(await state()).url==='https://www.canva.com/login/')
  assert.equal((await state()).personalDefault,true)
  await click('完成')
  await rpc('open',{url:'https://notes.example.org/notebook'})
  await click('收藏网页')
  await wait(async()=>(await list('bookmarks')).length===2)
  await rpc('open',{url:'https://notes.example.org/callback?code=PRIVATE_CALLBACK'})
  assert(!(await state()).library.eligible)
  await rpc('open',{url:'https://docs.example.org/pages'})
  await click('浏览历史')
  await w.locator('.webRecord').first().waitFor()
  assert(!(await list('history')).some(e=>e.url.includes('CALLBACK')||e.url===auth))
  await snap('history')
  await w.getByLabel('搜索标题或网址').fill('notes')
  assert.equal(await w.locator('.openRecord').count(),1)
  await w.locator('.openRecord').click()
  await wait(async()=>(await state()).url==='https://notes.example.org/notebook')
  assert((await state()).personal)
  await rpc('close')
  await app.close()
  assert(!fs.readFileSync(path.join(data,'web-library.json'),'utf8').includes('notebook'))
  await launch()
  await click('TechCode 浏览器')
  assert.equal((await list('bookmarks')).length,2)
  assert((await list('history')).every(e=>e.personal))
  await click('浏览历史')
  await click('清空历史')
  await click('确认清空')
  assert.equal((await list('history')).length,0)
  assert.equal((await list('bookmarks')).length,2)
  assert.deepEqual(errors,[])
  console.log('Google route, external consent, bookmark, history, privacy filtering, encrypted restart and clearing passed.')
}finally{
  await raw('stop').catch(()=>{})
  await w?.waitForTimeout(350).catch(()=>{})
  await app?.close().catch(()=>{})
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300})
}
