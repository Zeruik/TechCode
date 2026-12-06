import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const baseline=process.argv.includes('--before'),dev=process.argv.includes('--dev'),name=baseline?'before':'after'
fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync(fs.mkdtempSync('qa/surfaces-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,wallpaper:'plum',glass:true,liquidGlass:true,theme:'light'})
const app=await _electron.launch({executablePath:path.resolve(dev?'node_modules/electron/dist/electron.exe':'out/TechCode/TechCode.exe'),args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
const w=await app.firstWindow()
const notes=[]
try{
 await (await app.browserWindow(w)).evaluate(win=>{win.setSize(1080,760);win.webContents.setBackgroundThrottling(false)})
 w.setDefaultTimeout(7500)
 await w.locator('.engine .on').waitFor()
 for(const theme of ['light','dark']){
  await w.evaluate(t=>window.desktop.call('theme',{theme:t}),theme)
  await w.reload();await w.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
  for(const [id,label] of [['01-model','模型连接'],['02-skills','插件与技能'],['03-about','帮助与版权'],['04-settings','设置']]){
   const b=w.getByRole('button',{name:label,exact:true}).first()
   await b.click()
   const d=w.getByRole('dialog').last()
   await d.waitFor()
   if(id==='01-model')await d.getByRole('tab',{name:/GLM/}).click()
   const css=await d.evaluate(el=>{const style=e=>getComputedStyle(e),h=el.querySelector(':scope>header'),f=el.querySelector('.actionrow');return {surface:style(el).backgroundColor,head:style(h).backgroundColor,shadow:style(h).boxShadow,foot:f&&style(f).backgroundColor,backdrop:style(el).backdropFilter,inside:el.getBoundingClientRect().bottom<=innerHeight}})
   assert(css.inside)
   if(!baseline){assert.equal(css.shadow,'none');assert(!/^rgb\(/.test(css.head),css.head);assert(!css.foot||!/^rgb\(/.test(css.foot),css.foot)}
   notes.push({theme,id,...css})
   await capture(app,w,'surface-'+name+'-'+theme+'-'+id)
   await d.getByRole('button',{name:'关闭',exact:true}).first().click()
  }
 }
 fs.writeFileSync('qa/surfaces-'+name+'.json',JSON.stringify(notes,null,2))
 console.log(notes.length+' light/dark surfaces checked, '+name)
}finally{await app.close()}
