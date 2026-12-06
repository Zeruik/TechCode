// The profile, project and transcript in these screenshots are synthetic.
import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {Store} from '../src/store.mjs'
import {currentWall,illustrated,wallpapers} from '../src/wallpapers.mjs'
import {capture} from './capture.mjs'

fs.mkdirSync('qa',{recursive:true})
const base=fs.mkdtempSync(path.resolve('qa/wallpapers-'))
const data=path.join(base,'TechCode'),project=path.join(base,'星河笔记')
fs.mkdirSync(project)
fs.writeFileSync(path.join(project,'sky.ts'),[
  'type SkyPoint = { azimuth: number; altitude: number }',
  '',
  'const rad = Math.PI / 180',
  '',
  'export function projectSky(p: SkyPoint) {',
  '  const angle = p.azimuth * rad',
  '  const radius = (90 - p.altitude) / 90',
  '',
  '  return {',
  '    x: radius * Math.sin(angle),',
  '    y: radius * Math.cos(angle),',
  '  }',
  '}',
  '',
  'const north = projectSky({ azimuth: 0, altitude: 0 })',
  'console.assert(north.x === 0 && north.y === 1)',
].join('\n'))
const store=new Store(data,project)
fs.writeFileSync(path.join(data,'pet.json'),JSON.stringify({enabled:false}))
store.project(project)
store.select('local','test-model')
store.change({autoModels:false,autoTitles:false,theme:'light',language:'zh-CN'})
const chat=store.begin('怎么核对星图上的方位？',[])
chat.title='星图坐标校验'
Object.assign(chat.turns[0],{status:'done',items:[{kind:'text',id:'done',
  content:'先用两个容易判断的位置测试。\n\n- **正北地平线**应落在圆周上，坐标是 (0, 1)。\n- **天顶**应落在圆心，坐标是 (0, 0)。\n\n如果画布的 Y 轴向下，绘制时记得反转 Y 坐标。'}]})
store.save(chat)
const dev=process.argv.includes('--dev')
const executablePath=dev?undefined:process.argv.includes('--install')?
  process.env.TECHCODE_EXE||path.resolve('../TechCode.exe'):path.resolve('out/TechCode/TechCode.exe')
let e,w,win
const errors=[]
const rpc=(op,args)=>w.evaluate(([op,args])=>window.desktop.call(op,args),[op,args])
const state=async()=>(await rpc('init')).value
const click=name=>w.getByRole('button',{name,exact:true}).first().click()
const current=id=>w.waitForFunction(id=>document.documentElement.dataset.wall===id,id)
const shot=name=>capture(e,w,'wallpapers-'+name)
async function start(){
  e=await _electron.launch({executablePath,args:[...(dev?[path.resolve('build/app')]:[]),'--start-hidden'],
    env:{...process.env,LOCALAPPDATA:base,USERPROFILE:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
  w=await e.firstWindow()
  w.setDefaultTimeout(14000)
  w.on('pageerror',err=>errors.push(err.message))
  win=await e.browserWindow(w)
  await win.evaluate(win=>win.webContents.setBackgroundThrottling(false))
  await w.emulateMedia({reducedMotion:'reduce'})
  await w.locator('.stage').waitFor()
  assert.equal((await state()).dir,data)
}
const menu=async()=>{await click('设置');await w.locator('.wallShortcut').click()}
const close=()=>w.getByRole('dialog').locator('header').first().getByRole('button',{name:'关闭'}).click()
const resize=async(x,y)=>{
  await win.evaluate((win,size)=>win.setContentSize(...size),[x,y])
  await w.waitForFunction(x=>Math.abs(innerWidth-x)<4,x)
}
async function checkImage(selector,name){
  const css=await w.locator(selector).evaluate(el=>getComputedStyle(el).backgroundImage)
  assert(css.includes(name),name)
  if(!name.endsWith('.webp'))return
  const url=/url\("([^"]+)"\)/.exec(css)[1]
  assert(url.startsWith('techcode://'))
  const width=await w.evaluate(async url=>{
    const img=new Image();img.src=url;await img.decode();return img.naturalWidth
  },url)
  assert(width>=(name.startsWith('wall-')?1000:100))
}
try{
  await start()
  await current('off')
  await resize(1400,930)
  await menu()
  const slider=w.locator('.wallRange input')
  assert.equal(await w.locator('.wallGrid button').count(),12)
  assert(await slider.isDisabled())
  for(const [id,name] of wallpapers){
    const image=illustrated.some(([key])=>id===key)
    await checkImage('.wallGrid [data-wall='+id+']',image?'thumb-'+id+'.webp':'gradient(')
    await click(name);await current(id)
    await checkImage('.stage',image?'wall-'+id+'.webp':'gradient(')
    await checkImage('.wallPreview',image?'wall-'+id+'.webp':'gradient(')
  }
  await click('每天轮换');await current(currentWall('daily'))
  await click('柠檬海岸');await current('shore')
  await slider.press('Home')
  await w.waitForFunction(()=>document.documentElement.style.getPropertyValue('--wall-opacity')==='1%')
  const css=()=>w.locator('.stage').evaluate(el=>getComputedStyle(el).backgroundImage)
  const faint=await css()
  await slider.press('End')
  await w.waitForFunction(()=>document.documentElement.style.getPropertyValue('--wall-opacity')==='100%')
  assert.notEqual(await css(),faint)
  assert.equal((await state()).wallOpacity,100)
  await shot('gallery')
  await resize(790,580)
  assert(await w.locator('.wallGrid').evaluate(el=>el.clientWidth>=el.scrollWidth-1))
  await close()
  await resize(1400,930)
  await shot('chat')
  await click('设置');await click('深色');await w.locator('.wallShortcut').click()
  await click('小橘听雨');await current('window');await close()
  await click('代码模式')
  await w.locator('.codeTree button').filter({hasText:'sky.ts'}).click()
  await w.locator('.view-lines').waitFor()
  await checkImage('.workbench .stage','wall-window.webp')
  assert.equal((await state()).theme,'dark')
  await shot('ide')
  await e.close();e=null
  await start();await current('window')
  assert.equal((await state()).wallOpacity,100)
  assert((await rpc('wallpaper',{value:'unknown'})).error)
  for(const value of [0,101,'100'])assert((await rpc('wallOpacity',{value})).error)
  await menu()
  await click('无壁纸');await current('off')
  assert(await w.locator('.wallRange input').isDisabled())
  assert(!(await css()).includes('.webp'))
  assert.deepEqual(errors,[])
  console.log('12 wall tiles, local artwork, daily mode, 1–100% slider, chat/IDE, restart and input guards OK')
}finally{if(e)await e.close()}
