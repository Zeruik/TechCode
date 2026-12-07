import {_electron} from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {Store} from '../src/store.mjs'
import {version} from '../src/team.mjs'
const base=fs.realpathSync(fs.mkdtempSync('test-profile-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false})
const executablePath=process.platform==='darwin'?'/Applications/TechCode.app/Contents/MacOS/TechCode':'/opt/TechCode/techcode'
const app=await _electron.launch({executablePath,args:['--start-hidden'],env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
try{
  assert.ok(await app.evaluate(({app})=>app.isPackaged))
  const w=await app.firstWindow()
  await (await app.browserWindow(w)).evaluate(x=>x.webContents.setBackgroundThrottling(false))
  const call=async(op,a={})=>{
    const result=await w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
    assert.ok(!result.error,result.error)
    return result.value
  }
  await w.locator('.stage').waitFor()
  const s=await call('init')
  assert.equal(s.version,version)
  assert.equal(s.arch,process.arch)
  assert.ok(s.engine)
  assert.equal(s.update.idleSupported,false)
  assert.deepEqual(s.logicView.rows,[])
  assert.deepEqual(await call('logicModels'),[])
  const rejected=await w.evaluate(()=>window.desktop.call('logicApply',{nonce:'unreviewed',confirmed:true}))
  assert.ok(rejected.error)
  assert(!fs.existsSync(path.join(s.dir,'logic-repairs.json')))
  // Check the same restricted OAuth path on native macOS and Linux.
  const page='https://www.canva.com/design/synthetic'
  await app.evaluate(({session})=>session.fromPartition('techcode-web',{cache:false}).protocol.handle('https',
    ()=>new Response('<p>Example</p>',{headers:{'content-type':'text/html'}})))
  await call('browser')
  await call('web',{kind:'open',url:page})
  await app.evaluate(({webContents},page)=>webContents.getAllWebContents().find(w=>w.getURL()===page)
    .executeJavaScript('window.open("https://accounts.google.com/o/oauth2/auth?state=FAKE");true',true),page)
  const h=(await call('web',{kind:'webState'})).handoff
  assert.equal(h?.kind,'google')
  assert.equal(h.external,'https://www.canva.com/login/')
  assert.deepEqual(await call('web',{kind:'libraryList',list:'bookmarks'}),[])
  await call('web',{kind:'close'})
  assert(!fs.existsSync(path.join(s.dir,'web-library.json')))
  await call('language',{id:'en'})
  await call('wallpaper',{value:'shanshui'})
  assert.equal((await call('init')).wallpaper,'shanshui')
  await call('tty',{op:'new',project:s.project,command:'printf package-ok > smoke.txt',id:'native'})
  const f=path.join(s.project,'smoke.txt')
  for(let i=0;i<100&&!fs.existsSync(f);i++)await new Promise(r=>setTimeout(r,100))
  await call('tty',{op:'stop',project:s.project,id:'native'})
  assert.equal(fs.readFileSync(f,'utf8'),'package-ok')
  console.log(s.os,s.arch,version,'packaged UI, profile, language, update platform and integrated shell OK')
}finally{await app.close()}
