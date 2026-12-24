// Read only monitor geometry. Never enumerate applications or register keys.
// node tests/skymouse-startup-windows.mjs [repetitions] [old native module]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
import {buildWindowHelper} from '../tools/build-window-helper.mjs'
import {nativeSource} from '../src/desktop.win.mjs'
import {checkedHelper,bootstrap} from '../src/desktop.mjs'

if(process.platform!=='win32')throw Error('Runs only on Windows')
const repeats=Number(process.argv[2]||3)
assert.ok(Number.isInteger(repeats)&&repeats>0&&repeats<=100)
const old=process.argv[3]?(await import(pathToFileURL(path.resolve(process.argv[3])).href)).nativeSource:nativeSource
const root=fs.mkdtempSync(path.join(os.tmpdir(),'skymouse-bench-'))
const helper=buildWindowHelper(root)
assert.throws(()=>checkedHelper(root,'0'.repeat(64)),/Skymouse/)
const pwsh=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
async function measure(pinned){
  const begin=performance.now()
  const file=pinned?checkedHelper(root,helper.sha256):pwsh
  const child=spawn(file,pinned?[]:['-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(bootstrap,'utf16le').toString('base64')],{windowsHide:true,cwd:root})
  const done=once(child,'exit')
  const line=createInterface({input:child.stdout})
  const timer=setTimeout(()=>child.kill(),20000)
  child.stderr.resume()
  try{
    if(!pinned)child.stdin.write(Buffer.from(old).toString('base64')+'\n')
    child.stdin.write('{"op":"monitors"}\n')
    const [raw]=await Promise.race([once(line,'line'),done.then(()=>{throw Error('No display response')})])
    const rows=JSON.parse(raw),ms=Math.round(performance.now()-begin)
    assert.ok(Array.isArray(rows)&&rows.length)
    child.stdin.end()
    assert.equal((await done)[0],0)
    return {ms,rows}
  }finally{line.close();clearTimeout(timer);if(child.exitCode===null)child.kill()}
}
const times={baseline:[],candidate:[]}
try{
  let expected
  for(let i=0;i<repeats;i++){
    for(const pinned of (i%2?[true,false]:[false,true])){
      const {ms,rows}=await measure(pinned)
      if(!expected)expected=rows
      assert.deepEqual(rows,expected)
      times[pinned?'candidate':'baseline'].push(ms)
    }
    console.log(i+1,times.baseline.at(-1),times.candidate.at(-1))
  }
  const stats=values=>{
    const sorted=values.toSorted((a,b)=>a-b),q=n=>sorted[Math.ceil(n*sorted.length)-1]
    return {p50:q(.5),p95:q(.95),ms:values}
  }
  console.log(JSON.stringify({displays:expected.length,helper:helper.sha256,baseline:stats(times.baseline),candidate:stats(times.candidate)}))
}finally{
  for(const name of ['WindowLink.cs','Skymouse.exe'])fs.unlinkSync(path.join(root,name))
  fs.rmdirSync(root)
}
