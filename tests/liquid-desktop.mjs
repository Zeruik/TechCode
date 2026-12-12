// Compare real Electron frames with unchanged opacity, artwork and geometry.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/liquid-')),data=path.join(base,'TechCode'),project=path.join(base,'星图')
fs.mkdirSync(project)
fs.writeFileSync(path.join(project,'sky.ts'),'const radius = 320\n')
const store=new Store(data,project)
store.project(project)
store.select('local','test-model')
store.change({autoModels:false,autoTitles:false,theme:'light',language:'zh-CN',wallpaper:'orbit'})
fs.writeFileSync(path.join(data,'pet.json'),JSON.stringify({enabled:false}))
const dev=process.argv.includes('--dev')
const app=await _electron.launch({
  executablePath:dev?undefined:process.env.TECHCODE_EXE||path.resolve('out/TechCode/TechCode.exe'),
  args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,USERPROFILE:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}
})
const results=[],errors=[]
try{
  const w=await app.firstWindow(),win=await app.browserWindow(w)
  w.setDefaultTimeout(12000)
  w.on('pageerror',err=>errors.push(err.message))
  await win.evaluate(win=>{win.setContentSize(1320,850);win.webContents.setBackgroundThrottling(false)})
  await w.emulateMedia({reducedMotion:'reduce'})
  await w.locator('.stage').first().waitFor()
  assert.equal((await w.evaluate(()=>window.desktop.call('init',{}))).value.dir,data)
  const click=name=>w.getByRole('button',{name,exact:true}).first().click()
  const sample=async(name,selectors)=>{
    if(await w.locator('.winControls').count()){
      const [bar,buttons,baseLayer]=await w.evaluate(()=>[document.querySelector('.ideTitle,.topbar'),document.querySelector('.winControls'),document.querySelector('.captionSurface')].map(el=>{
        const c=getComputedStyle(el),r=el.getBoundingClientRect()
        return {left:r.left,right:r.right,paint:[c.backgroundColor,c.backdropFilter,c.backgroundImage,c.borderBottomWidth,r.height]}
      }))
      assert(Math.abs(baseLayer.right-buttons.right)<1);assert.deepEqual(buttons.paint,bar.paint,name+' caption material')
      assert(Math.abs(bar.right-buttons.left)<1,name+' caption seam')
    }
    const snapshot={}
    for(const sel of selectors){
      snapshot[sel]=await w.locator(sel).first().evaluate(el=>{
        const c=getComputedStyle(el),{x,y,width,height}=el.getBoundingClientRect()
        return {color:c.backgroundColor,filter:c.backdropFilter,reflection:c.backgroundImage!=='none',
          animation:c.animationName,rect:[x,y,width,height],viewport:[innerWidth,innerHeight]}
      })
    }
    await capture(app,w,path.basename(base)+'/'+name)
    const image=await sharp(path.join(base,name+'.png')).removeAlpha().raw().toBuffer({resolveWithObject:true})
    results.push({name,snapshot})
    return {snapshot,image}
  }
  const panes=['.sidebar','.filepanel','.composer']
  await click('项目文件与改动')
  for(const theme of ['light','dark']){
    let frosted
    for(const [label,mode] of [['毛玻璃','off'],['液态玻璃','on']]){
      await click('设置')
      await click(theme==='dark'?'深色':'浅色')
      await w.locator('.wallShortcut').click()
      await click(label)
      await w.waitForFunction(([t,m])=>document.documentElement.dataset.theme===t&&document.documentElement.dataset.liquid===m&&document.querySelector('.shell.glass'),[theme,mode])
      await w.getByRole('dialog').locator('header').first().getByRole('button',{name:'关闭'}).click()
      await w.locator('.filepanel').waitFor()
      const frame=await sample(theme+'-'+mode,panes)
      if(mode==='off'){frosted=frame;continue}
      for(const sel of panes){
        const a=frosted.snapshot[sel],b=frame.snapshot[sel]
        assert.equal(a.color,b.color,sel+' changed the opacity slider fill')
        assert.deepEqual(a.rect,b.rect)
        assert.notEqual(a.filter,b.filter,sel+' inherited the frosted filter')
        assert(b.reflection,sel+' missing highlights')
        assert.equal(b.animation,'none')
        const [x,y,width,height]=b.rect
        const {width:cols,height:rows}=frame.image.info
        const sx=cols/b.viewport[0],sy=rows/b.viewport[1]
        let delta=0,n=0
        for(let j=Math.ceil((y+6)*sy);j<(y+height-6)*sy;j+=3){
          for(let i=Math.ceil((x+6)*sx);i<(x+width-6)*sx;i+=3){
            const k=(j*cols+i)*3
            for(let c=k;c<k+3;c++){delta+=Math.abs(frame.image.data[c]-frosted.image.data[c]);n++}
          }
        }
        b.meanPixelDelta=+(delta/n).toFixed(2)
        assert(b.meanPixelDelta>2,sel+' no visible change, delta '+b.meanPixelDelta)
      }
      await w.locator('.composer textarea').click()
      assert(await w.locator('.composer textarea').evaluate(el=>el===document.activeElement))
      assert.equal(await w.locator('.composer').evaluate(el=>getComputedStyle(el,'::after').animationName),'none')
    }
  }
  await click('代码模式')
  await w.locator('.codeTree button').filter({hasText:'sky.ts'}).first().click()
  await w.locator('.view-lines').first().waitFor()
  const ide=await sample('dark-ide',['.captionSurface','.primarySide','.codeSurface'])
  for(const s of Object.values(ide.snapshot))assert(s.reflection)
  await w.emulateMedia({forcedColors:'active'})
  await w.waitForFunction(()=>getComputedStyle(document.querySelector('.primarySide')).backdropFilter==='none')
  assert.equal(await w.locator('.primarySide').evaluate(el=>getComputedStyle(el).backgroundImage),'none')
  assert.deepEqual(errors,[])
  console.log('PASS liquid glass',path.relative(process.cwd(),base))
}finally{
  fs.writeFileSync(path.join(base,'materials.json'),JSON.stringify(results,null,2))
  await app.close()
}
