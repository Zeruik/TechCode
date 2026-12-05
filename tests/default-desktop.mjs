// Test first run without preferences, project selection, and the return to Project.
// No messages, model calls or test files are written in the default project.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
const exe=process.env.TECHCODE_EXE||path.resolve('../TechCode.exe')
const base=fs.mkdtempSync(path.resolve('qa/first-run-'))
const target=path.join(path.dirname(exe),'Project')
const other=path.join(base,'自选目录')
fs.mkdirSync(other)
async function visit(initial,goHome=false){
  const e=await _electron.launch({executablePath:exe,args:['--start-hidden'],env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1'}})
  try{
    const w=await e.firstWindow()
    w.setDefaultTimeout(8000)
    await (await e.browserWindow(w)).evaluate(win=>win.webContents.setBackgroundThrottling(false))
    const state=()=>w.evaluate(async()=>(await window.desktop.call('init')).value)
    const s=await state()
    assert.equal(s.dir,path.join(base,'TechCode'))
    assert.equal(s.defaultProject,target)
    assert.equal(s.project,initial)
    assert(fs.statSync(target).isDirectory())
    if(goHome){
      await w.locator('.crumb').click()
      await w.locator('.folderPop button').filter({hasText:'默认'}).click()
      await w.waitForFunction(t=>document.querySelector('.crumb')?.title===t,target)
      assert.equal((await state()).project,target)
    }
  }finally{await e.close()}
}
await visit(target)
const store=new Store(path.join(base,'TechCode'),target)
store.project(other)
await visit(other,true)
await visit(target)
console.log('Fresh profile, chosen project, return to default and restart OK:',target)
