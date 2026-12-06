// Reproducible editor workload, no network API, paid model or user data.
// node tests/memory-desktop.mjs <executable> [--dev <bundle>] [--reference] [--runs 3] [--output report.json]
import { _electron } from 'playwright-core'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Store} from '../src/store.mjs'

const arg=key=>process.argv.includes(key)?process.argv[process.argv.indexOf(key)+1]:undefined
const exe=path.resolve(process.argv[2]),bundle=arg('--dev'),reference=process.argv.includes('--reference')
const runs=Number(arg('--runs')||1),output=arg('--output')
assert(Number.isInteger(runs)&&runs>0&&runs<=10)
const median=n=>n.sort((a,b)=>a-b)[Math.floor(n.length/2)]
const round=v=>v==null?null:+v.toFixed(1)
const checksum=file=>fs.existsSync(file)?createHash('sha256').update(fs.readFileSync(file)).digest('hex'):undefined
const report={os:[os.platform(),os.release(),os.arch()],time:new Date().toISOString(),mode:bundle?'development':'packaged',
  sha256:checksum(bundle?path.join(bundle,'monaco.js'):path.join(path.dirname(exe),'resources/app.asar')),runs:[]}
fs.mkdirSync('qa',{recursive:true})
for(let n=0;n<runs;n++)await run()
for(const stage of report.runs[0].map(r=>r.stage)){
  const rows=report.runs.map(rr=>rr.find(r=>r.stage===stage))
  console.log(stage,'workingSet',round(median(rows.map(r=>r.workingSetMiB))),'privateBytes',round(median(rows.map(r=>r.privateMiB))),'MiB')
}
if(output)fs.writeFileSync(output,JSON.stringify(report,null,2))
async function run(){
  const base=fs.realpathSync(fs.mkdtempSync('qa/memcheck-')),project=path.join(base,'Synthetic')
  const name='sample.ts',text='const size: string = 23\nconsole.log(size)\n',file=path.join(project,name)
  fs.mkdirSync(project);fs.writeFileSync(file,text)
  new Store(path.join(base,'TechCode'),project).change({autoModels:false,autoTitles:false,theme:'dark'})
  const app=await _electron.launch({executablePath:exe,args:[...(bundle?[path.resolve(bundle)]:[]),'--start-hidden'],
    env:{...process.env,LOCALAPPDATA:base,TECHCODE_TEST:'1',TECHCODE_TEST_PROJECTS:'1'}})
  const w=await app.firstWindow(),errors=[],data=[]
  w.on('pageerror',e=>errors.push(e.message));w.setDefaultTimeout(18000)
  report.version=await app.evaluate(({app})=>app.getVersion())
  report.runs.push(data)
  try{
    await (await app.browserWindow(w)).evaluate(win=>{win.setSize(1280,800);win.webContents.setBackgroundThrottling(false)})
    const btn=name=>w.getByRole('button',{name,exact:true})
    await btn('代码模式').waitFor()
    assert.equal((await w.evaluate(()=>window.desktop.call('init'))).value.project,project)
    async function measure(stage,wait=2000){
      await w.waitForTimeout(wait)
      const samples=[]
      for(let i=0;i<5;i++){
        const rows=await app.evaluate(({app})=>app.getAppMetrics().map(({type,memory})=>({
          type,ws:memory.workingSetSize/1024,priv:memory.privateBytes==null?null:memory.privateBytes/1024})))
        samples.push(rows)
        if(i<4)await w.waitForTimeout(320)
      }
      const total=k=>samples[0][0][k]==null?null:round(median(samples.map(rows=>rows.reduce((s,r)=>s+r[k],0))))
      const workers=w.workers().map(r=>path.basename(r.url()))
      data.push({stage,workingSetMiB:total('ws'),privateMiB:total('priv'),workers,samples})
      console.log(report.runs.length,stage,total('ws'),total('priv'),workers)
      return workers
    }
    await measure('chat')
    await btn('代码模式').click()
    await w.getByTitle(name,{exact:true}).first().waitFor()
    await measure('ide-home')
    if(!reference)assert(!await w.evaluate(()=>!!window.techEditor),'Monaco loaded without a file')
    await w.getByTitle(name,{exact:true}).first().click()
    const markers=()=>w.waitForFunction(()=>window.techEditor?.editor.getModelMarkers({}).some(m=>Number(m.code)===2322),null,{timeout:20000})
    await markers()
    const after=await w.evaluate(()=>{
      const editor=window.techEditor.editor.getEditors()[0]
      editor.pushUndoStop()
      editor.executeEdits('test',[{range:{startLineNumber:1,endLineNumber:1,startColumn:1,endColumn:1},text:'// scratch\n'}])
      editor.pushUndoStop()
      editor.setPosition({lineNumber:2,column:5})
      return editor.getModel().getValue()
    })
    const active=await measure('typescript')
    await btn('对话模式').click()
    const idle=await measure('idle-chat',12000)
    if(!reference&&active.some(s=>s.includes('worker-ts')))assert(!idle.some(s=>s.includes('worker-ts')),'idle TS worker still alive')
    await btn('代码模式').click()
    await markers()
    const restored=await w.evaluate(()=>{
      const editor=window.techEditor.editor.getEditors()[0],pos=editor.getPosition(),value=editor.getModel().getValue()
      editor.trigger('qa','undo')
      return [value,pos.lineNumber,pos.column,editor.getModel().getValue()]
    })
    assert.deepEqual(restored,[after,2,5,text])
    assert.equal(fs.readFileSync(file,'utf8'),text)
    assert.deepEqual(errors,[])
  }catch(e){console.error(errors);throw e}
  finally{
    await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1}).catch(()=>{})
    await app.close().catch(()=>{})
  }
}
