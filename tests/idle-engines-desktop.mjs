// Windows optional engine life cycle. Requires the reviewed verifier files
// already on disk. This test never enables the microphone or downloads a model.
// node tests/idle-engines-desktop.mjs <kit> [out/TechCode/TechCode.exe 3.2.0]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {_electron} from 'playwright-core'
import {zipSync,strToU8} from 'fflate'
import {Store} from '../src/store.mjs'
import {checkKit} from '../src/voice-package.mjs'

assert.equal(process.platform,'win32')
const [kit,bin,version=JSON.parse(fs.readFileSync('package.json','utf8')).version]=process.argv.slice(2)
const executablePath=bin?fs.realpathSync.native(bin):undefined
const asar=bin?createHash('sha256').update(fs.readFileSync(path.resolve(path.dirname(executablePath),'resources/app.asar'))).digest('hex'):'dev'
fs.mkdirSync('qa',{recursive:true})
const base=fs.realpathSync.native(fs.mkdtempSync('qa/idle-engines-'))
const project=path.join(base,'Project'),data=path.join(base,'TechCode')
fs.mkdirSync(project)
const store=new Store(data,project)
store.change({autoModels:false,autoTitles:false,seenHighlights:version,language:'zh-CN'})
const model='qa-local:1b'
store.select('local',model,{kind:'ollama',model,context:4096,url:'http://127.0.0.1:1'})
store.ledger?.close()
const folder=path.join(data,'sherpa-onnx-zipformer-ctc-zh-int8-2025-07-03')
fs.mkdirSync(folder)
for(const item of ['tokens.txt','model.int8.onnx'])fs.copyFileSync(path.join(kit,item),path.join(folder,item),fs.constants.COPYFILE_EXCL)
assert.ok(await checkKit(data,new AbortController().signal))
const filename='Forest.docx',text='Observation: 143'
fs.writeFileSync(path.join(project,filename),zipSync({'word/document.xml':strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'+text+'</w:t></w:r></w:p></w:body></w:document>')}))
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|windir|path|comspec|TEMP|TMP|ProgramData|ProgramFiles|PATHEXT|SystemDrive)$/i.test(k)))
Object.assign(env,{HOME:base,USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'})
const metrics=[],workers=[],errors=[],started=Date.now(),elapsed=()=>Date.now()-started
console.log(path.basename(base),version,asar)
const app=await _electron.launch({executablePath,args:[...(bin?[]:[path.resolve('build/app')]),'--start-hidden','--mute-audio','--use-fake-device-for-media-stream'],env})
const pid=await app.evaluate(()=>process.pid)
console.log("host matches launcher",pid===app.process().pid)
assert.equal(Number.isSafeInteger(pid),true)
const children=()=>{
  // Read only the disposable application's direct host helpers. Never capture
  // command lines, window titles, account info or data from other processes.
  const script="$ErrorActionPreference='Stop';@(Get-CimInstance Win32_Process -Filter 'ParentProcessId="+pid+"' | Where-Object Name -eq 'powershell.exe' | ForEach-Object { [int]$_.ProcessId })"
  return String(execFileSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:12000})).trim().split(/\s+/).filter(Boolean).map(Number)
}
const alive=id=>{try{process.kill(id,0);return true}catch(e){if(e.code==='ESRCH')return false;throw e}}
const delay=n=>new Promise(resolve=>setTimeout(resolve,n))
async function until(check){
  const deadline=Date.now()+6500
  while(!check()&&Date.now()<deadline)await delay(65)
  assert.ok(check())
}
let page
try{
  assert.ok(await app.evaluate(({app},[dir,packed,v])=>app.getPath('userData')===dir&&app.isPackaged===packed&&app.getVersion()===v,[data,!!bin,version]))
  page=await app.firstWindow()
  page.setDefaultTimeout(12000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('worker',worker=>{
    const row={file:path.posix.basename(new URL(worker.url()).pathname),started:elapsed()}
    workers.push(row)
    worker.on('close',()=>row.ended=elapsed())
  })
  const win=await app.browserWindow(page)
  await win.evaluate(x=>{x.webContents.setBackgroundThrottling(false);x.setSize(1080,760);x.showInactive()})
  const composer=page.locator('.composer'),input=composer.locator('textarea').first()
  const button=name=>page.getByRole('button',{name,exact:true})
  const met=async(name,extra={})=>{
    const group=await app.evaluate(({app})=>app.getAppMetrics().map(({type,memory})=>[type,memory.privateBytes,memory.workingSetSize]))
    const mb=Math.round(group.reduce((n,x)=>n+x[1],0)/1024)
    metrics.push({name,at:elapsed(),electronPrivateMiB:mb,group,...extra})
    console.log(name,mb,extra)
  }
  await input.waitFor()
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.evaluate(()=>{
    window.captureAttempts=0
    navigator.mediaDevices.getUserMedia=()=>{window.captureAttempts++;throw Error('Preview must not use audio')}
  })
  await delay(1600)
  const dormant=await page.evaluate(()=>performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname.split('/').at(-1)).filter(p=>/^(?:worker-(?:voice|office|pdf|ts|editor|css|json|html)|monaco|pdf)\.js$/.test(p)))
  assert.deepEqual(dormant,[])
  assert.deepEqual(children(),[])
  assert.equal(page.workers().length,0)
  assert.equal(workers.length,0)
  await met('ready',{dormant})
  await input.fill('Keep my draft')
  const opened=new Set()
  for(let pass=1;pass<=2;pass++){
    const label='pass'+pass
    await composer.locator('input[type=file]').setInputFiles([path.join(project,filename)])
    await button(filename).click()
    assert.ok((await page.locator('.mediaDialog pre').innerText()).includes(text))
    await met(label+'/document')
    await page.keyboard.press('Escape')
    await button('移除 '+filename).click()
    await until(()=>workers.length===pass&&workers.every(w=>w.ended&&w.file==='worker-office.js'))
    await met(label+'/document-closed')
    await button('通话').click()
    await button('启用中文复核').waitFor()
    assert.deepEqual(children(),[])
    await met(label+'/voice-ready')
    await button('启用中文复核').click()
    await page.getByText('中文复核已就绪',{exact:true}).waitFor({timeout:45000})
    const pids=children()
    assert.equal(pids.length,1)
    const [id]=pids
    assert.ok(alive(id))
    opened.add(id)
    const kb=Number(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','[math]::Round((Get-Process -Id '+id+').PrivateMemorySize64/1024)'],{windowsHide:true,timeout:7000}).toString().trim())
    assert.ok(kb>0)
    await met(label+'/voice-enabled',{helperPrivateMiB:Math.round(kb/1024)})
    const before=elapsed()
    if(pass===1){
      await button('关闭复核').click()
      await button('启用中文复核').waitFor()
    }
    await button('挂断').click()
    await page.locator('.voiceRoom').waitFor({state:'detached'})
    await until(()=>!alive(id))
    await met(label+'/voice-closed',{releaseMs:elapsed()-before})
    assert.deepEqual(children(),[])
    assert.equal(await input.inputValue(),'Keep my draft')
  }
  assert.equal(opened.size,2)
  assert.equal(await page.evaluate(()=>window.captureAttempts),0)
  assert.deepEqual(errors,[])
  await delay(1800)
  await met('settled')
  await input.fill('')
  console.log(JSON.stringify({workers,errors,attempts:0}))
}catch(e){
  await page?.screenshot({path:path.join(base,'failed.png'),timeout:3000}).catch(()=>{})
  throw e
}finally{
  fs.writeFileSync(path.join(base,'engines.json'),JSON.stringify({version,asar,metrics,workers,errors},null,2))
  await app.close()
}
