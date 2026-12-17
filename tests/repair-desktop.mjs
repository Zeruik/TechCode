import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'

// Isolated settings. CLI discovery, network submissions and inference are blocked.
fs.mkdirSync('qa',{recursive:true})
const dir=fs.mkdtempSync(path.resolve('qa/repair-ui-')),data=path.join(dir,'TechCode'),project=path.join(dir,'project')
fs.mkdirSync(project)
const s=new Store(data,project);s.select('local','fixture:local')
s.change({autoModels:false,autoTitles:false})
const chat=s.begin('Synthetic task',[])
chat.title='TechCode example '.repeat(10)
chat.turns[0].status='done'
s.save(chat)
const setup=process.argv.includes('--bundle')?path.resolve('out/TechCode/TechCode.exe'):process.argv.includes('--install')?(process.env.TECHCODE_EXE||path.resolve('../TechCode.exe')):null
const app=await _electron.launch({executablePath:setup||undefined,args:[...(setup?[]:[path.resolve('build/app')]),'--start-hidden'],
  env:{...process.env,USERPROFILE:dir,LOCALAPPDATA:dir,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
try{
  const w=await app.firstWindow(),errors=[]
  w.on('pageerror',e=>errors.push(e.message))
  await app.evaluate(({BrowserWindow,shell,net})=>{
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false)
    shell.openExternal=net.fetch=net.request=()=>{throw Error('External access disabled in test')}
  })
  w.setDefaultTimeout(12000)
  await w.emulateMedia({reducedMotion:'reduce'})
  const button=name=>w.getByRole('button',{name,exact:true})
  const dialog=w.getByRole('dialog')
  const raw=(op,a)=>w.evaluate(([op,a])=>window.desktop.call(op,a),[op,a])
  const states=async()=> (await raw('init')).value
  const waitIds=ids=>w.waitForFunction(s=>document.documentElement.dataset.repairs===s,ids)
  await button('帮助与版权').click()
  await button('快速修复').click()
  await button('显示调整').click()
  await button('标题最多两行').click()
  await w.locator('.repairSample[data-preview="two-lines"]').waitFor()
  assert.equal(await w.locator('[data-preview="two-lines"] .scrollTitle').evaluate(e=>getComputedStyle(e).webkitLineClamp),'2')
  await waitIds('')
  assert.equal((await states()).repairView.ids.length,0)
  if(process.argv.includes('--picture'))await dialog.screenshot({path:path.join('qa','repair-example.png')})
  await button('应用到本机').click();await waitIds('two-lines')
  await w.getByRole('dialog',{name:'快速修复与反馈'}).getByRole('button',{name:'关闭',exact:true}).click()
  assert.equal(await w.locator('.sidebar .scrollTitle').first().evaluate(e=>getComputedStyle(e).webkitLineClamp),'2')
  await w.reload();await waitIds('two-lines')
  await button('帮助与版权').click();await button('快速修复').click()
  await button('显示调整').click()
  await button('撤销').click();await waitIds('')
  const pick=w.locator('.repairField select').first()
  await pick.selectOption('code')
  await button('代码块换行').click()
  await w.locator('[data-preview="wrap-code"]').waitFor()
  assert.equal(await w.locator('[data-preview="wrap-code"] pre').evaluate(e=>getComputedStyle(e).whiteSpace),'pre-wrap')
  assert.equal((await states()).repairView.ids.length,0)
  await w.locator('.repairTabs').getByRole('button',{name:'反馈问题'}).click()
  await button('预览公开反馈').click()
  const card=w.locator('.issueCard');await card.waitFor()
  assert(!(await card.textContent()).includes(dir))
  assert(!(await card.textContent()).includes('Synthetic task'))
  assert(await button('打开 GitHub 草稿').isEnabled())
  assert(!(await raw('repairCaps')).value.cli)
  assert((await raw('issueSubmit',{nonce:'altered',confirmed:true})).error)
  await w.getByRole('dialog',{name:'快速修复与反馈'}).getByRole('button',{name:'关闭',exact:true}).click()
  await w.locator('.btnSettings').click()
  await button('关联账号').click()
  const google=w.locator('[data-service=google]'),github=w.locator('[data-service=github]')
  await google.waitFor()
  assert(await github.isVisible())
  assert.equal(await google.locator('[name=secret]').getAttribute('type'),'password')
  assert.equal((await raw('accountStatus')).value.cli,false)
  assert((await raw('accountStart',{id:'github',method:'cli'})).error)
  assert((await raw('accountPage',{id:'google',settings:true})).error)
  if(process.argv.includes('--picture'))await dialog.screenshot({path:path.join('qa','accounts-example.png')})
  console.log('Linked account settings rendered, client secret masked, account/network operations disabled in test mode')
  assert.deepEqual(errors,[])
  console.log('Repair preview, apply, reload, rollback, scoped CSS and redacted feedback verified without network or user data')
}finally{
  await app.close()
  fs.rmSync(dir,{force:true,recursive:true,maxRetries:5,retryDelay:300})
}
