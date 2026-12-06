// Test first run, standalone workspace, project selection and return to Project.
// Use only throwaway roots, even when running the installed executable.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
const dev=process.argv.includes('--dev')
const exe=process.env.TECHCODE_EXE||path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/first-run-'))
const target=path.join(base,'Project')
const other=path.join(base,'自选目录')
fs.mkdirSync(other)
async function visit(initial,goHome=false){
  const e=await _electron.launch({executablePath:exe,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
    env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
  try{
    const w=await e.firstWindow()
    w.setDefaultTimeout(8000)
    await (await e.browserWindow(w)).evaluate(win=>win.webContents.setBackgroundThrottling(false))
    const state=()=>w.evaluate(async()=>(await window.desktop.call('init')).value)
    const s=await state()
    assert.equal(s.dir,path.join(base,'TechCode'))
    assert.equal(s.defaultProject,target)
    if(initial){
      assert.equal(s.project,initial)
      assert(!s.standalone)
    }else{
      assert(s.standalone)
      assert.equal(path.dirname(s.project),target)
      assert.match(path.basename(s.project),/^\d{8}-chat-[0-9a-f]{8}$/)
      assert(!s.projects.includes(s.project))
      assert(fs.statSync(s.project).isDirectory())
      assert.equal((await w.locator('.crumb').textContent()).trim(),'独立对话')
    }
    assert(fs.statSync(target).isDirectory())
    if(goHome){
      await w.locator('.crumb').click()
      await w.locator('.folderPop button').filter({hasText:'默认'}).click()
      await w.waitForFunction(t=>document.querySelector('.crumb')?.title===t,target)
      assert.equal((await state()).project,target)
    }
  }finally{await e.close()}
}
await visit(null)
const store=new Store(path.join(base,'TechCode'),target)
store.project(other)
await visit(other,true)
await visit(target)
console.log('Fresh standalone workspace, chosen project, return to default and restart OK')
