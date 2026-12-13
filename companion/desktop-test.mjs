import {Miniflare} from 'miniflare'
import jsqr from 'jsqr'
import {chromium,webkit,devices,_electron} from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import {Store} from '../src/store.mjs'
import sharp from 'sharp'
import assert from 'node:assert/strict'
const ios=process.env.PHONE_ENGINE==='webkit',route=process.env.PAIR_VIA||'camera'
assert(['camera','image','paste'].includes(route))
const label=(ios?'webkit':'chromium')+'-'+route
let mf
const options={modules:true,scriptPath:process.env.COMPLETE_BUNDLE?'companion/.cloudflare/output/v1/workers/default/bundle/index.js':'build/companion/worker.mjs',compatibilityDate:'2026-05-01',durableObjects:{LINKS:{className:'Link',useSQLite:true}},host:'127.0.0.1'}
fs.mkdirSync('qa',{recursive:true})
const dir=fs.mkdtempSync(path.resolve('qa/pair290-')),project=path.join(dir,'Project'),data=path.join(dir,'TechCode')
fs.mkdirSync(project)
const store=new Store(data,project)
store.change({autoModels:false,autoTitles:false,mode:'review',theme:'light'})
const model='qwen3.5:4b'
store.select('local',model,{kind:'ollama',url:'http://127.0.0.1:11434',model,context:16384})
store.change({access:'ask',mode:'review'})
fs.writeFileSync(path.join(data,'update-state.json'),'{"auto":false,"autoDownload":false,"idleInstall":false}')
const seed=text=>{const c=store.begin(text,[],{localService:store.prefs.localService,model,effort:'none'});const t=c.turns[0];t.status='done';t.items=[{kind:'text',content:'**已收到** <img src=/never.png>，请核实文件。'}];store.save(c);return c.id}
seed('不共享的其他项目')
const root=path.join(dir,'接力 测试');fs.mkdirSync(root);store.project(root)
const a=seed('手机对话甲');store.project(root);const b=seed('桌面对话乙')
let app,browser,w,phone
try{

 app=await _electron.launch({executablePath:path.resolve(process.argv[2]||'node_modules/electron/dist/electron.exe'),args:process.argv[2]?['--start-hidden']:['build/app','--start-hidden'],env:{...process.env,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1',LOCALAPPDATA:dir,USERPROFILE:dir}})
 w=await app.firstWindow()
 await (await app.browserWindow(w)).evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(1250,870)})
 w.on('pageerror',e=>console.log(e.message.slice(0,140)))
 w.setDefaultTimeout(10000)
 const click=(win,name)=>win.getByRole('button',{name,exact:true}).last().click()
 const state=()=>w.evaluate(async()=> (await window.desktop.call('init')).value)
 const link=()=>w.evaluate(async()=> (await window.desktop.call('mobileStatus')).value)
 await click(w,'设置');await click(w,'关联账号')
 await click(w,'查看部署用电脑公钥')
 const id=await w.locator('[data-service="companion"] code').innerText()
 mf=new Miniflare({...options,bindings:{HOST_PUBLIC_ID:id}})
 const origin=(await mf.ready).origin
 const denied=await mf.dispatchFetch(origin+'/link',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'host.'+'0'.repeat(64)+'.'+(Date.now()+60000)+'.'+'A'.repeat(86)}})
 assert.equal(denied.status,403)
 console.log('forged room denied')
 await w.getByLabel('中继地址').fill(origin)
 await w.getByLabel(/允许使用本地模型/).check()
 await click(w,'生成配对码')
 console.log('pairing', (await link())?.state)
 await w.locator('[data-service="companion"] svg[viewBox]:not(.lucide)').last().waitFor()
 const svg=(await link()).qr
 const image=await sharp(Buffer.from(svg)).resize(600,600).ensureAlpha().raw().toBuffer()
 const code=jsqr(new Uint8ClampedArray(image),600,600)
 assert(code?.data.startsWith(origin))
 browser=ios?await webkit.launch():await chromium.launch({channel:'msedge',headless:true})
 phone=await browser.newPage({...devices[ios?'iPhone 13':'Pixel 7'],deviceScaleFactor:1})
 console.log('mobile regression',label)
 phone.setDefaultTimeout(12000)
 phone.on('pageerror',e=>console.log(e.message.slice(0,130)))
 await phone.addInitScript(()=>{window.WebSocket=class extends WebSocket{constructor(...args){super(...args);window.socket=this}}})
 await phone.goto(route==='camera'?code.data:origin)
 if(route==='image'){
   const buffer=await sharp(Buffer.from(svg)).resize(740,740).png().toBuffer()
   await phone.locator('#photo').setInputFiles({name:'pair.png',mimeType:'image/png',buffer})
 }else if(route==='paste'){
   await phone.locator('#paste').click()
   await phone.locator('#pairLink').fill(code.data)
   await phone.locator('#pairConfirm').click()
 }
 await w.getByText('数字一致，允许连接').waitFor()
 assert.equal((await link()).code,await phone.locator('#code').textContent())
 assert.equal(await phone.evaluate(()=>location.hash),'')
 assert.equal(await phone.locator('#pairLink').inputValue(),'')
 assert(!((await phone.locator('body').innerText()).includes('手机对话甲')))
 await click(w,'数字一致，允许连接')
 await phone.getByText('手机对话甲').click()
 await phone.locator('article .answer b').filter({hasText:'已收到'}).first().waitFor()
 assert.equal(await phone.locator('article .answer img').count(),0)
 assert((await phone.locator('article .answer').first().textContent()).includes('<img src=/never.png>'))
 assert(!(await phone.locator('body').innerText()).includes('不共享的其他项目'))
 await phone.locator('#modelPicker').click()
 assert.equal(await phone.locator('#providerSelect').inputValue(),'local')
 assert.equal(await phone.locator('#modelSelect').inputValue(),model)
 assert.equal(await phone.locator('#providerSelect option').count(),1)
 const strength=ios?'enabled':'none'
 await phone.locator('#effortOptions button[data-level="'+strength+'"]').click()
 await phone.locator('#modelApply').click()
 console.log('selected local model and effort',strength)
 await phone.locator('textarea').fill('只回复 接力已成功 不要做其他操作。')
 await click(phone,'发送')
 console.log('paired and submitted')
 await phone.locator('article pre').filter({hasText:'接力已成功'}).last().waitFor({timeout:90000})
 assert.equal((await state()).chat,b)
 assert.equal(store.get(a).turns.length,2)
 assert.equal(store.get(a).turns.at(-1).model,model)
 assert.equal(store.get(a).turns.at(-1).effort,strength)
 assert.equal(store.get(a).turns.at(-1).localService.context,16384)
 console.log('Qwen replied; desktop focus unchanged')
 await phone.locator('textarea').fill('使用 Write 工具在当前项目新建文件 handoff.txt，内容只写接力文件724。只创建此文件。')
 await click(phone,'发送')
 await phone.getByText('允许一次',{exact:true}).waitFor({timeout:60000})
 const file=path.join(root,'handoff.txt')
 assert(!fs.existsSync(file))
 await phone.screenshot({path:'qa/290-approval-'+label+'.png'})
 await click(phone,'允许一次')
 await phone.getByText('查看 · handoff.txt',{exact:true}).click({timeout:60000})
 await phone.locator('article pre').filter({hasText:/^接力文件724\s*$/}).last().waitFor()
 assert.equal(fs.readFileSync(file,'utf8').trim(),'接力文件724')
 console.log('approved, bytes verified')
 const sockets=[]
 phone.on('websocket',s=>s.on('framereceived',()=>sockets.push(Date.now())))
 await phone.context().setOffline(true)
 await phone.evaluate(()=>window.socket.close())
 await phone.getByText('离线',{exact:true}).waitFor()
 await phone.waitForTimeout(Number(process.env.OFFLINE_MS||3000))
 assert.equal(sockets.length,0)
 const reconnect=Date.now()
 await phone.context().setOffline(false)
 await phone.getByText('已连接',{exact:true}).waitFor({timeout:24000})
 await phone.getByText('查看 · handoff.txt',{exact:true}).waitFor()
 await phone.getByText('查看 · handoff.txt',{exact:true}).click()
 await phone.locator('article pre').filter({hasText:/^接力文件724\s*$/}).last().waitFor()
 console.log('offline ms',Number(process.env.OFFLINE_MS||3000),'reconnect to verified preview ms',Date.now()-reconnect)
 await phone.screenshot({path:'qa/290-mobile-'+label+'.png'})
 await click(w,'断开并撤销')
 assert.equal((await link()).state,'off')
 await phone.getByText('离线',{exact:true}).waitFor({timeout:17000})
 assert(!(await phone.locator('body').innerText()).includes('接力文件724'))
 assert.equal(store.get(a).turns.length,3)
 assert.equal(store.get(b).turns.length,1)
 assert.equal((await state()).chat,b)
 console.log('revoked')
}catch(e){
 console.log(e.message.slice(0,350).replace(/#phone\.[^\s]+/g,'#'))
 if(phone&&!phone.isClosed())console.log((await phone.locator('body').innerText()).slice(-280).replace(/\d{6}/g,'***'))
 if(w&&!w.isClosed())console.log((await w.locator('body').innerText()).slice(-260).replace(/\d{6}/g,'***'))
 process.exitCode=1
}finally{await browser?.close();await app?.close();await mf?.dispose()}
