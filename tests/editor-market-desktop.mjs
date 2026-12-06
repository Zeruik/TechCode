// Public Open VSX round trip. Synthetic project in an isolated profile.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/market-')),project=path.join(base,'Project')
fs.mkdirSync(project)
fs.writeFileSync(path.join(project,'hello.js'),'const n = 42')
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,theme:'system'})
const dev=process.argv.includes('--dev')
const executablePath=dev?createRequire(import.meta.url)('electron'):path.resolve(process.env.TECHCODE_EXE||'out/TechCode/TechCode.exe')
let app
try{
  app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
    env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
  const w=await app.firstWindow(),win=await app.browserWindow(w),errors=[]
  await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
  w.setDefaultTimeout(12000)
  w.on('pageerror',err=>errors.push(err.message))
  const button=name=>w.getByRole('button',{name,exact:true}).last()
  const click=name=>button(name).click()
  const rpc=async(op,args)=>(await w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])).value
  const skin=v=>w.locator('.coding[data-skin='+v+']').waitFor()
  await w.emulateMedia({colorScheme:'dark'})
  await click('代码模式')
  await skin('dark')
  await w.locator('.codeTree button').filter({hasText:'hello.js'}).click()
  await w.locator('.monaco-editor .view-lines').waitFor()
  await w.emulateMedia({colorScheme:'light'})
  await skin('light')
  await click('查看菜单');await click('切换深浅主题');await skin('dark')
  await click('对话模式')
  assert.equal((await rpc('init')).theme,'dark')
  await click('代码模式');await skin('dark')
  await click('查看菜单');await w.locator('.ideMenu button').filter({hasText:'TechCode 扩展'}).click()
  await click('Open VSX')
  await w.getByPlaceholder('搜索配色主题').fill('dracula')
  const market=w.locator('.marketDialog')
  await market.getByRole('button',{name:'搜索'}).click()
  async function wait(target){
    await market.locator('[role=status]').or(target).first().waitFor({timeout:96000})
    if(await market.locator('.danger').count())throw Error(await market.locator('.danger').innerText())
  }
  const card=w.locator('.packCard').filter({hasText:'dracula-theme.theme-dracula'})
  await wait(card)
  await card.getByRole('button',{name:'预览安装'}).click()
  await wait(button('确认安装'))
  assert.equal((await rpc('codeInfo')).packs.items.length,0)
  await click('确认安装')
  await click('Dracula Theme')
  await w.waitForFunction(()=>getComputedStyle(document.querySelector('.monaco-editor-background')).backgroundColor==='rgb(40, 42, 54)')
  const pack=(await rpc('codeInfo')).packs
  assert.equal(pack.active.id,'dracula-theme.theme-dracula')
  await click('检查更新')
  await w.getByText('已是最新版本').waitFor({timeout:35000})
  await click('卸载');await click('确认卸载')
  await w.getByText('浏览主题').waitFor()
  assert.equal((await rpc('codeInfo')).packs.items.length,0)
  assert.deepEqual(errors,[])
  console.log('Theme sync, live search, install, apply, update check and uninstall passed',pack.items[0].version)
}finally{
  await app?.close()
  fs.rmSync(base,{recursive:true,force:true,maxRetries:4})
}
