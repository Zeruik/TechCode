import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {presentationTarget,verifyPresentation} from '../src/presentation-check.mjs'
import {makeOffice} from '../src/create-office.mjs'
import {sha,unpack,repack} from '../src/office-parts.mjs'

const raw=makeOffice({file_path:'local.pptx',slides:[
  {title:'First',bullets:['not selected']},{title:'Selected',bullets:['keep']},{title:'Last',bullets:['unchanged']}
]}).bytes
const receipt={verified:true,sha256:sha(raw),object:'257/2'}
const info=presentationTarget(raw,receipt,2,receipt.object)

test('the reader checks actual presentation order and sends a text digest, not slide text',()=>{
  assert.deepEqual(info,{sha256:receipt.sha256,total:3,page:2,slide:257,shape:2,kind:'text',textDigest:sha('Selected')})
  assert.equal(presentationTarget(raw,receipt,1,receipt.object),null)
  assert.equal(presentationTarget(raw,{...receipt,checked:[{}]},2,receipt.object),null)
  assert.equal(presentationTarget(raw,{...receipt,sha256:sha('stale')},2,receipt.object),null)
  const changed=unpack(raw)
  changed['ppt/unknown.xml']=Buffer.from('<empty/>')
  const other=repack(changed)
  assert.equal(presentationTarget(other,{...receipt,sha256:sha(other)},2,receipt.object),null)
})
function exercise(events,{valid=()=>true,abort='',timeout=800}={}){
  const log=[],ctl=new AbortController(),target={...info,file:'D:\\Folder With Spaces\\中文 · demo.pptx'}
  let writes=''
  function launch(bin,args,options){
    assert.equal(Object.hasOwn(options.env,'API_KEY'),false)
    assert(!args.join('').includes(target.file))
    assert.match(bin,/powershell\.exe$/i)
    const worker=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill:()=>{}})
    worker.stdin.on('data',chunk=>{writes+=chunk})
    queueMicrotask(()=>{
      for(const stage of events){
        if(stage==='stall')return
        if(stage===abort)ctl.abort()
        worker.stdout.write(stage+'\r\n')
      }
      worker.exitCode=0
      worker.emit('close',0)
    })
    return worker
  }
  const result=verifyPresentation({target,launch,valid,timeout,home:'C:\\Windows',signal:ctl.signal,onPhase:s=>log.push(s)})
  return {result,log,writes:()=>writes}
}
test('success requires a bound instance, correct presentation, object readback and unchanged final copy',async()=>{
  const stages=['ready','started','opened','verified']
  const good=exercise(stages)
  assert.deepEqual(await good.result,{started:true,opened:true,status:'verified'})
  assert.deepEqual(good.log,['started','opened'])
  assert.equal(good.writes().trim().split('\n').length,2)
  for(const stages of [['ready','verified'],['verified'],['started','opened'],['ready','started','verified'],['ready','started','opened','verified','extra']]){
    assert.equal((await exercise(stages).result).status,'interrupted')
  }
  let count=0
  assert.equal((await exercise(stages,{valid:()=>++count<4}).result).status,'changed')
  count=0
  const late=exercise(stages,{valid:()=>++count<3})
  assert.equal((await late.result).status,'interrupted')
  assert(!late.writes().endsWith('open\n'))
})
test('a wrong window, missing application or late reply cannot be a pass',async()=>{
  const prefix=['ready','started']
  for(const state of ['elevated','unavailable','untrusted','busy']){
    const w=exercise([state])
    assert.deepEqual(await w.result,{started:false,opened:false,status:state})
    assert(!w.writes())
  }
  assert.deepEqual(await exercise([...prefix,'wrongTarget']).result,{started:true,opened:false,status:'wrongTarget'})
  assert.deepEqual(await exercise([...prefix,'opened','mismatch']).result,{started:true,opened:true,status:'mismatch'})
  const cancel=exercise([...prefix,'opened','verified'],{abort:'started'})
  assert.equal((await cancel.result).status,'interrupted')
  assert(!cancel.writes().includes('\nopen'))
  assert.equal((await exercise([...prefix,'stall'],{timeout:10}).result).status,'timedOut')
})
