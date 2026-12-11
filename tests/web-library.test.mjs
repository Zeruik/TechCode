import {secureLink} from '../src/web-login-policy.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {BrowserLibrary} from '../src/browser-library.mjs'
import {googleAuth,googleChoice,popupRoute,externalLogin,privatePage,libraryUrl,libraryTitle} from '../src/web-login-policy.mjs'

test('Google login is handled outside the embedded view. External URLs contain no authorization data',()=>{
  const origin='https://www.canva.com'
  assert.equal(externalLogin(origin),origin+'/login/')
  assert.equal(externalLogin('https://www.canva.cn'),'https://www.canva.cn/login/')
  assert.equal(externalLogin('https://example.org:4431'),'https://example.org:4431/')
  for(const at of [origin+'/login/?state=private','https://accounts.google.com','http://127.0.0.1','https://demo:pw@example.com','file:///x','javascript:alert(1)'])assert.equal(externalLogin(at),'')
  for(const at of ['https://accounts.google.com/o/oauth2/auth','https://accounts.google.com./v3/signin','https://www.google.com/accounts/ServiceLogin']){
    assert(googleAuth(at));assert.equal(popupRoute({url:at},origin),'google')
  }
  for(const at of ['https://accounts.google.com.fake.test','https://www.google.com/search?q=google','https://google.com@attacker.example.org/'])assert(!googleAuth(at))
  for(const text of ['使用 Google 账号登录','BUTTON Sign in with Google','Continue with Google','谷歌登录'])assert(googleChoice(text))
  assert(!googleChoice('Open Google Docs'))
})

test('blank, named, POST and authorization popups preserve their opener without unsafe schemes',()=>{
  const site='https://www.example.org'
  for(const d of [{url:'about:blank'},{url:''},{url:site+'/oauth/authorize'},
    {url:site,postBody:{}},{url:site,frameName:'chooser'},{url:site,features:'popup'}])assert.equal(popupRoute(d,site),'popup')
  for(const url of ['javascript:alert(1)','file:///x','data:text/html,bad','blob:https://www.example.org/x','http://localhost:3000','ms-settings:','https://user:pw@example.org/'])assert.equal(popupRoute({url},site),'deny')
  assert.equal(popupRoute({url:'https://developer.mozilla.org/',frameName:'_blank'},site),'tab')
})

test('filters sensitive routes and encoded return credentials but retains search and safe deep links',()=>{
  for(const path of ['login/','oauth2/start','sso?x=y','#/auth/login','callback?x=foo',
    '?state=private','?%2563ode=private','?redirect_uri=x','#access_token=private','?client_id=1','download?X-Amz-Signature=abcdef','/login','?q=%253Ftoken%253Dprivate']){
    const url='https://example.org/'+path
    assert(privatePage(url),path);assert.equal(libraryUrl(url),'',path)
  }
  assert.equal(libraryUrl('https://example.org/?q=web&utm_source=track#section'),'https://example.org/?q=web#section')
  assert.equal(libraryUrl('https://example.org/design/ABC123/edit'),'https://example.org/design/ABC123/edit')
  assert.equal(libraryTitle('demo@example.org','https://example.org/notebook'),'example.org')
})

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-lib-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  // A stub, to inspect precisely which values are sent to secure storage.
  const osStore={isAsyncEncryptionAvailable:async()=>true,getSelectedStorageBackend:()=> 'gnome_libsecret',
    encryptStringAsync:async value=>Buffer.from(value),decryptStringAsync:async v=>({result:v.toString()})}
  const fresh=()=>new BrowserLibrary(dir,osStore)
  return {fresh,dir,store:fresh(),osStore}
}
const p={url:'https://example.org/book',title:'Book',personal:true}
test('temporary visits never enter the encrypted payload. Starred pages keep their session type',async t=>{
  const {store:s,fresh}=fixture(t)
  const temp={...p,personal:false,url:'https://example.org/incognito'}
  await Promise.all([s.record(p),s.record(temp),s.star({...p,personal:false}),s.star(p)])
  const disk=Buffer.from(JSON.parse(fs.readFileSync(s.file)).cipher,'base64').toString()
  assert(!disk.includes('incognito'))
  assert.equal((await s.list('history')).length,2)
  const n=fresh()
  assert.equal((await n.list('history')).length,1)
  assert(n.state(p.url,true).starred&&n.state(p.url,false).starred)
  await n.star({...p,personal:false})
  assert(n.state(p.url,true).starred&&!n.state(p.url,false).starred)
  await n.record(p)
  assert.equal(n.history.length,1)
  await n.pause(true)
  await n.record(temp)
  assert.equal(n.temporary.length,0)
  await n.pause(false)
  await n.record(temp)
  await n.clear('personal')
  assert.equal((await n.list('history'))[0].personal,false)
  assert.equal((await fresh().list('history')).length,0)
  assert.equal((await fresh().list('bookmarks')).length,1)
  await n.clear('all')
  await n.remove('bookmarks',n.bookmarks[0].id)
  assert.equal((await fresh().list('bookmarks')).length,0)
  await assert.rejects(n.star({...p,url:'https://example.org/login'}))
  await assert.rejects(n.list('__proto__'))
})
test('expiry, corruption and lack of OS encryption never create a plaintext fallback',async t=>{
  const {fresh,store:s,osStore}=fixture(t)
  await s.record(p)
  const data=JSON.parse(Buffer.from(JSON.parse(fs.readFileSync(s.file)).cipher,'base64'))
  data.history[0].time-=91*86400000
  fs.writeFileSync(s.file,JSON.stringify({cipher:Buffer.from(JSON.stringify(data)).toString('base64')}))
  assert.deepEqual(await fresh().list('history'),[])
  fs.writeFileSync(s.file,'damaged')
  const n=fresh()
  await n.record(p)
  assert(n.state(p.url,true).notice)
  assert.equal(fs.readFileSync(s.file,'utf8'),'damaged')
  fs.unlinkSync(s.file)
  osStore.isAsyncEncryptionAvailable=()=>false
  const fail=fresh()
  await fail.star(p)
  assert(fail.state(p.url,true).notice)
  assert(!fs.existsSync(fail.file))
})

test('failed encrypted clear is not reported as success, and retry preserves bookmarks',async t=>{
  const {store:s,fresh,osStore}=fixture(t)
  await s.record(p)
  await s.star(p)
  const bookmark=(await s.list('bookmarks'))[0].id
  const saved=fs.readFileSync(s.file,'utf8')
  const encrypt=osStore.encryptStringAsync
  osStore.encryptStringAsync=async()=>{throw Error('fixture disk failure')}
  await assert.rejects(s.clear('all'),/无法清空/)
  assert.equal((await s.list('history')).length,1)
  assert.equal(fs.readFileSync(s.file,'utf8'),saved)
  assert.equal((await fresh().list('history')).length,1)
  osStore.encryptStringAsync=encrypt
  await s.clear('all')
  const restart=fresh()
  assert.equal((await restart.list('history')).length,0)
  assert.equal((await restart.list('bookmarks'))[0].id,bookmark)
})
test('clear never overwrites a library that could not be read',async t=>{
  const {store:s,fresh,osStore}=fixture(t)
  await s.record(p); await s.star(p)
  const saved=fs.readFileSync(s.file,'utf8')
  const available=osStore.isAsyncEncryptionAvailable
  osStore.isAsyncEncryptionAvailable=async()=>false
  const unreadable=fresh()
  assert.deepEqual(await unreadable.list('history'),[])
  await assert.rejects(unreadable.clear('personal'),/无法清空/)
  osStore.isAsyncEncryptionAvailable=available
  await assert.rejects(unreadable.clear('all'),/无法清空/)
  assert.equal(fs.readFileSync(s.file,'utf8'),saved)
  assert.equal((await fresh().list('bookmarks')).length,1)
})
test('unavailable protection without a saved file still allows memory-only history to be cleared',async t=>{
  const {store:s,osStore}=fixture(t)
  osStore.isAsyncEncryptionAvailable=async()=>false
  await s.record(p)
  assert.equal((await s.list('history')).length,1)
  assert(!fs.existsSync(s.file))
  await s.clear('all')
  assert.equal((await s.list('history')).length,0)
  assert(!fs.existsSync(s.file))
})

test('legacy public links can open via HTTPS while login and local links keep their original policy',()=>{
  assert.equal(secureLink('http://news.baidu.com/'),'https://news.baidu.com/')
  for(const url of ['http://localhost:9000','http://192.168.1.2/x','http://person:pw@example.org/','http://example.org:8080/x','http://example.org/login','javascript:void(0)'])assert.equal(secureLink(url),url)
})
