// Scripted UI only. No model requests or user keys.
import {_electron} from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {Store} from '../src/store.mjs'
import {capture} from './capture.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/effort-')),project=path.join(base,'Project')
fs.mkdirSync(project)
const store=new Store(path.join(base,'TechCode'),project)
store.change({autoModels:false,autoTitles:false})
store.select('openai','gpt-6.2-astra')
const dev=process.argv.includes('--dev')
const executablePath=path.resolve(dev?'node_modules/electron/dist/electron.exe':process.argv.includes('--install')?'../TechCode.exe':'out/TechCode/TechCode.exe')
const app=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
  env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:base}})
const w=await app.firstWindow(),win=await app.browserWindow(w),errors=[]
await win.evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(780,575)})
w.setDefaultTimeout(9000)
w.on('pageerror',e=>errors.push(e.message))
const rpc=(op,args)=>w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const state=async()=>((await rpc('init')).value.effort?.['openai/gpt-6.2-astra']||'auto')
async function wait(value){
  for(let i=0;i<80;i++){if(await state()===value)return;await w.waitForTimeout(50)}
  assert.equal(await state(),value)
}
try{
  await button(w,'思考模式').waitFor()
  assert((await rpc('effort',{value:'none'})).error)
  assert((await rpc('effort',{value:'low',scope:{}})).error)
  for(const theme of ['light','dark']){
    await rpc('theme',{theme})
    await w.reload()
    await button(w,'思考模式').click()
    const slider=w.getByRole('slider',{name:'思考强度'})
    assert.equal(await slider.getAttribute('max'),'5')
    const box=await slider.boundingBox(),y=box.y+box.height/2
    await w.mouse.move(box.x+14,y)
    await w.mouse.down()
    await w.mouse.move(box.x+box.width-14,y,{steps:8})
    assert.equal(await slider.getAttribute('aria-valuetext'),'最高')
    assert.equal(await state(),'auto')
    await w.mouse.up()
    await wait('max')
    const pop=w.locator('.effortPop')
    assert(await pop.evaluate(x=>{
      const b=x.getBoundingClientRect()
      return b.x>=0&&b.y>=0&&b.right<=innerWidth&&b.bottom<=innerHeight&&x.clientHeight===x.scrollHeight
    }))
    await capture(app,w,'effort-'+theme)
    await slider.press('ArrowDown')
    await wait('xhigh')
    assert.equal(await button(w,'快速档位').count(),0)
    await button(w,'恢复默认档位').click()
    await wait('auto')
    if(theme==='light'){
      const motion=()=>slider.evaluate(el=>{
        const fill=el.closest('.effortRail').querySelector('.effortFill')
        const css=getComputedStyle(fill,'::after')
        return {motion:css.animationName,period:parseFloat(css.animationDuration),opacity:parseFloat(css.opacity),iterations:css.animationIterationCount}
      })
      assert.equal((await motion()).motion,'none')
      const tiers=['low','medium','high','xhigh','max']
      const samples=[]
      for(const tier of tiers){
        await slider.press('ArrowRight')
        await wait(tier)
        samples.push(await motion())
      }
      assert.deepEqual(samples.map(m=>m.motion),['effortSheen','effortRibbon','effortWave','effortSparks','effortCorona'])
      assert(samples.every(m=>m.iterations==='2'),JSON.stringify(samples))
      assert(samples.every((m,i)=>i===0||m.period<samples[i-1].period&&m.opacity>samples[i-1].opacity),JSON.stringify(samples))
      await w.emulateMedia({reducedMotion:'reduce'})
      assert.equal((await motion()).motion,'none')
      await w.emulateMedia({reducedMotion:'no-preference'})
      await button(w,'恢复默认档位').click()
      await wait('auto')
      console.log('Five active tiers:',JSON.stringify(samples))
    }
    await pop.locator('.effortModel').click()
    await w.locator('.modelPop').waitFor()
    await w.keyboard.press('Escape')
  }
  const open=app.waitForEvent('window',{predicate:q=>q.url().endsWith('/quick.html')})
  await rpc('quick')
  const q=await open
  await (await app.browserWindow(q)).evaluate(x=>x.webContents.setBackgroundThrottling(false))
  q.setDefaultTimeout(9000)
  await button(q,'思考模式').click()
  const slider=q.getByRole('slider',{name:'思考强度'})
  await slider.press('End')
  await wait('max')
  await button(q,'恢复默认档位').click()
  await wait('auto')
  assert.deepEqual(errors,[])
  console.log('Effort preview, persistence, model scope, keyboard, reset, themes and quick window OK')
}finally{await app.close()}
