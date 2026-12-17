import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/local-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,theme:'dark'})
const model='localtest/model'
const servers=[],observed=[]
let failures=0
async function fixture(tag){
  const server=http.createServer(async(req,res)=>{
    let body=''
    for await(const b of req)body+=b
    observed.push({tag,auth:!!req.headers.authorization,alpha:body.includes('Alpha'),bravo:body.includes('Bravo'),
      resumed:body.includes('Resume original workspace')})
    if(!req.url.endsWith('/models')&&failures>0){failures--;res.writeHead(503);res.end();return}
    res.setHeader('content-type','application/json')
    res.end(JSON.stringify(req.url.endsWith('/models')?{data:[{id:model}]}:
      {choices:[{message:{content:'Reply '+tag},finish_reason:'stop'}]}))
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  servers.push(server)
  return 'http://127.0.0.1:'+server.address().port+'/api/v1'
}
const dev=process.argv.includes('--dev')
const executablePath=dev?createRequire(import.meta.url)('electron'):path.resolve(process.env.TECHCODE_EXE||'out/TechCode/TechCode.exe')
let app
try{
  const a=await fixture('Alpha'),b=await fixture('Bravo')
  app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
    env:{...process.env,USERPROFILE:base,HOME:base,APPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
  const w=await app.firstWindow(),win=await app.browserWindow(w),errors=[]
  await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
  w.setDefaultTimeout(8000)
  w.on('pageerror',err=>errors.push(err.message))
  const click=name=>w.getByRole('button',{name,exact:true}).last().click()
  const rpc=async(op,args)=>(await w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])).value
  async function use(url,tag){
    await click('模型连接')
    await w.getByRole('tab',{name:/本地模型/}).click()
    await w.getByLabel('接口类型').selectOption('compatible')
    await w.getByLabel('接口地址').fill(url)
    await click('刷新列表')
    await w.getByLabel('模型名称').selectOption(model)
    await w.getByLabel('上下文上限').fill('16384')
    await click('使用此模型')
    await w.locator('#localUrl').waitFor({state:'hidden'})
    assert.equal((await rpc('init')).localService.url,url)
    await w.locator('.composer textarea').fill('Hello '+tag)
    await click('发送')
    await w.getByText('Reply '+tag,{exact:true}).waitFor()
    return (await rpc('init')).chat
  }
  const old=await use(a,'Alpha')
  const newer=await use(b,'Bravo')
  assert.notEqual(newer,old)
  const composer=w.locator('.composer textarea')
  failures=2
  await composer.fill('Try this request');await click('发送')
  const turn=w.locator('article').last()
  const retry=turn.getByRole('button',{name:'重试',exact:true})
  await retry.waitFor()
  await composer.fill('Keep my other draft')
  await retry.click()
  await w.waitForFunction(()=>document.querySelector('article:last-of-type details.runLog')&&document.querySelector('article:last-of-type .notice.bad'))
  await turn.getByRole('button',{name:'编辑',exact:true}).click()
  const edit=turn.getByRole('textbox',{name:'编辑原消息'})
  assert.equal(await edit.inputValue(),'Try this request')
  await edit.fill('Edited original request')
  await turn.getByRole('button',{name:'保存并重试'}).click()
  await w.waitForFunction(()=>document.querySelector('article:last-of-type .markdown')?.textContent.includes('Reply Bravo'))
  const retried=(await rpc('init')).current.turns
  assert.equal(retried.length,2);assert.equal(retried.at(-1).attempts.length,2)
  assert.equal(retried.at(-1).prompt,'Edited original request')
  assert.equal(await composer.inputValue(),'Keep my other draft')
  await w.locator('.mainLink[title="Hello Alpha"]').first().click()
  await w.getByText('Reply Alpha',{exact:true}).waitFor()
  const state=await rpc('init')
  assert.equal(state.chat,old)
  assert.equal(state.localService.url,a)
  assert.equal(state.current.turns.length,1)
  assert(!observed.some(r=>r.auth||r.tag==='Bravo'&&r.alpha),'unexpected credentials or crossed endpoints')
  // A fix must not simply discard all project summaries. On the original
  // endpoint a *new* conversation should still receive its project context.
  await w.locator('.projectLink.active').getByRole('button',{name:'在项目中新建对话'}).click()
  await w.getByText('Reply Alpha',{exact:true}).waitFor({state:'hidden'})
  assert.equal((await rpc('init')).chat,null)
  await composer.fill('Resume original workspace')
  await click('发送')
  await w.getByText('Reply Alpha',{exact:true}).waitFor()
  assert.notEqual((await rpc('init')).chat,old)
  assert(observed.some(r=>r.tag==='Alpha'&&r.resumed&&r.alpha))
  assert(!observed.some(r=>r.auth||(r.tag==='Alpha'?r.bravo:r.alpha)))
  assert.deepEqual(errors,[])
  console.log('Isolated UI, local chat and endpoint restore passed')
}finally{
  await app?.close()
  for(const s of servers){s.close();s.closeAllConnections()}
  fs.rmSync(base,{recursive:true,force:true,maxRetries:4})
}
