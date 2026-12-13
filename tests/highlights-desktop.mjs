// Verify the packaged feature sheet with real localized text and a small viewport.
// An update may be the first thing the user sees after switching languages.
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {languages} from '../src/i18n.mjs'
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
  profile.change({autoModels:false,autoTitles:false,language,theme:i%2?'dark':'light',seenHighlights:'2.9.2'})
  profile.ledger?.close()
  const app=await _electron.launch({
    executablePath:path.resolve(dev?'node_modules/electron/dist/electron.exe':'out/TechCode/TechCode.exe'),
    args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden','--force-device-scale-factor='+[1,1.25,1.5][i%3]],
    env:{...process.env,USERPROFILE:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}
  })
  try{
    const w=await app.firstWindow(),win=await app.browserWindow(w)
    await win.evaluate(b=>{b.webContents.setBackgroundThrottling(false);b.setBounds({x:8,y:24,width:920,height:620});b.showInactive()})
    await w.emulateMedia({reducedMotion:'reduce'})
    const dialog=w.locator('.whatsNew')
    await dialog.waitFor({timeout:13000})
    await w.evaluate(()=>document.fonts.ready)
    const info=await dialog.evaluate(d=>{
      const area=d.querySelector('.featureScroll'),ok=d.querySelector('footer .primary'),r=ok.getBoundingClientRect()
      const rects=[...d.querySelectorAll('.featureLink')].map(b=>{
        const copy=b.querySelector('span'),icon=b.querySelector(':scope > svg')
        return Math.max(copy.scrollWidth-copy.clientWidth,copy.getBoundingClientRect().right-icon.getBoundingClientRect().left)
      })
      return {lang:document.documentElement.lang,dpi:devicePixelRatio,title:d.querySelector('.featureIntro h3').innerText,
        overflow:Math.max(area.scrollWidth-area.clientWidth,d.scrollWidth-d.clientWidth,...rects),
        links:rects.length,canSee:ok.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&r.top>=0&&r.bottom<=innerHeight}
    })
    console.log(language,JSON.stringify(info))
    if(info.links!==3||info.overflow>1||!info.canSee||(!language.startsWith('zh')&&info.lang!==language))issues.push(language)
    if(['zh-CN','en','de'].includes(language))await capture(app,w,'release-notes-'+language)
    await dialog.locator('footer .primary').click({timeout:4000})
    await dialog.waitFor({state:'hidden',timeout:4000})
  }finally{await app.close()}
}
assert.deepEqual(issues,[])
