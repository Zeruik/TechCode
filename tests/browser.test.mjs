import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {engines,engineFor,addressUrl,browserUrl} from '../src/browser.search.mjs'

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
  const hooks=registerHooks({resolve(id,ctx,next){
    if(id==='electron')return {url:'data:text/javascript,export let WebContentsView,session',shortCircuit:true}
    return next(id,ctx)
  }})
  let web
  try{web=new (await import('../src/browser.mjs')).WebPanel()}finally{hooks.deregister()}
  let old='https://example.org/previous'
  web.wc={getURL:()=>old,isLoadingMainFrame:()=>false}
  const c={signal:AbortSignal.timeout(5000)}
  web.refs={controls:[]}
  await assert.rejects(web.control(c,{op:'read'},()=>web.resetHome()),/状态已改变/)
  assert.equal(web.refs,null)
  assert.equal(web.address(),'')
  await assert.rejects(web.control(c,{op:'read'},()=>assert.fail('Prior URL exposed')),/请先打开/)
  old='about:blank'
  web.goingHome=false
  assert.equal(web.address(),'')
  await assert.rejects(web.control(c,{op:'back'},()=>assert.fail('Prior URL exposed')),/请先打开/)
})
