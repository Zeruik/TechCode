import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,readdirSync,rmSync,mkdirSync,symlinkSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {checkTimeline,editList,readList,checkCut,stamp,us,identify} from '../src/video-edits.mjs'
import {chooseVideoCopy,saveVideoCopy} from '../src/video-io.mjs'
import {encodeVideo} from '../src/video-preview.mjs'

const webm=Uint8Array.of(0x1a,0x45,0xdf,0xa3,6,7,8,9,10,11,12,13,14)
const hash=b=>createHash('sha256').update(b).digest('hex')
const source={bytes:webm.byteLength,sha256:hash(webm),durationUs:us(77)}
const plan={source,startUs:us(1.035),endUs:us(9.933),muted:true,cues:[{atUs:us(3.1),text:'试播'}]}
const testdir=t=>{
  const directory=mkdtempSync(path.join(os.tmpdir(),'tc clip 片段 '))
  t.after(()=>rmSync(directory,{force:true,recursive:true}))
  return directory
}
test('round-trip in microseconds binds to exact bytes; an edit list cannot select a file',async()=>{
  const input=await identify(new Blob([webm]),us(77))
  assert.deepEqual(input,source)
  const clean=editList({...plan,exec:'foreign',file:'foreign',source:{...source,path:'foreign'}})
  assert.equal(JSON.stringify(clean).includes('foreign'),false)
  assert.deepEqual(readList(clean,source),clean)
  for(const bad of [{bytes:23},{sha256:'a'.repeat(64)},{durationUs:us(78)}]){
    assert.throws(()=>readList(clean,{...source,...bad}),/不匹配/)
  }
  assert.throws(()=>readList({...clean,format:'techcode-clip/v2'},source))
  assert.equal(stamp(3600999999),'01:00:00.999')
  assert.deepEqual(checkCut(plan),{start:1.035,end:9.933,length:8.898})
})
test('invalid clip bounds, controls and duplicate cue times rejected; long plan remains savable',()=>{
  for(const change of [{startUs:-1},{endUs:NaN},{endUs:us(77)+1},{startUs:us(10)},{muted:'yes'},
    {cues:[...plan.cues,...plan.cues]},{cues:[{atUs:0,text:'x\u202e'}]},
    {cues:[{atUs:us(77),text:'x'}]},{cues:[{atUs:1,text:'a'.repeat(181)}]}]){
    assert.throws(()=>editList({...plan,...change}))
  }
  assert.throws(()=>checkCut({...plan,endUs:us(1.22)}),/60/)
  const long=editList({...plan,endUs:us(71)})
  assert.throws(()=>checkCut(long),/60/)
  assert.equal(long.endUs,us(71))
})
test('accepts VFR timestamps with WebM rounding; rejects a repeat, CFR substitution, gap and reversal',()=>{
  const source=[0,.04167,.14167,.24167,.28334]
  checkTimeline(source,[0,.042,.142,.242,.283],.325)
  for(const output of [source.slice(1),[0,.05,.10,.15,.20],[0,.042,.042,.242,.283],[0,.042,NaN,.242,.283]]){
    assert.throws(()=>checkTimeline(source,output,.325))
  }
  assert.throws(()=>checkTimeline([0,.001,.002],[0,.002,.001],1))
  assert.throws(()=>checkTimeline([],[],1))
})
test('native picker cancel and changed thread do not write; filename comes only from bytes',async t=>{
  const dir=testdir(t), request={op:'webm',payload:webm,filename:'not-used'}
  let picks=0
  const choose=async opts=>{
    picks++
    assert.ok(opts.properties.includes('openDirectory'))
    return {filePaths:[dir]}
  }
  assert.equal(await chooseVideoCopy(request,async()=>({canceled:true}),()=>true),null)
  await assert.rejects(chooseVideoCopy(request,choose,()=>false),/对话/)
  await assert.rejects(chooseVideoCopy({...request,op:'exe'},choose,()=>true))
  assert.deepEqual(readdirSync(dir),[])
  const file=await chooseVideoCopy(request,choose,()=>true)
  assert.equal(picks,2)
  assert.equal(file.sha256,source.sha256)
  assert.match(file.name,/^TechCode-[0-9a-f]{16}\.webm$/)
  assert.equal(hash(readFileSync(path.join(dir,file.name))),file.sha256)
  assert.throws(()=>saveVideoCopy(dir,webm,'webm'),/已存在/)
  assert.throws(()=>saveVideoCopy(dir,Uint8Array.of(1),'webm'),/格式/)
  assert.throws(()=>saveVideoCopy(dir,webm,'../x.exe'))
})
test('list file is local only, explicit, capped, never follows a link and never overwrites another copy',async t=>{
  const dir=testdir(t), actual=path.join(dir,'nested'),alias=path.join(dir,'alias')
  mkdirSync(actual)
  symlinkSync(actual,alias,process.platform==='win32'?'junction':'dir')
  assert.throws(()=>saveVideoCopy(alias,plan,'tcclip'))
  assert.equal(readdirSync(actual).length,0)
  const receipt=saveVideoCopy(dir,plan,'tcclip')
  const target=path.join(dir,receipt.name)
  const open=()=>chooseVideoCopy({op:'read',payload:source},async()=>({filePaths:[target]}),()=>true)
  assert.deepEqual(await open(),editList(plan))
  writeFileSync(target,'{"not":"a valid list"}')
  await assert.rejects(open())
  assert.throws(()=>saveVideoCopy(dir,plan,'tcclip'))
  assert.equal(readFileSync(target,'utf8'),'{"not":"a valid list"}')
  writeFileSync(target,' '.repeat(65537))
  await assert.rejects(open())
})
test('cancelling the encoder ignores late progress and cannot return bytes',async()=>{
  const controller=new AbortController()
  const progress=[]
  let stopped=0
  const worker={terminate:()=>stopped++,postMessage(){}}
  const task=encodeVideo({},plan,controller.signal,event=>progress.push(event),()=>worker)
  worker.onmessage({data:{stage:'checking'}})
  controller.abort()
  worker.onmessage({data:{bytes:webm,summary:{frames:4}}})
  worker.onmessage({data:{stage:'late'}})
  await assert.rejects(task,{name:'AbortError'})
  assert.deepEqual(progress,[{stage:'checking'}])
  assert.equal(stopped,1)
  await assert.rejects(encodeVideo({},plan,controller.signal,()=>{},()=>{throw Error('no spawn')}),{name:'AbortError'})
})
test('failed readback does not expose a save payload',async()=>{
  let ended=false
  const worker={terminate(){ended=true},postMessage(){this.onmessage({data:{failed:true}})}}
  await assert.rejects(encodeVideo({},plan,new AbortController().signal,()=>{},()=>worker),/清单/)
  assert.ok(ended)
})
