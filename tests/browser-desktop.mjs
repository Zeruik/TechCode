// node tests/browser-desktop.mjs [--dev | --install]
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {searchChallenge} from '../src/browser.search.mjs'

assert(searchChallenge('https://www.google.com/sorry/index'))
assert(searchChallenge('https://bioc-static.cdn.bcebos.com/verify/'))
assert(!searchChallenge('https://www.baidu.com/s?wd=challenge'))

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/browser-')),project=path.join(base,'Project')
fs.mkdirSync(project)
new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,seenHighlights:JSON.parse(fs.readFileSync('package.json','utf8')).version})
const dev=process.argv.includes('--dev')
const executablePath=dev?createRequire(import.meta.url)('electron'):path.resolve(process.env.TECHCODE_EXE||(process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe'))
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',APPDATA:base,LOCALAPPDATA:base,USERPROFILE:base,HOME:base}})
const seen=[]
const server=createServer((req,res)=>{seen.push(req.url);res.end('<p>Local web page</p>')})
try{
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),path.join(base,'TechCode'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  const w=await app.firstWindow(),win=await app.browserWindow(w),errors=[]
  await win.evaluate(x=>x.webContents.setBackgroundThrottling(false))
  w.on('pageerror',err=>errors.push(err.message))
  w.setDefaultTimeout(8000)
  const click=name=>w.getByRole('button',{name,exact:true}).last().click()
  const search=w.getByLabel('首页搜索'),engine=w.getByLabel('搜索引擎',{exact:true})
  const state=()=>w.evaluate(async()=>(await window.desktop.call('web',{kind:'webState'})).value)
  const address='127.0.0.1:'+server.address().port+'/docs'
  const loaded=async(url='http://'+address)=>{
    for(let i=0;i<150;i++){
      const value=await state()
      if(value?.url===url&&!value.busy&&await w.locator('.webBar input').inputValue()===url)return
      await w.waitForTimeout(40)
    }
    throw Error('Page did not load: '+url)
  }
  await click('TechCode 浏览器')
  await search.waitFor()
  await engine.selectOption('baidu')
  await search.fill('file:///draft.docx')
  await search.press('Enter')
  await w.locator('.webError').waitFor()
  assert.equal((await state()).url,'')
  await search.fill(address)
  // Some IMEs send a form submission while accepting a suggestion. Neither
  // the homepage nor the address bar may transmit text during composition.
  async function compose(field){
    await field.evaluate(el=>{
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
      el.form.requestSubmit()
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))
    })
    assert(!(await state()).pending)
  }
  await compose(search)
  assert(!seen.includes('/docs'))
  await search.press('Enter')
  await loaded()
  await click('收起右侧栏')
  assert.equal((await state()).url,'http://'+address)
  const hiddenPage=await app.evaluate(async({webContents},url)=>{
    const wc=webContents.getAllWebContents().find(v=>v.getURL()===url)
    return wc?.executeJavaScript('document.querySelector("p").textContent')
  },'http://'+address)
  assert.equal(hiddenPage,'Local web page')
  await click('TechCode 浏览器')
  await loaded()
  // A narrow browser dock should never strand Settings, Help or the project list.
  const [width,height]=await win.evaluate(window=>window.getSize())
  const visiblePage=()=>win.evaluate((window,url)=>window.contentView.children
    .find(child=>child.webContents?.getURL()===url&&child.getVisible())?.webContents.id,'http://'+address)
  const untilPage=async id=>{
    for(let i=0;i<80;i++){
      if(await visiblePage()===id)return
      await w.waitForTimeout(40)
    }
    assert.equal(await visiblePage(),id)
  }
  await win.evaluate(window=>window.setSize(984,768))
  await w.locator('.reopenNav').waitFor()
  const tabId=await visiblePage()
  assert(tabId)
  await click('展开侧栏')
  await w.locator('.drawerShade').waitFor()
  await untilPage(undefined)
  await w.keyboard.press('Escape')
  await untilPage(tabId)
  await w.keyboard.press('Control+b')
  await click('帮助与版权')
  await w.locator('.aboutUpdate').waitFor()
  await win.evaluate(window=>window.setSize(960,730))
  await untilPage(undefined)
  await w.keyboard.press('Escape')
  await untilPage(tabId)
  await win.evaluate((window,dimensions)=>window.setSize(...dimensions),[width,height])
  assert.equal(await engine.inputValue(),'baidu')
  const next=new URL('http://'+address+'?q=中文').href
  const first=(await state()).id
  await click('新建临时标签页')
  await search.waitFor()
  await search.fill(address+'?two')
  await search.press('Enter')
  await loaded('http://'+address+'?two')
  assert.equal((await state()).tabs.length,2)
  await w.getByLabel('网页缩放').selectOption('0')
  await click('放大面板')
  assert.ok(await w.evaluate(()=>document.querySelector('.webPane').offsetWidth>innerWidth*.9))
  assert.equal((await state()).zoom,0)
  await click('恢复面板')
  await click('浏览器设置')
  await click('新建个人标签页')
  await search.waitFor()
  await search.fill(address+'?three')
  await search.press('Enter')
  await loaded('http://'+address+'?three')
  assert.equal((await state()).personal,true)
  await click('浏览器设置')
  await click('清除个人会话')
  await click('确认')
  await loaded('http://'+address+'?two')
  assert.equal((await state()).tabs.length,2)
  await click('关闭标签页')
  await loaded()
  assert.equal((await state()).id,first)
  assert.equal((await state()).zoom,1)
  const bar=w.getByLabel('网址',{exact:true})
  await bar.fill(address+'?q=中文')
  await compose(bar)
  assert(!seen.some(url=>url.includes('?q=')))
  await click('访问');await loaded(next)
  await click('后退');await loaded()
  await click('前进');await loaded(next)
  await click('后退');await loaded()
  await click('浏览器首页')
  await search.waitFor()
  assert.equal((await state()).url,'')
  await click('后退')
  await loaded()
  await click('前进')
  await search.waitFor()
  await click('关闭网页')
  assert.equal(await state(),null)
  await click('TechCode 浏览器')
  await search.waitFor()
  assert.equal(await engine.inputValue(),'baidu')
  await click('关闭网页')
  assert.deepEqual(errors,[])
  console.log('Browser home, engine persistence, blocked input, loopback, hide and history OK')
}finally{
  server.closeAllConnections();server.close()
  await app.close()
  assert.equal(path.dirname(fs.realpathSync(base)),fs.realpathSync('qa'))
  fs.rmSync(base,{recursive:true,force:true,maxRetries:4})
}
