import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {engines,engineFor,addressUrl,browserUrl} from '../src/browser.search.mjs'
import {quotedFill} from '../src/web-actions.mjs'
import {WebLogins,loginSite} from '../src/browser.logins.mjs'
import {mkdtempSync,readFileSync} from 'node:fs'
import path from 'node:path'
import {tmpdir} from 'node:os'

test('search terms are encoded once and sent only to a registered engine',()=>{
  const term='C++ 中文 & CSS 布局 #123'
  for(const e of engines){
    const u=new URL(addressUrl(term,e.id))
    assert.equal(u.origin+u.pathname,e.url)
    assert.deepEqual([...u.searchParams.entries()],[[e.param,term]])
  }
  assert.equal(engineFor('__proto__').id,'bing')
  assert.equal(new URL(addressUrl('site:github.com 中文')).searchParams.get('q'),'site:github.com 中文')
  assert.throws(()=>browserUrl(term))
})

test('web and loopback addresses stay out of searches',()=>{
  for(const [input,url] of [
    [' developer.mozilla.org/zh-CN/ ','https://developer.mozilla.org/zh-CN/'],
    ['localhost:5173/foo','http://localhost:5173/foo'],
    ['127.0.0.1:8000','http://127.0.0.1:8000/'],
    ['[::1]:3000','http://[::1]:3000/'],
    ['https://example.org/a%20b.pdf','https://example.org/a%20b.pdf']
  ])assert.equal(addressUrl(input,'baidu'),url)
})

test('unsafe or malformed addresses, credentials and local paths cannot become searches',()=>{
  for(const value of [
    '',null,'http://example.org','data:text/plain,hi','javascript:alert(1)','about:blank','https:/wrong',
    'file:///Users/demo/','E:\\Demo Project','c:/work','/etc/hosts','../secrets','How to open ~/draft','./tmp',
    'report.docx','foo/bar','open private/config.ini','\\\\server\\share','https://a:b@example.org','demo@example.org',
    'https://example.org/?access_token=value','api_key=dummy','%73k-'+('a'.repeat(20)),
    'abcd\nx','ghp_'+'z'.repeat(25),'https://example.org/?q=E%253A%255Cdraft','x'.repeat(4100)
  ])assert.throws(()=>addressUrl(value))
})

test('returning home immediately invalidates pending agent approvals and the old page',async()=>{
  // Stub Electron only for this isolated unit test. Exercise real WebPanel.control.
  const web=await testPanel()
  let old='https://example.org/previous'
  web.wc={getURL:()=>old,isLoadingMainFrame:()=>false,isDestroyed:()=>false};web.tab={wc:web.wc,generation:0};web.tabs.push(web.tab);web.sync=()=>{}
  const c={signal:AbortSignal.timeout(5000)}
  web.refs={controls:[]}
  await assert.rejects(web.control(c,{op:'read'},()=>web.resetHome()),/状态已改变/)
  assert.equal(web.refs,null)
  assert.equal(web.address(),'')
  await assert.rejects(web.control(c,{op:'read'},()=>assert.fail('Prior URL exposed')),/请先打开/)
  old='about:blank'
  web.tab.goingHome=web.goingHome=false
  assert.equal(web.address(),'')
  await assert.rejects(web.control(c,{op:'back'},()=>assert.fail('Prior URL exposed')),/请先打开/)
  web.tab.personal=true
  await assert.rejects(web.control(c,{op:'open',url:'https://example.org'},()=>assert.fail()),/个人标签页/)
  web.tab.personal=false
  old='https://example.org/new'
  Object.assign(c,{id:'turn',chatId:'chat',announce(){},allowFull:()=>true,confirm:()=>true})
  web.wc.executeJavaScriptInIsolatedWorld=async()=>({controls:[{label:'submit',link:'https://other.test/form'}]})
  c.confirm=()=>assert.fail('unexpected confirmation in full access')
  await web.control(c,{op:'read'},(_s,_p,auto)=>assert.equal(auto,true))
  c.allowFull=()=>false
  await web.control(c,{op:'read'},(_s,_p,auto)=>assert.equal(auto,false))
  c.allowFull=()=>true
  const events=[]
  Object.assign(web.wc,{getZoomFactor:()=>1,isDestroyed:()=>false,sendInputEvent:event=>events.push(event.type),
    executeJavaScriptInIsolatedWorld:async(_,scripts)=>scripts[0].code==='globalThis.tcClickReceipt'||
      (scripts[0].code.includes('"prepare":true')?{ready:true}:{point:{x:12,y:19}})})
  await web.control(c,{op:'click',ref:1},(_s,_p,auto)=>assert.equal(auto,false))
  assert.deepEqual(events,['mouseMove','mouseDown','mouseUp'])
  web.revoke('chat')
  assert.ok(!web.grant)
})

test('saved logins require encrypted storage, a stable site and the exact HTTPS origin',async()=>{
  const map=new Map()
  let secure=false
  const dir=mkdtempSync(path.join(tmpdir(),'tc-logins-'))
  const logins=new WebLogins(dir,{
    isAsyncEncryptionAvailable:()=>secure,
    getSelectedStorageBackend:()=> 'gnome_libsecret',
    encryptStringAsync:v=>{map.set('opaque',v);return Buffer.from('opaque')},
    decryptStringAsync:v=>({result:map.get(v.toString())})
  })
  const origin='https://example.test'
  assert.equal(loginSite(origin+'/login'),origin)
  assert.equal(loginSite('http://localhost'),'')
  const data={user:'test-name',password:'fake-value'}
  await assert.rejects(logins.save(origin,data,()=>true))
  secure=true
  await assert.rejects(logins.save(origin,data,()=>false))
  await logins.save(origin,data,()=>true)
  assert.ok(!readFileSync(logins.file,'utf8').includes('fake-value'))
  assert.deepEqual(await logins.get(origin),{...data,origin})
  await assert.rejects(logins.get(origin+':444'))
  assert.ok(!logins.has('https://other.example.test'))
  const inFlight=logins.get(origin)
  logins.clear(origin)
  await assert.rejects(inFlight)
  assert.ok(!logins.has(origin))
})

test('browser fill retains unambiguous user-quoted spacing',()=>{
  assert.equal(quotedFill('输入“验收42”','验收 42'),'验收42')
  assert.equal(quotedFill('输入“New York”','NewYork'),'New York')
  assert.equal(quotedFill('比较“A B”和“AB”','A B'),'A B')
  assert.equal(quotedFill('输入“123”','132'),'132')
})

async function testPanel(){
  const hooks=registerHooks({resolve(id,ctx,next){
    if(id==='electron')return {url:'data:text/javascript,export let WebContentsView,session,BrowserWindow,shell',shortCircuit:true}
    return next(id,ctx)
  }})
  let web
  try{web=new (await import('../src/browser.mjs')).WebPanel()}finally{hooks.deregister()}
  web.sync=()=>{}
  web.create=(personal,owner)=>{
    const tab={id:'tab-'+web.tabs.length,personal,owner,generation:0,view:{getVisible:()=>true}}
    tab.wc={getURL:()=>tab.url,getTitle:()=>'Example Domains',isDestroyed:()=>false,
      isLoadingMainFrame:()=>false,executeJavaScriptInIsolatedWorld:async()=>({controls:[],body:'example.org'})}
    web.tabs.push(tab)
    web.tab??=tab
    return tab
  }
  web.navigateTab=async(tab,url)=>{tab.generation++;tab.url=url}
  return web
}

const exampleUrl='https://www.iana.org/help/example-domains'
const singlePage=()=>({chatId:'sample',id:'turn',prompt:'新建临时标签页，读取 '+exampleUrl+' 再核对附件 PDF 第 2 页。',signal:AbortSignal.timeout(5000)})

test('single-source retries reuse only the same live page and cannot send a local PDF',async()=>{
  const web=await testPanel(),c=singlePage(),approvals=[]
  const go=input=>web.control(c,input,(_s,_p,auto)=>approvals.push(auto))
  const {tabId}=JSON.parse(await go({op:'new'}))
  assert.match(await go({op:'open',tabId,url:exampleUrl}),/无需重复打开/)
  assert.match(await go({op:'read',tabId}),/example.org/)
  await assert.rejects(go({op:'open',tabId,url:'file:///C:/sample.pdf'}),/本地文件/)
  const retry=JSON.parse(await go({op:'new',url:exampleUrl}))
  assert.equal(retry.tabId,tabId)
  assert.equal(retry.reused,true)
  await assert.rejects(go({op:'new'}),/重复打开/)
  assert.equal(web.tabs.length,1)
  assert.deepEqual(approvals,[false,false])
  web.tabs[0].generation++
  assert.notEqual(JSON.parse(await go({op:'new'})).tabId,tabId)
  c.id='next-turn'
  await go({op:'new'})
  c.chatId='other-chat'
  await go({op:'new'})
  assert.equal(web.tabs.length,4)
  assert.deepEqual(approvals,[false,false,false,false,false])
})

test('deliberate same-URL temporary pages keep independent identities under full access',async()=>{
  for(const prompt of ['开三个临时标签页，分别访问 '+exampleUrl,'开两个独立的临时标签页 '+exampleUrl,
    '资料页 '+exampleUrl+' 排版页 '+exampleUrl,'open two tabs at '+exampleUrl,undefined]){
    const web=await testPanel(),c={...singlePage(),prompt,allowFull:()=>true}
    const go=()=>web.control(c,{op:'new',url:exampleUrl},(_s,_p,auto)=>assert.equal(auto,true))
    assert.notEqual(JSON.parse(await go()).tabId,JSON.parse(await go()).tabId)
  }
})

test('a missing tab id cannot overwrite a different foreground page on an open retry',async()=>{
  const web=await testPanel(),c=singlePage()
  const active=web.create(false,null)
  active.url='https://example.org/unrelated'
  const {tabId}=JSON.parse(await web.control(c,{op:'new'},()=>{}))
  await assert.rejects(web.control(c,{op:'open'},()=>assert.fail()),e=>e.message.includes(tabId))
  assert.equal(web.tab,active)
  assert.equal(active.url,'https://example.org/unrelated')
})

test('dropping full access mid-read cannot disclose the result or leave usable refs',async()=>{
  const web=await testPanel(),c={...singlePage(),allowFull:()=>true}
  const {tabId}=JSON.parse(await web.control(c,{op:'new'},()=>web.revoke('other-chat')))
  web.tab.wc.executeJavaScriptInIsolatedWorld=async()=>{
    c.allowFull=()=>false
    return {controls:[{label:'click'}],body:'never returned'}
  }
  await assert.rejects(web.control(c,{op:'read',tabId},(_s,_p,auto)=>assert.equal(auto,true)),/网页操作失败/)
  assert.ok(!web.tab.snapshot)
})

test('withdrawn grants cannot open a late page, and login pages need manual approval',async()=>{
  const web=await testPanel(),c=singlePage()
  await assert.rejects(web.control(c,{op:'new'},()=>web.revoke(c.chatId)),/授权已改变/)
  c.allowFull=()=>true
  await assert.rejects(web.control(c,{op:'new'},()=>{c.allowFull=()=>false}),/授权已改变/)
  assert.equal(web.tabs.length,0)
  c.allowFull=()=>true
  const {tabId}=JSON.parse(await web.control(c,{op:'new'},(_s,_p,auto)=>assert.equal(auto,true)))
  await web.control(c,{op:'open',tabId,url:'https://example.org/login'},(_s,_p,auto)=>assert.equal(auto,false))
  await assert.rejects(web.control(c,{op:'new',url:'https://example.org/?password=sample'},()=>assert.fail()),/凭据/)
})

test('Full access distinguishes the requested development server from a model-supplied private site',async()=>{
  const web=await testPanel(),seen=[]
  const c={...singlePage(),prompt:'看看页面',allowFull:()=>true}
  const ask=(_s,_p,auto,policy)=>seen.push([auto,policy.browserAuto])
  const url='http://localhost:1234/'
  const tabId=JSON.parse(await web.control(c,{op:'new',url},ask)).tabId
  await web.control(c,{op:'read',tabId},ask)
  assert.deepEqual(seen,[[false,false],[false,false]])
  c.prompt='检查 http://localhost:1234/report'
  await web.control(c,{op:'read',tabId},ask)
  assert.deepEqual(seen.at(-1),[true,true])
  for(const other of ['http://127.0.0.1:1234/','https://192.168.2.3/','https://10.0.1.2/','https://[::1]/','https://printer.local/','http://localhost:5678/']){
    await web.control(c,{op:'new',url:other},(_a,_b,auto,policy)=>{
      assert.equal(auto,false);assert.equal(policy.browserAuto,false);throw Error('explicit confirmation needed')
    }).then(()=>assert.fail(),error=>assert.match(error.message,/explicit confirmation needed/))
  }
})

test('A local read of one named public URL gets a stable page for the next Read, not the user’s foreground tab',async()=>{
  const web=await testPanel(),c={...singlePage(),provider:'local'}
  const original=web.create(false)
  original.url='https://example.org/notes'
  const approvals=[]
  const ask=summary=>approvals.push(summary)
  const opened=await web.control(c,{op:'open'},ask)
  assert.equal(web.tab,original)
  assert.equal(original.url,'https://example.org/notes')
  const {tabId}=JSON.parse(opened)
  assert.notEqual(tabId,original.id)
  assert.equal(web.tabs.find(t=>t.id===tabId)?.owner,c.chatId)
  await assert.rejects(web.control(c,{op:'read',tabId:'1'},ask),/tabId/)
  assert.equal(approvals.length,1)
  assert.match(await web.control(c,{op:'read',tabId},ask),/example.org/)
  assert.equal(approvals.length,2)
  assert.equal(web.tab,original)
})
