// Verify the packaged feature sheet with real localized text and a small viewport.
// An update may be the first thing the user sees after switching languages.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {languages,setLocale,tr} from '../src/i18n.mjs'
import {highlightsVersion} from '../src/release-info.mjs'
import {capture} from './capture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

fs.mkdirSync('qa',{recursive:true})
const dev=process.argv.includes('--dev'),short=process.argv.includes('--short')
const issues=[]
for(const [i,[language]] of languages.entries()){
  if(short&&!['zh-CN','en','de'].includes(language))continue
  const base=fs.realpathSync(fs.mkdtempSync('qa/features-'))
  const project=path.join(base,'Project'),data=path.join(base,'TechCode')
  fs.mkdirSync(project)
  const profile=new Store(data,project)
  profile.change({autoModels:false,autoTitles:false,language,theme:i%2?'dark':'light',seenHighlights:'3.1.7'})
  profile.ledger?.close()
  const app=await _electron.launch({
    executablePath:path.resolve(dev?'node_modules/electron/dist/electron.exe':'out/TechCode/TechCode.exe'),
    args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden','--force-device-scale-factor='+[1,1.25,1.5][i%3]],
    env:{...process.env,USERPROFILE:base,LOCALAPPDATA:base,APPDATA:base,HOME:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}
  })
  try{
    const w=await app.firstWindow(),win=await app.browserWindow(w)
    await win.evaluate((b,hidden)=>{b.webContents.setBackgroundThrottling(false);b.setBounds({x:8,y:24,width:920,height:620});if(!hidden)b.showInactive();else if(b.isVisible())throw Error('Expected hidden')},process.argv.includes('--hidden'))
    await w.emulateMedia({reducedMotion:'reduce'})
    const dialog=w.locator('.whatsNew')
    await dialog.waitFor({timeout:13000})
    await w.evaluate(()=>document.fonts.ready)
    const info=await dialog.evaluate(d=>{
      const area=d.querySelector('.featureScroll'),buttons=[...d.querySelectorAll('footer button')]
      const rects=[...d.querySelectorAll('.featureScroll>ul>.releaseFeature>span')].map(b=>b.scrollWidth-b.clientWidth)
      const canSee=buttons.length===2&&buttons.every(b=>{
        const r=b.getBoundingClientRect()
        return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth
      })
      return {lang:document.documentElement.lang,dpi:devicePixelRatio,title:d.querySelector('.featureIntro h3').innerText,
        overflow:Math.max(area.scrollWidth-area.clientWidth,d.scrollWidth-d.clientWidth,...rects),
        features:rects.length,canSee}
    })
    setLocale(language)
    const computer=process.platform==='win32'
    const expected=['取回消息','离线历史审阅','核对进度','一份稿，两种成品',...(computer?['Skymouse · 跨屏定位','连续听写与通话']:[]),'手机接力','意图锁','需要时才用工具','定时任务与通知']
    assert.equal(info.title,tr('一条对话，接着做'))
    const allTitles=await dialog.locator('.releaseFeature b').allTextContents()
    assert.equal(allTitles.filter(title=>title===tr('取回消息')).length,1)
    assert.deepEqual(await dialog.locator('.featureScroll>ul>.releaseFeature b').allInnerTexts(),expected.map(key=>tr(key)))
    assert.equal(await dialog.locator('.featureIntro span').innerText(),'TechCode · '+highlightsVersion)
    assert.equal((await dialog.locator('footer .link').innerText()).trim(),computer?'Skymouse':tr('设置手机接力'))
    console.log(language,JSON.stringify(info))
    if(info.features!==expected.length||info.overflow>1||!info.canSee||(!language.startsWith('zh')&&info.lang!==language))issues.push(language)
    if(['zh-CN','en','de'].includes(language))await capture(app,w,'release-notes-'+language)
    await dialog.locator('details.releaseHistory summary').click()
    const history=dialog.locator('details.releaseHistory')
    assert.equal(await history.evaluate(d=>d.open),true)
    assert.ok((await history.getByText(tr('从手机发送大文件'),{exact:true}).count())>0)
    await dialog.locator('footer .primary').click({timeout:4000})
    await dialog.waitFor({state:'hidden',timeout:4000})
  }finally{await app.close()}
}
assert.deepEqual(issues,[])
