// Briefly shows the installed app with a disposable local-only profile.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const base=fs.mkdtempSync(path.resolve('qa/tray-'))
const root=path.join(base,'示例项目')
fs.mkdirSync(root)
new Store(path.join(base,'TechCode'),root).change({autoModels:false})
const exe=process.env.TECHCODE_EXE||path.resolve('../TechCode.exe')
const e=await _electron.launch({executablePath:exe,env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1'}})
const p=await e.firstWindow()
try{
  await p.locator('.heroMark').waitFor()
  const cat=e.windows().find(w=>w!==p)||await e.waitForEvent('window',{timeout:5000})
  await cat.locator('.cat').waitFor()
  const win=await e.browserWindow(p),pw=await e.browserWindow(cat)
  await win.evaluate(w=>w.close())
  await cat.waitForTimeout(290)
  assert(await win.evaluate(w=>!w.isDestroyed()&&!w.isVisible()))
  assert(await pw.evaluate(w=>w.isVisible()&&w.isAlwaysOnTop()))
  const popup=e.waitForEvent('window',{timeout:8000})
  await cat.getByRole('button',{name:'与小红对话'}).click()
  const q=await popup
  await q.locator('textarea').waitFor()
  await q.getByRole('button',{name:'回到主窗口'}).click()
  await p.waitForTimeout(100)
  assert(await win.evaluate(w=>w.isVisible()))
  assert(!(await (await e.browserWindow(q)).evaluate(w=>w.isVisible())))
  assert(!(await p.evaluate(()=>window.desktop.call('pet',{enabled:false}))).error)
  await win.evaluate(w=>w.close())
  await p.waitForTimeout(250)
  assert(await win.evaluate(w=>!w.isDestroyed()&&!w.isVisible()))
  await e.evaluate(({app})=>app.emit('second-instance',{},[]))
  assert(await win.evaluate(w=>w.isVisible()))
  console.log('Close to tray, visible desktop pet, click to chat and restore main window OK')
}finally{
  await e.close()
}
