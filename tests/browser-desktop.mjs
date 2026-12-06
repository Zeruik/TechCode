// node tests/browser-desktop.mjs [--dev | --install]
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/browser-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false})
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
const server=createServer((_,res)=>res.end('<p>Local web page</p>'))
try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  const w=await app.firstWindow(),win=await app.browserWindow(w),errors=[]
  await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
  w.on('pageerror',err=>errors.push(err.message))
  w.setDefaultTimeout(8000)
  const click=name=>w.getByRole('button',{name,exact:true}).last().click()
  const search=w.getByLabel('首页搜索'),engine=w.getByLabel('搜索引擎',{exact:true})
  const state=()=>w.evaluate(async()=>(await window.desktop.call('web',{kind:'webState'})).value)
  const address='127.0.0.1:'+server.address().port+'/docs'
  const loaded=()=>w.waitForFunction(url=>document.querySelector('.webBar input')?.value===url,'http://'+address)
  await click('TechCode 浏览器')
  await search.waitFor()
  await engine.selectOption('baidu')
  await search.fill('file:///draft.docx')
  await search.press('Enter')
  await w.locator('.webError').waitFor()
  assert.equal((await state()).url,'')
  await search.fill(address)
  await search.press('Enter')
  await loaded()
  await click('收起右侧栏')
  assert.equal((await state()).url,'http://'+address)
  await click('TechCode 浏览器')
  await loaded()
  assert.equal(await engine.inputValue(),'baidu')
  await click('浏览器首页')
  await search.waitFor()
  assert.equal((await state()).url,'')
  await click('后退')
  await loaded()
  await click('前进')
  await search.waitFor()
  await click('关闭网页')
  assert.equal(await state(),null)
  await click('TechCode 浏览器')
  await search.waitFor()
  assert.equal(await engine.inputValue(),'baidu')
  await click('关闭网页')
  assert.deepEqual(errors,[])
  console.log('Browser home, engine persistence, blocked input, loopback, hide and history OK')
}finally{
  server.closeAllConnections();server.close()
  await app.close()
}
