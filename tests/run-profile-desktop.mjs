import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'
fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/runtime-')),project=path.join(base,'Workspace A'),other=path.join(base,'Workspace B')
fs.mkdirSync(path.join(project,'.vscode'),{recursive:true});fs.mkdirSync(other)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,theme:'dark'})
const target=path.join(project,'nested','app.mjs'),external=path.join(other,'src','outside.mjs')
fs.mkdirSync(path.dirname(target))
fs.mkdirSync(path.dirname(external))
fs.mkdirSync(path.join(other,'.vscode'))
fs.writeFileSync(target,"import fs from 'node:fs';fs.writeFileSync('ran.txt',process.cwd())")
fs.writeFileSync(external,'console.log("test")')
fs.writeFileSync(path.join(project,'.vscode','launch.json'),JSON.stringify({configurations:[
  {name:'Launch nested demo',type:'node',request:'launch',program:'${workspaceFolder}/nested/app.mjs'}]}))
const dev=process.argv.includes('--dev'),tray=process.argv.includes('--tray')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),...(tray?[]:['--start-hidden'])],
  env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
const processHandle=app.process()
const w=await app.firstWindow(),errors=[]
w.on('pageerror',e=>errors.push(e.message))
w.setDefaultTimeout(12000);await w.emulateMedia({reducedMotion:'reduce'})
await (await app.browserWindow(w)).evaluate(win=>win.webContents.setBackgroundThrottling(false))
const rpc=async(op,a)=>{
  const r=await w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
  if(r.error)throw Error(r.error)
  return r.value
}
const click=s=>w.getByRole('button',{name:s,exact:true}).click()
try{
  await w.locator('.engine .on').waitFor()
  await click('代码模式')
  await w.keyboard.press('F5')
  let modal=w.getByRole('dialog')
  await modal.getByText('Launch nested demo · .vscode/launch.json').waitFor({state:'attached'})
  assert.match(await w.getByLabel('执行命令').inputValue(),/nested[/\\]app\.mjs/)
  assert(!fs.existsSync(path.join(project,'ran.txt')))
  await capture(app,w,'run-options')
  await click('请 Agent 检查环境')
  assert.match(await w.getByLabel('输入任务').inputValue(),/^\/plan /)
  assert.equal((await rpc('init')).chat,null)
  await w.keyboard.press('F5');await click('在终端执行')
  for(let i=0;i<100&&!fs.existsSync(path.join(project,'ran.txt'));i++)await w.waitForTimeout(100)
  assert.equal(fs.readFileSync(path.join(project,'ran.txt'),'utf8'),project)
  await click('对话模式');await click('打开终端')
  await w.locator('.terminalPane .xterm').waitFor()
  assert.equal(await w.getByLabel('切换终端').locator('option').count(),1)
  await capture(app,w,'chat-terminal')
  await click('收起');await click('打开终端')
  assert.equal(await w.getByLabel('切换终端').locator('option').count(),1)
  await click('结束此终端')
  await click('代码模式')
  await app.evaluate(({dialog},f)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f]})
    dialog.showMessageBox=async()=>({response:1})
  },external)
  await w.locator('.folderGroup [aria-label="打开文件"]').click()
  await w.locator('.editTabs .sel').filter({hasText:'outside.mjs'}).waitFor()
  const state=await rpc('init')
  assert.equal(state.project,other)
  assert.equal(state.chat,null)
  await w.keyboard.press('F5')
  assert.match(await w.getByLabel('执行命令').inputValue(),/outside\.mjs/)
  await click('取消')
  assert.deepEqual(errors,[])
  const pidPath=path.join(other,'child-pid.txt')
  fs.writeFileSync(path.join(other,'worker.mjs'),"import fs from 'node:fs';fs.writeFileSync('child-pid.txt',String(process.pid));setTimeout(()=>{},26000)")
  await rpc('tty',{project:other,id:'lifecycle-check',op:'new',command:'node worker.mjs'})
  for(let i=0;i<80&&!fs.existsSync(pidPath);i++)await w.waitForTimeout(100)
  const pid=Number(fs.readFileSync(pidPath,'utf8')),alive=()=>{try{process.kill(pid,0);return true}catch{return false}}
  const bw=await app.browserWindow(w)
  await bw.evaluate(win=>win.hide());await w.waitForTimeout(350);assert(alive())
  await rpc('quit')
  const exit=w.getByRole('dialog',{name:'退出 TechCode'})
  await exit.waitFor()
  assert(await exit.getByRole('button',{name:'取消'}).evaluate(el=>document.activeElement===el))
  assert.equal(await exit.locator('li').count(),1)
  await click('取消');assert(alive())
  if(tray){
    await rpc('quit')
    await click('保留在托盘')
    await w.waitForTimeout(350)
    assert(alive())
    assert(!await bw.evaluate(win=>win.isVisible()))
  }
  await rpc('quit')
  await exit.waitFor()
  await rpc('editDirty',{count:1,files:[[other,'outside.mjs']]})
  await click('停止并退出')
  await exit.getByText('outside.mjs',{exact:false}).waitFor()
  assert(alive(),'a new pending item must require a fresh confirmation')
  await capture(app,w,'confirm-quit')
  const done=app.waitForEvent('close',{timeout:8000})
  await click('停止并退出').catch(()=>{})
  await done
  for(let i=0;i<24&&alive();i++)await new Promise(r=>setTimeout(r,100))
  assert(!alive(),'child launched in the terminal should exit when the app explicitly quits')
  console.log('Explicit VS Code launch, diagnostic draft, real PTY, shared chat/IDE sessions, external source binding, tray persistence and child cleanup passed')
}catch(e){
  console.error(errors,await w.locator('body').innerText({timeout:1000}).catch(()=>''))
  throw e
}finally{
  if(processHandle.exitCode===null){
    await rpc('tty',{op:'stop',project:other,id:'lifecycle-check'}).catch(()=>{})
    await rpc('editDirty',{count:0,files:[]}).catch(()=>{})
    await app.close().catch(()=>{})
  }
}
