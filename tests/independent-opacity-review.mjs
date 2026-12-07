// Real Electron render, Monaco and PTY. All input, terminal output and images are local fixtures.
import {_electron} from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import {Store} from '../src/store.mjs'
import {surfaces} from '../src/wallpapers.mjs'
import {capture} from './capture.mjs'

const out=path.resolve('qa/review')
fs.mkdirSync(out,{recursive:true})
const base=fs.mkdtempSync(path.join(out,'surface-profile-')),data=path.join(base,'TechCode'),project=path.join(base,'工作台示例')
fs.mkdirSync(project)
const source=Array.from({length:310},(_,i)=>'// Example '+(i+1)).join('\n')
fs.writeFileSync(path.join(project,'sky.ts'),source)
const store=new Store(data,project)
fs.writeFileSync(path.join(data,'pet.json'),JSON.stringify({enabled:false}))
store.project(project);store.select('local','test-model')
store.change({autoModels:false,autoTitles:false,theme:'light',language:'zh-CN'})
const chat=store.begin('请检查星图坐标，列一下验收步骤。',[])
chat.title='星图坐标校验'
Object.assign(chat.turns[0],{status:'done',end:Date.now(),items:[
 {kind:'tool',id:'read',tool:'Read',done:true,summary:'sky.ts'},
 {kind:'text',id:'reply',content:'## 验收步骤\n\n先检查天顶和地平线。\n\n- 正北在圆周上\n- 天顶在圆心\n\n> 使用固定坐标验证。'}]})
store.save(chat)
const evidence={environment:{platform:process.platform,arch:process.arch},checks:[],samples:{},contrast:[],independence:[],pixels:[],errors:[]}
const record=(k,v=true)=>{evidence.checks.push([k,v]);console.log('PASS',k,v)}
let e,w,win
const urlState=()=>w.evaluate(()=>window.desktop.call('init',{})).then(r=>r.value)
const changeTheme=async(theme)=>{await click('设置');await click(theme==='dark'?'深色':'浅色');await close()}
const click=name=>w.getByRole('button',{name,exact:true}).first().click()
const current=id=>w.waitForFunction(id=>document.documentElement.dataset.wall===id,id)
const nextFrame=()=>w.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
const values=async()=>w.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,parseInt(document.documentElement.style.getPropertyValue('--'+k+'-opacity'))])),Object.keys(surfaces))
const gallery=async()=>{await click('设置');await w.locator('.wallShortcut').click();await w.locator('.wallControls').waitFor()}
const close=()=>w.getByRole('dialog').locator('header').first().getByRole('button',{name:'关闭'}).click()
const selectRange=async(k,n)=>{
 await w.locator('[data-opacity='+k+']').fill(String(n))
 await w.waitForFunction(([k,n])=>document.documentElement.style.getPropertyValue('--'+k+'-opacity')===n+'%',[k,n])
 if(k!=='wall')await w.waitForFunction(async([k,n])=>(await window.desktop.call('init',{})).value.wallSurface[k]===n,[k,n])
}
async function start(){
 e=await _electron.launch({args:[path.resolve('build/app'),'--start-hidden'],env:{...process.env,LOCALAPPDATA:base,USERPROFILE:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
 w=await e.firstWindow();w.setDefaultTimeout(14000);win=await e.browserWindow(w)
 w.on('pageerror',err=>evidence.errors.push(err.message))
 await win.evaluate(win=>{win.webContents.setBackgroundThrottling(false);win.setContentSize(1440,960)})
 await w.emulateMedia({reducedMotion:'reduce'});await w.locator('.stage').first().waitFor()
 assert.equal((await urlState()).dir,data)
 evidence.environment.electron=await e.evaluate(()=>process.versions.electron)
}
const chatAreas={left:'.sidebar',right:'.filepanel',cards:'.composer',user:'.history .user .bubble',messages:'.history .markdown>p',heading:'.history .markdown>h2',list:'.history .markdown>ul',quote:'.history .markdown>blockquote',tools:'.history .turnFoot',userTools:'.history .userTools',run:'.history .runLog>summary',status:'.context'}
const ideAreas={left:'.primarySide',editor:'.codeSurface',terminal:'.bottomPane',monacoText:'.codeSurface .monaco-editor-background',xterm:'.terminalView .xterm-screen'}
const keyOf=k=>({heading:'messages',list:'messages',quote:'messages',userTools:'tools',run:'tools',status:'tools'}[k]||k)
const pngs={}
async function wallpaper(k){
 if(!pngs[k])pngs[k]=await sharp({create:{width:128,height:128,channels:3,background:k==='bright'?'#fafafa':'#101010'}}).png().toBuffer()
 const old=await w.evaluate(()=>document.documentElement.style.getPropertyValue('--wall-art'))
 await gallery();await w.locator('.wallMode input[type=file]').setInputFiles({name:k+'.png',mimeType:'image/png',buffer:pngs[k]})
 await current('private')
 await w.waitForFunction(old=>{const art=document.documentElement.style.getPropertyValue('--wall-art');return art.includes('local-wall-')&&art!==old},old)
 const id=(await urlState()).privateWall
 await w.waitForFunction(()=>!document.querySelector('.wallMode button.btn:disabled'))
 await close()
 const painted=await w.locator('.shell').evaluate(el=>({bg:getComputedStyle(el).backgroundImage,art:getComputedStyle(el).getPropertyValue('--wall-art'),theme:document.documentElement.dataset.theme,className:el.className}))
 assert(painted.bg.includes(id),'wallpaper painted after picker closed '+JSON.stringify({id,...painted}))
 await w.evaluate(async id=>{const img=new Image();img.src='local-wall-'+id+'.webp';await img.decode()},id)
 await nextFrame()
}
async function styles(areas){
 return w.evaluate(areas=>{
  const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
  function rgba(css){c.clearRect(0,0,1,1);c.fillStyle=css;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data]}
  return Object.fromEntries(Object.entries(areas).map(([key,s])=>{
   const el=document.querySelector(s);if(!el)throw Error('Missing '+s)
   const r=el.getBoundingClientRect(),style=getComputedStyle(el)
   // Monaco can size the virtual text layer to 2^24 px. Sample its painted intersection.
   const clip=key==='monacoText' ? (el.closest('.monaco-scrollable-element')||el.closest('.codeSurface')).getBoundingClientRect() : r
   const x=Math.max(r.left,clip.left),y=Math.max(r.top,clip.top)
   return [key,{rect:[x,y,Math.min(r.right,clip.right)-x,Math.min(r.bottom,clip.bottom)-y],bg:rgba(style.backgroundColor),fg:rgba(style.color)}]
  }))
 },areas)
}
function lum(rgb){const v=rgb.slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return v[0]*.2126+v[1]*.7152+v[2]*.0722}
function contrast(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
async function sample(name,areas,ratios,requireContrast=false){
 if(areas.user)await w.locator('.history .user .bubble').hover()
 await nextFrame();await capture(e,w,'review/'+name)
 const {data:pixels,info}=await sharp(path.join(out,name+'.png')).removeAlpha().raw().toBuffer({resolveWithObject:true})
 const viewport=await w.evaluate(()=>[innerWidth,innerHeight]),scale=[info.width/viewport[0],info.height/viewport[1]]
 const styled=await styles(areas),result={}
 for(const [key,v] of Object.entries(styled)){
  const [x,y,width,height]=v.rect
  assert(width>0&&height>0&&x>=0&&y>=0&&y+height<=viewport[1]+1,key+' clipped '+v.rect)
  const count=new Map(),pad=key==='editor'?15:4
  for(let py=Math.ceil((y+pad)*scale[1]);py<Math.floor((y+height-pad)*scale[1]);py+=2)for(let px=Math.ceil((x+pad)*scale[0]);px<Math.floor((x+width-pad)*scale[0]);px+=2){
   const i=(py*info.width+px)*3;const code=pixels[i]*65536+pixels[i+1]*256+pixels[i+2];count.set(code,(count.get(code)||0)+1)
  }
  const code=[...count].sort((a,b)=>b[1]-a[1])[0][0],rgb=[code>>16,(code>>8)&255,code&255]
  const alpha=v.bg[3]/255,expected=(ratios[keyOf(key)]??0)/100
  assert(Math.abs(alpha-expected)<.015,key+' alpha '+alpha+' should be '+expected)
  const ratio=contrast(v.fg,rgb)
  result[key]={alpha:Number(alpha.toFixed(3)),rgb,fg:v.fg.slice(0,3),contrast:Number(ratio.toFixed(2))}
  if(requireContrast&&['user','messages','heading','list','quote','tools','userTools','run','status'].includes(key)){
    evidence.contrast.push({frame:name,key,ratio:result[key].contrast});assert(ratio>=4.5,name+' '+key+' contrast '+ratio)
  }
 }
 evidence.samples[name]=result;return result
}
function compare(a,b,keys){
 for(const key of keys){
  const x=evidence.samples[a][key].rgb,y=evidence.samples[b][key].rgb,delta=x.reduce((s,n,i)=>s+Math.abs(n-y[i]),0)/3
  evidence.pixels.push({frames:[a,b],key,delta:+delta.toFixed(2)})
  assert(delta>=5,key+' changed wallpaper but rendered pixels stayed '+x+' => '+y)
 }
}
const desired={left:56,right:76,cards:84,messages:83,user:72,tools:81,editor:73,terminal:79}
try{
 await start();await current('off');assert.deepEqual(await values(),surfaces)
 await gallery();assert(await w.locator('[data-opacity=wall]').isDisabled());await click('宫墙落雪');await current('plum')
 await close();await click('项目文件与改动');await w.locator('.filepanel').waitFor()
 await sample('chat-default-plum',chatAreas,surfaces,true);record('default opacity; default artwork')
 await gallery();await selectRange('wall',100);await close()
 for(const theme of ['light','dark']){
  await changeTheme(theme);await w.waitForFunction(t=>document.documentElement.dataset.theme===t&&getComputedStyle(document.documentElement).colorScheme===t,theme)
  for(const k of ['bright','dark']){await wallpaper(k);await sample('chat-'+theme+'-'+k,chatAreas,surfaces,true)}
  compare('chat-'+theme+'-bright','chat-'+theme+'-dark',Object.keys(chatAreas));record(theme+' theme, both wallpaper extremes')
 }
 await changeTheme('light');await gallery()
 for(const k of ['left','right','cards','user','messages','tools','editor','terminal']){
  const before=await values();await selectRange(k,desired[k]);const after=await values()
  assert.deepEqual(after,{...before,[k]:desired[k]});evidence.independence.push(k)
 }
 await close()
 for(const k of ['bright','dark']){await wallpaper(k);await sample('chat-adjusted-'+k,chatAreas,desired,true)}
 compare('chat-adjusted-bright','chat-adjusted-dark',Object.keys(chatAreas))
 record('eight independent sliders, live chat paint and text/toolbar contrast')
 await click('项目文件与改动');await click('代码模式')
 await w.locator('.codeTree button').filter({hasText:'sky.ts'}).click();await w.locator('.view-lines').waitFor()
 await click('终端菜单');await w.locator('.ideMenu').getByRole('button',{name:/新建终端/}).click()
 const screen=w.locator('.xterm-screen'),terminal=w.locator('.xterm-helper-textarea')
 await screen.waitFor();await terminal.waitFor({state:'attached'})
 for(const k of ['bright','dark']){await wallpaper(k);await sample('ide-'+k,ideAreas,desired)}
 compare('ide-bright','ide-dark',['editor','terminal','xterm','monacoText']);record('Monaco and xterm rendered wallpaper pixels')
 // Inspect the public Monaco API. Input, wheel events and focus are driven by Playwright.
 const editor=w.locator('.monaco-editor').first()
 const editorState=()=>w.evaluate(()=>{const v=window.techEditor.editor.getEditors()[0];return {top:v.getScrollTop(),focused:v.hasTextFocus(),value:v.getValue()}})
 await editor.locator('.view-lines').click({position:{x:80,y:28}})
 await w.keyboard.press('Control+Home');await w.keyboard.type('// FOCUS_OK')
 assert((await editorState()).value.startsWith('// FOCUS_OK'));assert((await editorState()).focused)
 const scrollPoint=await editor.locator('.monaco-scrollable-element').first().boundingBox()
 const x=Math.round(scrollPoint.x+Math.min(85,scrollPoint.width/2)),y=Math.round(scrollPoint.y+Math.min(70,scrollPoint.height/2))
 await w.mouse.move(x,y)
 const initialTop=(await editorState()).top
 for(let i=0;i<8&&(await editorState()).top-initialTop<70;i++){await w.mouse.wheel(0,360);await w.waitForTimeout(120)}
 const moved=(await editorState()).top-initialTop;assert(moved>=30,'Monaco wheel delta '+moved);evidence.editorWheelPixels=moved
 await w.keyboard.press('Control+s')
 for(let i=0;i<40&&!fs.readFileSync(path.join(project,'sky.ts'),'utf8').startsWith('// FOCUS_OK');i++)await w.waitForTimeout(100)
 assert(fs.readFileSync(path.join(project,'sky.ts'),'utf8').startsWith('// FOCUS_OK'));record('Monaco keyboard, wheel scrolling and saved file')
 await screen.click({position:{x:55,y:18}});assert(await terminal.evaluate(t=>t===document.activeElement))
 const cmd="1..90 | % { 'ROW-' + $_ }; Set-Content -NoNewline -LiteralPath './tty-proof.part' -Value 'PTY_OK'; Move-Item -LiteralPath './tty-proof.part' -Destination './tty-proof.txt'"
 await w.keyboard.type(cmd);await w.keyboard.press('Enter')
 const proof=path.join(project,'tty-proof.txt')
 for(let i=0;i<150&&!fs.existsSync(proof);i++)await new Promise(r=>setTimeout(r,100))
 assert(fs.existsSync(proof),'native terminal did not complete the marker');assert.equal(fs.readFileSync(proof,'utf8'),'PTY_OK')
 const rows=w.locator('.xterm-rows')
 await w.waitForFunction(()=>document.querySelector('.xterm-rows')?.textContent.includes('ROW-90'))
 await screen.hover()
 for(let i=0;i<18&&(await rows.textContent()).includes('ROW-90');i++){await w.mouse.wheel(0,-360);await w.waitForTimeout(70)}
 const middle=await rows.textContent();assert(middle.includes('ROW-')&&!middle.includes('ROW-90'),'terminal scrollback did not move')
 for(let i=0;i<22&&!(await rows.textContent()).includes('ROW-90');i++){await w.mouse.wheel(0,460);await w.waitForTimeout(70)}
 await w.waitForFunction(()=>document.querySelector('.xterm-rows')?.textContent.includes('ROW-90'))
 assert(await terminal.evaluate(t=>t===document.activeElement));record('native PTY round-trip, focus and scrollback')
 await capture(e,w,'review/ide-native-scroll')
 await click('结束此终端');await e.close();e=null;await start();await current('private')
 assert.deepEqual(await values(),desired);const pref=await urlState();assert.equal(pref.wallOpacity,100);assert.deepEqual(pref.wallSurface,desired)
 record('complete Electron process restart persisted all eight surfaces and wallpaper density')
 await gallery();await click('恢复默认');await w.waitForFunction(()=>document.documentElement.style.getPropertyValue('--left-opacity')==='60%');assert.deepEqual(await values(),surfaces)
 await close();await w.getByRole('button',{name:/^新对话\s*Ctrl N$/}).click()
 await w.locator('.start h1').waitFor()
 await gallery();await click('宫墙落雪');await close()
 const welcome=await styles({title:'.start h1',input:'.welcomeBox .composer'})
 for(const v of Object.values(welcome))assert(Math.abs(v.bg[3]/255-.8)<.015,'welcome card opacity')
 assert.equal(await w.evaluate(()=>document.documentElement.style.getPropertyValue('--wall-opacity')),'60%')
 await capture(e,w,'review/welcome-221')
 record('welcome title and composer on plum wallpaper at 80%')
 record('reset all surfaces and gallery sliders');assert.deepEqual(evidence.errors,[])
}finally{fs.writeFileSync(path.join(out,'surfaces.json'),JSON.stringify(evidence,null,2));if(e){await e.evaluate(({app})=>{setImmediate(()=>app.exit(0))}).catch(()=>{});await e.close().catch(()=>{})}}
