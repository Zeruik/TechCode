// Windows desktop regression. Uses the built copy, a disposable profile and no model connection.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
const baseline=process.argv.includes('--baseline'), tag=baseline?'before':'after'
const out=path.resolve('qa/review'),first='运行',errors=[],rows=[],native=[]
fs.mkdirSync(out,{recursive:true})
const base=fs.mkdtempSync(path.join(out,'menu-profile-')),project=path.join(base,'demo'),data=path.join(base,'TechCode')
fs.mkdirSync(project);fs.writeFileSync(path.join(project,'demo.js'),'// menu layer regression\n'.repeat(150))
const store=new Store(data,project)
store.project(project);store.change({autoModels:false,autoTitles:false,theme:'light',language:'zh-CN',wallpaper:'plum',checkUpdates:false})
fs.writeFileSync(path.join(data,'pet.json'),JSON.stringify({enabled:false}))
const e=await _electron.launch({args:[path.resolve('build/app'),'--start-hidden'],env:{...process.env,USERPROFILE:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
try{
 const w=await e.firstWindow(),win=await e.browserWindow(w);w.setDefaultTimeout(9000);w.on('pageerror',err=>errors.push(err.message))
 await win.evaluate(win=>{win.webContents.setBackgroundThrottling(false);win.setContentSize(1340,820)})
 const btn=name=>w.getByRole('button',{name,exact:true}).first()
 await btn('代码模式').click()
 const runMenu=()=>w.locator('.ideMenu')
 async function dismiss(){await w.keyboard.press('Escape');await runMenu().waitFor({state:'hidden'})}
 async function checkMenu(name,scenario){
   const trigger=btn(name+'菜单')
   await trigger.click();await runMenu().waitFor({state:'visible'})
   const tr=await trigger.boundingBox(),mr=await runMenu().boundingBox(),vp=await w.evaluate(()=>[innerWidth,innerHeight])
   assert(Math.abs(mr.x-tr.x)<2&&Math.abs(mr.y-tr.y-tr.height)<3,'menu anchor '+name+' '+JSON.stringify({tr,mr}))
   assert(mr.y+mr.height<=vp[1]+1&&mr.x+mr.width<=vp[0]+1,'menu inside viewport')
   const hits=await runMenu().locator('button').evaluateAll(bs=>bs.map(b=>{
     b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect()
     const points=[.1,.5,.90].map(x=>document.elementFromPoint(r.left+x*r.width,r.top+r.height/2))
     return {command:b.textContent.trim(),ok:points.every(el=>el&&b.contains(el)),hits:points.map(el=>el?.closest('button,header,aside,section,main')?.className||el?.className||el?.tagName)}
   }))
   rows.push({scenario,name,hits})
   if(scenario==='工作台'&&name===first)await capture(e,w,'review/menu-'+tag)
   if(scenario==='窄窗合并菜单')await capture(e,w,'review/menu-compact-'+tag)
   await dismiss()
 }
 const names=['运行','文件','编辑','选择','查看','转到','终端','帮助']
 for(const name of names)await checkMenu(name,'工作台')
 await w.locator('.codeTree button').filter({hasText:'demo.js'}).click();await w.locator('.view-lines').waitFor()
 if(!baseline){
   await btn('终端菜单').click();await runMenu().getByRole('button',{name:/新建终端/}).click()
   await w.locator('.xterm-helper-textarea').waitFor({state:'attached'})
 }
 for(const name of names)await checkMenu(name,'文件与侧栏')
 if(!baseline){
   await btn('运行菜单').click();await runMenu().getByRole('button',{name:/编译或检查/}).click()
   await w.locator('.runDialog').waitFor();await w.keyboard.press('Escape');await w.locator('.runDialog').waitFor({state:'hidden'})
   await btn('文件菜单').click();await btn('查看菜单').hover()
   await runMenu().getByRole('button',{name:/命令面板/}).waitFor()
   await w.locator('.pathBar').click();await runMenu().waitFor({state:'hidden'})
   // Serve a neutral fixture in the isolated browsing session. No website is contacted.
   const addr='https://example.org/menu-layer-fixture'
   await e.evaluate(({session})=>session.fromPartition('techcode-web',{cache:false}).protocol.handle('https',
    ()=>new Response('<title>Offline fixture</title><p>Right panel</p>',{headers:{'content-type':'text/html'}})))
   await btn('TechCode 浏览器').click()
   const address=w.getByRole('textbox',{name:'网址',exact:true});await address.fill(addr);await address.press('Enter')
   const nativeState=async(visible)=>{
    for(let i=0;i<85;i++){
     const found=await win.evaluate((bw,url)=>bw.contentView.children.find(v=>v.webContents?.getURL()===url)?.getVisible(),addr)
     if(found===visible){native.push(visible);return}
     await w.waitForTimeout(100)
    }
    throw Error('browser surface did not become '+visible)
   }
   await nativeState(true);await btn('查看菜单').click();await nativeState(false)
   await runMenu().getByRole('button',{name:/命令面板/}).click();await w.locator('.palette').waitFor()
   await w.keyboard.press('Escape');await nativeState(true)
   await btn('TechCode 浏览器').click()
 }
 await win.evaluate(win=>win.setContentSize(850,560));await w.waitForFunction(()=>innerWidth<900)
 await checkMenu('菜单','窄窗合并菜单')
 if(!baseline){
   await btn('菜单菜单').click();await runMenu().getByRole('button',{name:/帮助与版权/}).click()
   await w.getByRole('dialog').waitFor();assert(!await runMenu().count())
   await w.getByRole('dialog').getByRole('button',{name:'关闭',exact:true}).first().click()
   await btn('结束此终端').click();await w.locator('.xterm-helper-textarea').waitFor({state:'detached'})
 }
 const failures=rows.flatMap(r=>r.hits.filter(x=>!x.ok).map(x=>[r.scenario,r.name,x.command,x.hits]))
 fs.writeFileSync(path.join(out,'menu-'+tag+'.json'),JSON.stringify({platform:process.platform,electron:await e.evaluate(()=>process.versions.electron),rows,failures,errors,native},null,2))
 console.log(tag,{menus:rows.length,commands:rows.flatMap(r=>r.hits).length,blocked:failures.length,examples:failures.slice(0,3),errors})
 assert.deepEqual(errors,[]);if(!baseline)assert.equal(failures.length,0)
}finally{await e.evaluate(({app})=>{setImmediate(()=>app.exit(0))}).catch(()=>{});await e.close().catch(()=>{})}
