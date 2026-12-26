// Windows. Run against the packaged app by default. --dev uses the local build.
// Set TC_GUI_PACKAGE to a verified staging folder to test that exact candidate.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync(path.resolve('qa/ide-run-')))
const project=path.join(base,'中文 测试项目'),out=name=>path.join(project,name)
fs.mkdirSync(project)
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version
const profile=new Store(path.join(base,'TechCode'),project)
profile.change({autoModels:false,autoTitles:false,seenHighlights:version,language:'zh-CN'})
profile.ledger?.close()
fs.writeFileSync(path.join(base,'TechCode','update-state.json'),'{"auto":false,"autoDownload":false}')
fs.writeFileSync(out('缺环境.py'),"raise RuntimeError('must not run')")
fs.writeFileSync(out('package.json'),JSON.stringify({dependencies:{'sample-offline-only':'1.0.0'}}))
fs.writeFileSync(out('正常 测试.js'),"require('fs').appendFileSync('result','x')")
fs.writeFileSync(out('异常.mjs'),"console.error('SELF_TEST');process.exitCode=3")
fs.writeFileSync(out('暂停.cjs'),"const f=require('fs');let i=0;setInterval(()=>f.writeFileSync('running',String(++i)),180)")
const env={...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',APPDATA:base,LOCALAPPDATA:base,USERPROFILE:base,HOME:base}
delete env.NODE_OPTIONS
delete env.Path
env.PATH=path.dirname(process.execPath)+path.delimiter+path.join(process.env.SystemRoot,'System32')
delete env.VSCODE_PORTABLE
const dev=process.argv.includes('--dev')
const executablePath=dev?path.resolve('node_modules/electron/dist/electron.exe'):
  path.resolve(process.env.TC_GUI_PACKAGE||'out/TechCode','TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],env})
try{
  const page=await app.firstWindow(),win=await app.browserWindow(page)
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),path.join(base,'TechCode'))
  assert.equal(await app.evaluate(({app})=>app.getVersion()),version)
  await win.evaluate(w=>{w.webContents.setBackgroundThrottling(false);w.setSize(1320,820)})
  const button=name=>page.getByRole('button',{name,exact:true}).last()
  const state=page.locator('.programStatus')
  const open=async(name,available=true)=>{
    await page.locator('.primarySide .filesArea').getByText(name,{exact:true}).first().click()
    await page.locator('.monaco-editor').first().waitFor()
    await button('让 AI 运行').click()
    if(available)await page.locator('.exactLaunch').filter({hasText:name}).waitFor()
  }
  const confirm=()=>button('确认运行').click()
  const expect=text=>state.locator('b').filter({hasText:text}).waitFor({timeout:15000})
  await button('代码模式').click()
  await open('缺环境.py',false)
  await page.getByText('未检测到 · python',{exact:true}).waitFor({timeout:10000})
  assert(await button('确认运行').isDisabled())
  await button('取消').click()
  await open('正常 测试.js')
  await page.getByText('本地未核实的依赖 · sample-offline-only',{exact:true}).waitFor({timeout:10000})
  await button('取消').click()
  assert(!fs.existsSync(out('node_modules')))
  assert(!fs.existsSync(out('result')))
  await button('让 AI 运行').click()
  await page.locator('.exactLaunch').filter({hasText:'正常 测试.js'}).waitFor()
  assert(!fs.existsSync(out('result')))
  await confirm()
  await expect('进程已退出 · 0')
  assert.equal(fs.readFileSync(out('result'),'utf8'),'x')
  await state.getByRole('button',{name:'执行命令'}).click()
  assert((await page.locator('.programReceipt').innerText()).includes(project))
  await open('异常.mjs')
  await confirm()
  await expect('进程已退出 · 3')
  await state.getByRole('button',{name:'重试'}).click()
  await page.locator('.exactLaunch').waitFor()
  fs.writeFileSync(out('异常.mjs'),"process.exitCode=0")
  await confirm()
  await expect('未能启动')
  await open('暂停.cjs')
  await confirm()
  for(let i=0;i<100&&!fs.existsSync(out('running'));i++)await page.waitForTimeout(100)
  assert(fs.existsSync(out('running')))
  await state.getByRole('button',{name:'停止',exact:true}).click()
  await expect('已停止')
  const count=fs.readFileSync(out('running'),'utf8')
  await page.waitForTimeout(950)
  assert.equal(fs.readFileSync(out('running'),'utf8'),count)
  assert.equal(fs.readFileSync(out('result'),'utf8'),'x')
  assert(!fs.existsSync(out('node_modules')))
  console.log('Assisted run: missing interpreter, declined dependency, confirmed file, exit 0/3, stale retry denied, stop and no late output OK')
}finally{
  await app.close()
  assert.equal(path.dirname(fs.realpathSync(base)),fs.realpathSync('qa'))
  if(!process.argv.includes('--keep-qa'))fs.rmSync(base,{recursive:true,force:true,maxRetries:4})
}
