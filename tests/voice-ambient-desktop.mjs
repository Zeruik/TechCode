// Windows GUI test. Supply a synthetic WAV containing three brief taps followed
// by typing and a cough, never a conversation. No actual microphone or speaker.
// node tests/voice-ambient-desktop.mjs <mono-16k.wav> [--deny | --live] [--kit source-folder]
// For guest checks use --guest [--discard] with a synthetic short Chinese
// utterance in the first three seconds and silence up to at least 4 s.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import {_electron} from 'playwright-core'
import {Store} from '../src/store.mjs'
import {highlightsVersion} from '../src/release-info.mjs'
import {checkKit} from '../src/voice-package.mjs'

assert.equal(process.platform,'win32')
const file=fs.realpathSync.native(path.resolve(process.argv[2]))
const live=process.argv.includes('--live'),deny=process.argv.includes('--deny')
const guest=process.argv.includes('--guest'),discard=process.argv.includes('--discard')
assert.ok(!guest||!live)
assert.ok(!file.includes('%')&&/\.wav$/i.test(file)&&fs.statSync(file).size<32000*60)
const pcm=fs.readFileSync(file)
assert.equal(pcm.toString('ascii',0,4),'RIFF')
assert.equal(pcm.toString('ascii',8,12),'WAVE')
assert.equal(pcm.readUInt16LE(22),1)
assert.equal(pcm.readUInt32LE(24),16000)
assert.equal(pcm.readUInt16LE(34),16)
const duration=(pcm.length-44)/32
assert.ok(duration>=4000)
fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync.native(fs.mkdtempSync('qa/voice-ambient-'))
const project=path.join(base,'Project'),data=path.join(base,'TechCode')
console.log(path.basename(base),guest?'guest':live?'continuous':'sampling',duration,createHash('sha256').update(pcm).digest('hex'))
fs.mkdirSync(project)
const requests=[]
const service=http.createServer((req,res)=>{
  requests.push([req.method,req.url?.split('?')[0]])
  res.writeHead(404)
  res.end()
})
await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve))
let app,w
const errors=[]
try{
  const store=new Store(data,project)
  store.change({autoModels:false,autoTitles:false,language:'zh-CN',seenHighlights:highlightsVersion,access:'read'})
  const model='qa-mobile:1b'
  store.select('local',model,{kind:'ollama',model,context:4096,url:'http://127.0.0.1:'+service.address().port})
  store.ledger?.close()
  const kit=process.argv.indexOf('--kit')
  if(kit>0){
    const folder=path.join(data,'sherpa-onnx-zipformer-ctc-zh-int8-2025-07-03')
    fs.mkdirSync(folder)
    for(const item of ['tokens.txt','model.int8.onnx'])fs.copyFileSync(path.join(process.argv[kit+1],item),path.join(folder,item),fs.constants.COPYFILE_EXCL)
    assert.ok(await checkKit(data,new AbortController().signal))
  }
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|windir|path|comspec|TEMP|TMP|ProgramData|ProgramFiles|PATHEXT|SystemDrive)$/i.test(k)))
  Object.assign(env,{HOME:base,USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'})
  const input=file+'%noloop'
  const candidate=process.argv.indexOf('--candidate')
  const executablePath=candidate>0?fs.realpathSync.native(process.argv[candidate+1]):undefined
  if(executablePath){
    const archive=path.join(path.dirname(executablePath),'resources','app.asar')
    console.log('app.asar',createHash('sha256').update(fs.readFileSync(archive)).digest('hex'))
  }
  app=await _electron.launch({executablePath,args:[...(executablePath?[]:[path.resolve('build/app')]),'--start-hidden','--mute-audio','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+input],env})
  if(executablePath)assert.equal(await app.evaluate(({app})=>app.getVersion()),highlightsVersion)
  assert.ok(await app.evaluate(({app:{commandLine:c}},value)=>c.hasSwitch('mute-audio')&&c.hasSwitch('use-fake-device-for-media-stream')&&c.getSwitchValue('use-file-for-fake-audio-capture')===value,input))
  w=await app.firstWindow()
  w.on('pageerror',e=>errors.push(e.message))
  w.setDefaultTimeout(10000)
  const win=await app.browserWindow(w)
  await win.evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(986,745);x.show();x.focus()})
  await w.emulateMedia({reducedMotion:'reduce'})
  await w.locator('.composer textarea').waitFor()
  const init=async()=>(await w.evaluate(()=>window.desktop.call('init'))).value
  const first=await init()
  assert.equal(first.dir,data)
  assert.ok(await win.evaluate(x=>x.isFocused()))
  await w.evaluate(()=>{
    const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    window.testTracks=[]
    navigator.mediaDevices.getUserMedia=async opts=>{
      const result=await capture(opts)
      window.testTracks.push(...result.getTracks())
      return result
    }
  })
  const room=w.locator('.voiceRoom')
  const button=(name,scope=room)=>scope.getByRole('button',{name,exact:true})
  await button('通话',w).click()
  const ambient=room.getByRole('checkbox',{name:'环境声提示',exact:true})
  const trace=room.locator('.roomTrace')
  const sample=button('测 3 秒环境声')
  const rows=trace.locator('div')
  const take=async name=>w.screenshot({path:path.join(base,name+'.png')})
  assert.equal(await ambient.isChecked(),false)
  assert.equal(await w.evaluate(()=>testTracks.length),0)
  if(deny){
    // Simulate denial at the media boundary, without changing OS permissions.
    await w.evaluate(()=>{
      window.testDenied=0
      navigator.mediaDevices.getUserMedia=async()=>{
        ++window.testDenied
        throw new DOMException('Private label 73','NotAllowedError')
      }
    })
    await ambient.check()
    await sample.click()
    await room.getByText('没有麦克风权限。请检查系统隐私设置，再试一次。',{exact:true}).waitFor()
    assert.doesNotMatch(await room.innerText(),/Private label/)
    assert.equal(await trace.count(),0)
    await take('declined')
    await ambient.uncheck()
    await button('挂断').click()
    await room.waitFor({state:'detached'})
    assert.equal(await w.evaluate(()=>testDenied),1)
  }else if(guest){
    // A single expressly designated guest contribution must never become a
    // question or tool invocation. A correction invalidates the earlier check.
    const toggle=room.getByRole('checkbox',{name:'对方已同意，下段记他人发言',exact:true})
    await toggle.check()
    assert.equal(await button('开始连续通话').count(),0)
    assert.equal(await button('连续听写').count(),0)
    const hold=button('按住说')
    await hold.focus()
    await w.keyboard.down(' ')
    try{
      await room.locator('.roomPress[aria-pressed="true"]').waitFor()
      await w.waitForTimeout(3150)
    }finally{await w.keyboard.up(' ')}
    const ack=room.getByRole('checkbox',{name:'对方同意，仅留匿名要点',exact:true})
    await ack.waitFor()
    const note=button('记为要点'),box=room.locator('.roomInput textarea')
    const original=await box.inputValue()
    assert.ok(original.length>0)
    const charCount=original.length
    assert.ok(!await ack.isChecked()&&await note.isDisabled())
    assert.equal(await button('确认提问').count(),0)
    await ack.check()
    assert.ok(await note.isEnabled())
    await box.fill('观察笔记 42')
    assert.ok(!await ack.isChecked()&&await note.isDisabled())
    await ack.check()
    assert.equal(await button('确认提问').count(),0)
    await note.click()
    const line=room.locator('.roomFeed article').first()
    const check=line.locator('input[type=checkbox]')
    await line.waitFor()
    assert.ok((await line.innerText()).includes('其他发言'))
    assert.ok(!await check.isChecked())
    assert.equal(await toggle.isChecked(),false)
    if(!discard)await check.check()
    await take('guest')
    await button('挂断').click()
    const summary=room.locator('.roomEnd textarea')
    assert.equal(await summary.inputValue(),discard?'':'[其他发言] 观察笔记 42')
    await take('summary')
    await button(discard?'丢弃':'存入本对话草稿').click()
    await room.waitFor({state:'detached'})
    const draft=await w.locator('.composer textarea').first().inputValue()
    if(discard)assert.equal(draft,'')
    else assert.match(draft,/\[其他发言\] 观察笔记 42/u)
    assert.ok(!draft.includes(original))
    console.log({charCount,selected:!discard,draftLength:draft.length})
  }else{
    if(live){
      if(kit>0){
        await button('启用中文复核').click()
        await room.getByText('中文复核已就绪',{exact:true}).waitFor({timeout:45000})
      }
      await button('开始连续通话').click()
      await room.locator('.roomLive [data-on=true]').waitFor()
      assert.equal(await ambient.isChecked(),false)
    }
    await ambient.check()
    if(!live)await sample.click()
    const start=Date.now()
    await trace.locator('summary').click()
    await rows.first().waitFor({timeout:8700})
    console.log('first indication',Date.now()-start,'ms')
    if(live)await w.waitForTimeout(Math.max(0,duration+1200-(Date.now()-start)))
    assert.ok(await rows.count()>=2)
    console.log('visible',await rows.allInnerTexts())
    await take('environment')
    if(live){
      await button('静音').click()
      await button('解除静音').waitFor()
    }else{
      assert.equal(await room.locator('.roomInput textarea').inputValue(),'')
      await ambient.uncheck()
    }
    await trace.waitFor({state:'detached'})
    assert.equal(await room.locator('.roomFeed article').count(),0)
    await button('挂断').click()
    await room.waitFor({state:'detached'})
  }
  const ended=await w.evaluate(()=>testTracks.map(t=>t.readyState))
  assert.deepEqual(ended,deny?[]:['ended'])
  assert.equal((await init()).current?.id,first.current?.id)
  assert.deepEqual(requests.filter(([method])=>method!=='GET'),[])
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({ended,requests,errors}))
} catch(e){
  if(w)await w.screenshot({path:path.join(base,'failed.png'),timeout:3000}).catch(()=>{})
  console.log(JSON.stringify({requests,errors}))
  throw e
} finally{
  try{await app?.close()}finally{service.closeAllConnections();service.close()}
}
