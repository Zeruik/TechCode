// Disposable settings and offline demo chat. Do not touch the system clipboard.
import {_electron} from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/prefs-')),dir=path.join(base,'TechCode'),project=path.join(base,'Project')
fs.mkdirSync(project)
const store=new Store(dir,project)
store.change({autoModels:false,autoTitles:false,theme:'light'})
fs.writeFileSync(path.join(dir,'update-state.json'),'{"auto":false}')
store.select('openai','gpt-6.2-astra')
const title='城市公园导览方案 · 拟定路线、核对清单、完善交互并验证移动端布局'
const chat=store.begin(title,[])
chat.turns[0].status='done';store.save(chat)
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
try{
  const w=await app.firstWindow(),win=await app.browserWindow(w),errors=[]
  const b=name=>w.getByRole('button',{name,exact:true})
  const rpc=(op,args)=>w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])
  const close=async()=>{await w.keyboard.press('Escape');await w.locator('.dialog').waitFor({state:'hidden'})}
  const stored=()=>JSON.parse(fs.readFileSync(store.file,'utf8'))
  w.setDefaultTimeout(9000)
  w.on('pageerror',e=>errors.push(e.message))
  await win.evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(980,680)})
  await app.evaluate(({clipboard,shell})=>{clipboard.writeText=s=>{globalThis.copied=s};shell.openExternal=async url=>{globalThis.qaMail=url}})
  await w.emulateMedia({reducedMotion:'no-preference'})
  await b(title).hover()
  await w.waitForFunction(()=>{
    const el=document.querySelector('.mainLink .scrollTitle>span')
    return parseInt(el.style.getPropertyValue('--end'))<0&&getComputedStyle(el).animationName==='marquee'
  })
  await b(title).evaluate(el=>{
    const animation=el.querySelector('.scrollTitle>span').getAnimations()[0]
    animation.currentTime=animation.effect.getComputedTiming().duration
  })
  await capture(app,w,'title-end')
  await w.emulateMedia({reducedMotion:'reduce'})
  await b('设置').click()
  await b('个人资料').click()
  const profile={name:'访客',bio:'请先确认目标，再分步执行。'}
  await w.locator('.profileCard input').fill(' '+profile.name)
  await w.locator('.profileCard textarea').fill(profile.bio)
  await b('保存').click()
  await w.locator('.profileCard button:disabled').waitFor()
  assert.deepEqual(stored().persona,profile)
  assert((await rpc('persona',{name:'',bio:'sk-'+'x'.repeat(24)})).error)
  await capture(app,w,'profile')
  await b('常规').click()
  await b('毛玻璃').click()
  await w.locator('.shell.glass').waitFor()
  assert(stored().glass)
  assert(await w.locator('.composer').evaluate(el=>
    matchMedia('(prefers-reduced-transparency:reduce)').matches||getComputedStyle(el).backdropFilter.includes('blur')))
  await b('深色').click()
  await capture(app,w,'glass')
  const openPet=app.waitForEvent('window')
  await rpc('pet',{enabled:true})
  const pet=await openPet
  await (await app.browserWindow(pet)).evaluate(x=>x.webContents.setBackgroundThrottling(false))
  await pet.locator('.cat').waitFor()
  const petSettings=w.locator('.petStyle').filter({has:w.getByText('名字和头像',{exact:true})})
  await petSettings.locator('summary').click()
  await petSettings.locator('.faces button').nth(5).click()
  await petSettings.locator('.faces button[aria-pressed=true] img[src$="agent-5.webp"]').waitFor()
  await petSettings.locator('input').fill('小狐')
  await petSettings.getByText('保存').click()
  await petSettings.locator('button:disabled').waitFor()
  assert.deepEqual(stored().petStyle,{name:'小狐',avatar:5})
  await pet.locator('img[alt="小狐"][src$="agent-5.webp"]').waitFor()
  await capture(app,w,'pet-style')
  await close()
  await capture(app,w,'glass-chat')
  await w.reload()
  await w.locator('.shell.glass').waitFor()
  await b('设置').click();await b('个人资料').click()
  assert.equal(await w.locator('.profileCard input').inputValue(),profile.name)
  await close()
  await win.evaluate(x=>x.setSize(840,600))
  for(const [title,key] of [['Agent 协作','team'],['记忆与上下文','memory'],['用量统计','usage']]){
    await w.locator('.sidebar').getByRole('button',{name:title,exact:true}).click()
    const dlg=w.locator('.studio.single')
    await dlg.waitFor()
    assert.equal(await dlg.locator('.studioNav').count(),0)
    assert(await dlg.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().bottom<=innerHeight))
    await capture(app,w,'single-'+key)
    await close()
  }
  await b('帮助与版权').click()
  const email='zeruik@qq.com'
  await b(email).click()
  assert.equal(await app.evaluate(()=>globalThis.copied),email)
  await b('撰写邮件').click()
  assert.equal(await app.evaluate(()=>globalThis.qaMail),'mailto:'+email)
  await w.getByText(/Copyright © 2026 TechABJ/).scrollIntoViewIfNeeded()
  await capture(app,w,'contact')
  assert.deepEqual(errors,[])
  console.log('Profile storage, glass, pet, title hover, tools and contact passed')
}finally{await app.close();fs.rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:200})}
