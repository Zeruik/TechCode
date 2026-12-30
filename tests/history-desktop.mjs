import {createRun,advanceRun} from '../src/run-state.mjs'
import {capture} from './capture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {_electron} from 'playwright-core'

// Use only a throwaway app copy. Do not point at an installed profile.
const dev=process.argv.includes('--dev')
const base=fs.realpathSync(fs.mkdtempSync(path.resolve('qa/offline-ui-')))
const data=path.join(base,'Data')
const target=path.join(base,'build','app','desktop')
const executablePath=dev?path.resolve('node_modules/electron/dist/electron.exe'):path.join(base,'TechCode.exe')
if(dev)fs.cpSync('build/app',target,{recursive:true})
else{
  assert(!fs.existsSync('out/TechCode/Data'))
  fs.cpSync('out/TechCode',base,{recursive:true})
}
fs.mkdirSync(data)
fs.writeFileSync(path.join(data,'.techcode-data'),'TechCode\n')
const before=new Map()
const save=(p,value)=>{
  const v=JSON.stringify(value)
  before.set(p,v);fs.writeFileSync(p,v)
}
save(path.join(data,'preferences.json'),{autoModels:true,autoTitles:true,language:'zh-CN'})
const ids=[]
for(const [i,title] of ['年度报告 · 交付核对','海报文案 · 存档'].entries()){
  const id=randomUUID(),folder=path.join(data,'chats',id)
  ids.push(id)
  fs.mkdirSync(folder,{recursive:true})
  const t={id:randomUUID(),prompt:i?'找回原来的标题':'整理两份报告，保留原稿。',at:1,model:'Qwen',status:i?'done':'running',
    items:[{kind:'text',content:i?'海报 · 城市漫步':'已整理第一份报告。第二份还没有收到最终回执。'}]}
  if(!i){
    createRun(t);advanceRun(t,'start','request',2)
    t.items.push({kind:'tool',id:'first',summary:'年度报告.md',tool:'Write',done:true},
      {kind:'tool',id:'second',tool:'mcp__fixture',unconfirmed:true,done:true})
    t.artifacts=[{callId:'first',file:'年度报告.md',verified:true,sha256:'a'.repeat(64),bytes:800}]
  }
  save(path.join(folder,'chat.json'),{id,title,project:'demo',archived:i,turns:[t],updated:10-i})
}
for(let pass=0;pass<2;pass++){
  const app=await _electron.launch({executablePath,args:[...(dev?[target]:[]),'--offline-history','--force-device-scale-factor='+[1,1.25][pass]],
    env:{...process.env,USERPROFILE:base,HOME:base,APPDATA:base,LOCALAPPDATA:base},timeout:18000})
  try{
    const w=await app.firstWindow({timeout:12000})
    w.setDefaultTimeout(8000)
    const bad=[]
    w.on('pageerror',e=>bad.push(e.message))
    w.on('request',r=>{if(!r.url().startsWith('file:'))bad.push('unexpected request')})
    console.log('loaded',await w.title())
    await w.emulateMedia({colorScheme:pass?'dark':'light',reducedMotion:'reduce'})
    await (await app.browserWindow(w)).evaluate((b,i)=>{b.webContents.setBackgroundThrottling(false);b.setContentSize(i?760:960,i?540:620)},pass)
    await w.locator('select').selectOption(ids[0])
    await w.locator('.executionReceipt > summary').click()
    await w.locator('.workMap > summary').click()
    const txt=await w.locator('main').innerText()
    assert.match(txt,/年度报告.md/)
    assert.match(txt,/结果待核对 1/)
    assert.match(txt,/已验证 1/)
    assert.match(await w.locator('.workMap summary').innerText(),/历史快照/)
    assert.equal(await w.locator('textarea').count(),0)
    assert.equal(await w.locator('main').evaluate(e=>e.scrollWidth-e.clientWidth),0)
    for(const op of ['check','refresh','send','auto','timer','approve','init']){
      const blocked=await w.evaluate(async op=>!!(await window.desktop.call(op,{id:'local'})).error,op)
      assert.ok(blocked,op)
    }
    await capture(app,w,'review-mode-'+pass)
    await w.locator('select').selectOption(ids[1])
    await w.getByText('海报 · 城市漫步',{exact:true}).waitFor()
    assert.equal(await w.locator('.workMap').count(),0)
    assert.deepEqual(bad,[])
    console.log('pass',pass,'reads, denial, evidence and switching OK')
  }finally{await app.close()}
  for(const [file,v] of before)assert.equal(fs.readFileSync(file,'utf8'),v)
}
console.log('reopen OK, synthetic history bytes unchanged')
