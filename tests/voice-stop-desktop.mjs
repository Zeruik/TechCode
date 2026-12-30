// Hidden Electron renderer, real VoiceRoom and synthetic host. No capture or provider.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {_electron} from 'playwright-core'

fs.mkdirSync('qa',{recursive:true})
const root=fs.mkdtempSync(path.resolve('qa/voice-stop-'))
fs.writeFileSync(path.join(root,'main.cjs'),`
  const {app,BrowserWindow,session}=require('electron')
  app.setPath('userData',__dirname)
  app.whenReady().then(()=>{
    session.defaultSession.setPermissionRequestHandler((_wc,_p,cb)=>cb(false))
    session.defaultSession.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('file:')}))
    const w=new BrowserWindow({width:860,height:700,show:false,webPreferences:{backgroundThrottling:false}})
    w.loadFile(__dirname+'/room.html')
  })
`)
fs.writeFileSync(path.join(root,'room.html'),'<meta charset="utf-8"><link rel="stylesheet" href="room.css"><div id="root"></div><script>window.desktop={listen:()=>()=>{}}</script><script src="room.js"></script>')
await build({bundle:true,jsx:'automatic',outfile:path.join(root,'room.js'),stdin:{resolveDir:process.cwd(),loader:'jsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {VoiceRoom} from './src/voice-room.jsx'
  window.calls=[]
  window.desktop={listen:()=>()=>{},call:async(op,data)=>{
    if(op==='voiceRoom'&&data.kind==='open')return {value:{key:'local'}}
    if(op==='voiceRoom'&&data.kind==='end')return {value:true}
    calls.push(data)
    if(data.kind==='stopTask')await new Promise(resolve=>window.ack=resolve)
    return {value:true}
  }}
  const app=createRoot(document.getElementById('root'))
  window.renderRoom=(os,id)=>app.render(<VoiceRoom key={os} locked={!!id} close={()=>{}} add={()=>{}}
    s={{os,language:'zh-CN',chat:'c',project:'p',current:{title:'Synthetic',turns:id?[{id}]:[]}}}/>)
`}})
const app=await _electron.launch({args:[path.join(root,'main.cjs'),'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
  env:{...process.env,APPDATA:root,LOCALAPPDATA:root,USERPROFILE:root,HOME:root}})
try{
  const w=await app.firstWindow()
  w.setDefaultTimeout(5000)
  w.on('pageerror',e=>console.error(e.message))
  assert.equal(await (await app.browserWindow(w)).evaluate(win=>win.isVisible()),false)
  await w.waitForFunction(()=>typeof window.renderRoom==='function')
  const baseline=process.argv.includes('--baseline')
  for(const os of ['Windows','Linux','macOS']){
    await w.evaluate(os=>{window.calls=[];renderRoom(os,os+'-turn')},os)
    const stop=w.getByRole('button',{name:'停止任务',exact:true})
    await stop.click()
    if(baseline){
      assert.deepEqual(await w.evaluate(()=>calls),[])
      await w.getByRole('button',{name:'确认停止任务',exact:true}).click()
    }else assert.equal(await stop.isDisabled(),true)
    assert.deepEqual(await w.evaluate(()=>calls),[{kind:'stopTask',key:'local',confirmed:true,turn:os+'-turn'}])
    await w.evaluate(os=>{ack();renderRoom(os,null)},os)
    await stop.waitFor({state:'detached'})
    console.log(os,'renderer fixture clicks',baseline?2:1)
  }
}finally{await app.close()}
