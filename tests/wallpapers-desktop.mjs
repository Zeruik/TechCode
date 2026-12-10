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
  const slider=w.locator('[data-opacity=wall]')
  assert.equal(wallpapers.length,16);assert.equal(await w.locator('.wallGrid button').count(),16)
  assert(await slider.isDisabled())
  for(const [id,name] of wallpapers){
    const image=illustrated.some(([key])=>id===key)
    await checkImage('.wallGrid [data-wall='+id+']',image?'thumb-'+id+'.webp':'gradient(')
    await click(name);await current(id)
    await checkImage('.shell',image?'wall-'+id+'.webp':'gradient(')
    await checkImage('.wallPreview',image?'wall-'+id+'.webp':'gradient(')
  }
  await click('每天轮换');await current(currentWall('daily'))
  await click('柠檬海岸');await current('shore')
  await slider.press('Home')
  await w.waitForFunction(()=>document.documentElement.style.getPropertyValue('--wall-opacity')==='1%')
  const css=()=>w.locator('.shell').evaluate(el=>getComputedStyle(el).backgroundImage)
  const faint=await css()
  await slider.press('End')
  await w.waitForFunction(()=>document.documentElement.style.getPropertyValue('--wall-opacity')==='100%')
  assert.notEqual(await css(),faint)
  assert.equal((await state()).wallOpacity,100)
  const selectRange=async(k,end)=>{
    await w.locator('[data-opacity='+k+']').press(end?'End':'Home')
    await w.waitForFunction(([k,v])=>document.documentElement.style.getPropertyValue('--'+k+'-opacity')===v+'%',[k,end?100:50])
  }
  for(const k of ['left','cards','right'])await selectRange(k,false)
  assert.deepEqual((await state()).wallSurface,{left:50,cards:50,right:50})
  await click('液态玻璃')
  await w.locator('html[data-liquid=on]').waitFor()
  await shot('gallery')
  await resize(790,580)
  assert(await w.locator('.wallGrid').evaluate(el=>el.clientWidth>=el.scrollWidth-1))
  const header=w.getByRole('dialog').locator('header').first(),heading=header.locator('h2'),dialog=w.getByRole('dialog')
  const grip=await heading.boundingBox(),center=await dialog.boundingBox()
  await w.mouse.move(grip.x+5,grip.y+6);await w.mouse.down()
  await w.mouse.move(780,578,{steps:5});await w.mouse.up()
  const shifted=await dialog.boundingBox()
  assert(shifted.x>center.x+5&&shifted.y+shifted.height<=580)
  await heading.focus();await heading.press('ArrowLeft')
  assert((await dialog.boundingBox()).x<shifted.x)
  await heading.press('Home')
  assert(Math.abs((await dialog.boundingBox()).x-center.x)<=1)
  await heading.press('ArrowLeft')
  await resize(760,550)
  const clipped=await dialog.boundingBox()
  const view=await w.evaluate(()=>[innerWidth,innerHeight])
  assert(clipped.x>=0&&clipped.x+clipped.width<=view[0]+1&&clipped.y>=0&&clipped.y+clipped.height<=view[1]+1)
  await close()
  await resize(1400,930)
  await click('项目文件与改动')
  await w.locator('.filepanel').waitFor()
  assert(await w.locator('.shell').evaluate(el=>getComputedStyle(el).backgroundSize.split(',').every(s=>s.trim()==='cover')))
  // Glass owns its own material sliders: the user opacity (50%) is multiplied by
  // the glass surface strength (left 52%, right/cards 86% by default).
  for(const [selector,glass] of [['.sidebar',.52],['.filepanel',.86],['.composer',.86]]){
    const alpha=await w.locator(selector).first().evaluate(el=>{
      const color=getComputedStyle(el).backgroundColor,c=document.createElement('canvas').getContext('2d')
      c.fillStyle=color;c.fillRect(0,0,1,1);return c.getImageData(0,0,1,1).data[3]/255
    })
    assert(Math.abs(alpha-.5*glass)<.02,selector+' '+alpha)
  }
  await shot('chat')
  await click('项目文件与改动')
  await click('设置');await click('深色');await w.locator('.wallShortcut').click()
  await click('小橘听雨');await current('window');await close()
  await click('代码模式')
  await w.locator('.codeTree button').filter({hasText:'sky.ts'}).click()
  await w.locator('.view-lines').waitFor()
  await checkImage('.shell','wall-window.webp')
  assert(await w.locator('.workbench .stage').evaluate(el=>getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)'))
  assert.equal((await state()).theme,'dark')
  await shot('ide')
  await e.close();e=null
  await start();await current('window')
  assert.equal((await state()).wallOpacity,100)
  assert((await rpc('wallpaper',{value:'unknown'})).error)
  for(const value of [0,101,'100'])assert((await rpc('wallOpacity',{value})).error)
  await menu()
  assert.equal((await state()).wallSurface.cards,50)
  await click('恢复默认')
  await w.waitForFunction(()=>document.documentElement.style.getPropertyValue('--cards-opacity')==='80%'&&document.documentElement.style.getPropertyValue('--left-opacity')==='60%')
  await w.locator('.wallMode input[type=file]').setInputFiles(path.resolve('assets/wall-glacier.webp'))
  await current('private')
  const saved=await state(),id=saved.privateWall
  assert(/^[0-9a-f]{32}$/.test(id))
  assert(!fs.readFileSync(path.join(data,'preferences.json'),'utf8').includes('wall-glacier.webp'))
  const file=path.join(data,'local-wall-'+id+'.webp')
  assert(fs.statSync(file).size>10000)
  await checkImage('.shell','local-wall-'+id+'.webp')
  assert((await rpc('wallImage',{bytes:[1,2]})).error)
  await click('无壁纸');await current('off')
  await click('本机图片');await current('private')
  await click('移除本机壁纸');await current('off')
  assert(!fs.existsSync(file))
  assert((await rpc('wallpaper',{value:'private'})).error)
  for(const [key,value] of [['cards',40],['left','95'],['invalid',95]])assert((await rpc('wallSurface',{key,value})).error)
  await click('无壁纸');await current('off')
  assert(await w.locator('[data-opacity=wall]').isDisabled())
  // Surface opacity works without a wallpaper when glass is enabled.
  assert(!(await w.locator('[data-opacity=left]').isDisabled()))
  const bare=await w.locator('.sidebar').first().evaluate(el=>{
    const color=getComputedStyle(el).backgroundColor,c=document.createElement('canvas').getContext('2d')
    c.fillStyle=color;c.fillRect(0,0,1,1);return c.getImageData(0,0,1,1).data[3]/255
  })
  assert(Math.abs(bare-.6*.52)<.02,'glass without wallpaper '+bare)
  assert(!(await css()).includes('.webp'))
  assert.deepEqual(errors,[])
  console.log('Wallpapers, private import/removal, four sliders, whole-window glass, bounded pointer/keyboard drag, chat/IDE and restart OK')
}finally{if(e)await e.close()}
