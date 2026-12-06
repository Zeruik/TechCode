// A throwaway profile with no credentials, providers or generated model traffic.
import {_electron} from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {languages,tr,setLocale} from '../src/i18n.mjs'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/i18n-'))
const data=path.join(base,'TechCode'),project=path.join(base,'Example')
fs.mkdirSync(project)
const store=new Store(data,project)
fs.writeFileSync(path.join(data,'pet.json'),JSON.stringify({enabled:false}))
store.project(project)
const text='设置'
store.select('local','test-model')
store.change({autoModels:false,autoTitles:false,theme:'light',language:'zh-CN',
  projectTitles:{[project]:{source:'manual',title:text}}})
const chat=store.begin(text,[])
chat.title=text
chat.titleSource='manual'
Object.assign(chat.turns[0],{status:'done',items:[{kind:'text',id:'done',content:text}]})
store.save(chat)
const exe=process.argv.includes('--bundle')?path.resolve('out/TechCode/TechCode.exe'):
  process.argv.includes('--install')?(process.env.TECHCODE_EXE||path.resolve('../TechCode.exe')):undefined
const errors=[],geometry=[]
let e,w,frame
const rpc=async(op,args)=>{
  const r=await w.evaluate(([op,p])=>window.desktop.call(op,p),[op,args])
  assert(!r.error,r.error)
  return r.value
}
const dialog=()=>w.getByRole('dialog')
const ctl=(scope,zh)=>scope.getByRole('button',{name:tr(zh),exact:true})
const close=async()=>{await ctl(dialog().locator('header').first(),'关闭').click();await dialog().waitFor({state:'hidden'})}
const resize=async (width,height)=>{
  await frame.evaluate((win,size)=>win.setContentSize(...size),[width,height])
  await w.waitForFunction(width=>Math.abs(innerWidth-width)<4,width)
}
async function open(){
  e=await _electron.launch({executablePath:exe,args:[...(exe?[]:[path.resolve('build/app')]),'--start-hidden'],
    env:{...process.env,LOCALAPPDATA:base,USERPROFILE:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
  w=await e.firstWindow()
  w.setDefaultTimeout(10000)
  frame=await e.browserWindow(w)
  await frame.evaluate(win=>win.webContents.setBackgroundThrottling(false))
  w.on('pageerror',err=>errors.push(err.message))
  await e.evaluate(({net})=>{
    globalThis.cloudCalls=0
    net.fetch=net.request=u=>{
      if(/openai|deepseek|github/i.test(typeof u==='string'?u:u.url))globalThis.cloudCalls++
      throw Error('No network in language tests')
    }
  })
  await w.emulateMedia({reducedMotion:'reduce'})
  await w.locator('.engine .on').waitFor({timeout:15000})
  assert.equal((await rpc('init')).dir,data)
}
// Catch horizontal overflow and controls clipped, covered or pushed off screen.
async function fits(locale,surface,containers,buttons){
  const failures=await w.evaluate(([containers,buttons])=>{
    const issue=[]
    for(const el of document.querySelectorAll(containers)){
      if(el.offsetWidth&&el.scrollWidth-el.clientWidth>2)issue.push([el.className,el.clientWidth,el.scrollWidth])
    }
    for(const el of document.querySelectorAll(buttons)){
      const {left,right,top,bottom}=el.getBoundingClientRect()
      if(right<=left||bottom<=top||left<0||top<0||right>innerWidth+1||bottom>innerHeight+1||
        ![top+2,bottom-2].every(y=>el.contains(document.elementFromPoint((left+right)/2,y))))
        issue.push([el.className,el.textContent,left,top,right,bottom])
    }
    return issue
  },[containers,buttons])
  if(failures.length){
    geometry.push({locale,surface,failures})
    console.warn('Overflow',locale,surface,JSON.stringify(failures))
  }
}
try{
  assert.equal(languages.length,10)
  await open()
  let cat=e.windows().find(p=>p.url().includes('pet.html'))
  if(!cat){
    const pending=e.waitForEvent('window')
    await rpc('pet',{enabled:true})
    cat=await pending
  }
  await (await e.browserWindow(cat)).evaluate(win=>win.webContents.setBackgroundThrottling(false))
  await cat.locator('.cat').waitFor()
  const draft=w.locator('.composer textarea')
  await draft.fill(text)
  for(const [locale] of languages){
    await resize(780,575)
    await w.locator('.btnSettings').click()
    const pick=dialog().getByLabel(tr('界面语言'))
    await pick.waitFor().catch(async err=>{
      console.warn('Language settings unavailable',errors,await w.locator('body').innerText())
      throw err
    })
    assert.equal(await pick.locator('option').count(),10)
    await pick.selectOption(locale)
    setLocale(locale)
    if(locale!=='zh-CN'){
      assert.notEqual(tr('设置'),text)
      await w.waitForFunction(id=>document.documentElement.lang===id,locale)
      await cat.waitForFunction(id=>document.documentElement.lang===id,locale,{timeout:8000})
    }
    assert.equal((await rpc('init')).language,locale)
    assert.equal(await cat.locator('.cat').getAttribute('aria-label'),tr('与小红对话'))
    assert.equal(await dialog().getByLabel(tr('界面语言')).inputValue(),locale)
    assert.equal(await w.locator('.btnSettings').innerText(),tr('设置'))
    await fits(locale,'settings','.studio,.studioPane,.studioNav,.studioNav button,.studioPane .box','.studio > header button')
    if(locale==='de')await capture(e,w,'i18n-de')
    await close()
    assert.equal(await draft.inputValue(),text)
    assert.equal(await w.locator('.topbar > .crumb').textContent(),text)
    assert.equal(await w.locator('.topbar > b').textContent(),text)
    await fits(locale,'main','.composer,.sidefoot,.sidebar nav','.composer .send')
    if(locale==='en'){
      await resize(1280,810)
      await capture(e,w,'i18n-en')
      await resize(780,575)
    }
    await ctl(w.locator('.sidefoot'),'帮助与版权').click()
    await ctl(dialog(),'使用指南').click()
    const search=dialog().getByLabel(tr('搜索指南'))
    await search.fill(tr('恢复旧版本'))
    await dialog().getByRole('heading',{name:tr('恢复旧版本'),exact:true}).waitFor()
    if(locale==='en'){
      await ctl(dialog(),'清空搜索').click()
      await ctl(dialog().locator('nav'),'验收与技能迭代').click()
      await resize(1050,700)
      await capture(e,w,'i18n-guide')
      await resize(780,575)
    }
    await fits(locale,'guide','.guidePage,.guidePage nav,.guidePage article,.guideBar','.guideBar > button')
    await search.fill(tr('连接模型'))
    await ctl(dialog().locator('.guideLinks'),'模型连接').click()
    await dialog().locator('.service').waitFor()
    await fits(locale,'connection','.service,.service .actionrow,.dialog.settings','.service .actionrow .primary')
    await close()
    console.log('Checked language, preservation, guide and navigation',locale)
  }
  assert.equal(await e.evaluate(()=>globalThis.cloudCalls),0)
  await rpc('pet',{enabled:false})
  await e.close();e=null
  await open()
  const v=await rpc('init')
  assert.equal(v.language,languages.at(-1)[0])
  assert.equal(await w.locator('.btnSettings').innerText(),tr('设置'))
  assert.equal(v.current.title,text)
  assert.equal(v.current.turns[0].items[0].content,text)
  assert.deepEqual(errors,[])
  assert.deepEqual(geometry,[])
  console.log('Locale and original chat retained across restart. No cloud calls or clipped controls.')
}finally{
  if(e)await e.close()
  fs.rmSync(base,{recursive:true,force:true,maxRetries:8,retryDelay:500})
}
