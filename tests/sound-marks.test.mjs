import test from 'node:test'
import assert from 'node:assert/strict'
import {soundClock,observations} from '../src/sound-marks.mjs'
import {fixture} from '../tools/sound-lab.mjs'
import {readList,checkCut} from '../src/video-edits.mjs'
import {listenForMarks} from '../src/video-preview.mjs'

const plan={startUs:1e6,endUs:2e6,source:{durationUs:3e6,bytes:917,sha256:'a'.repeat(64)},muted:true,cues:[{atUs:0,text:'private caption'}]}
const mark={atUs:1240000,untilUs:1310000,shape:'tap'}
const tone=(time,at=.25,length=.05)=>time>=at&&time<at+length ? .35*Math.sin(2*Math.PI*652*time):0

function feed({rate=16000,wave=t=>tone(t),chunk=511,stereo=false,shift=0}={}){
  const clock=soundClock(1e6,2e6)
  for(let k=0;k<rate;k+=chunk){
    const frames=Math.min(chunk,rate-k)
    const x=Float32Array.from({length:frames},(_,n)=>wave((n+k)/rate))
    clock.push({at:1+k/rate+shift,frames,rate,planes:stereo?[x,x.map(s=>-s)]:[x]})
  }
  return clock.finish().marks
}

test('markers follow the original timebase in mono, anti-phase stereo and awkward frame sizes',()=>{
  for(const rate of [8000,16000,44100,48000,96000]){
    const pattern=t=>tone(t,.1)+tone(t,.48)+tone(t,.87)
    const one=feed({rate,wave:pattern,chunk:911,stereo:false})
    const two=feed({rate,wave:pattern,chunk:317,stereo:true})
    assert.deepEqual(one,two)
    assert.equal(two.length,3)
    assert.deepEqual(two.map(m=>m.shape),['tap','tap','tap'])
    for(const [i,n] of [1100000,1480000,1870000].entries())assert.ok(Math.abs(one[i].atUs-n)<=10000)
  }
})
test('no loud sound outside selection, no commands, silence and clipping to a partial last window',()=>{
  const clock=soundClock(501000,975500),rate=16000
  const frame=Float32Array.from({length:rate},(_,n)=>n<rate*.5||n>=rate*.976 ? .4:0)
  clock.push({at:0,frames:rate,rate,planes:[frame]})
  assert.deepEqual(clock.finish(),{marks:[],more:false})
  assert.throws(()=>clock.finish())
  assert.equal(feed({wave:t=>tone(t,.93,.2)})[0].untilUs,2000000)
  const cut=soundClock(501000,975500)
  const signal=Float32Array.from({length:rate},(_,i)=>tone(i/rate,0,1))
  cut.push({at:0,frames:rate,rate,planes:[signal]})
  assert.equal(cut.finish().marks[0].untilUs,975500)
})
test('a fixed recording bias alone is not a sound',()=>{
  assert.equal(feed({wave:()=>.041}).length,0)
})
test('reject unknown time, corrupt input, excessive range, gap or changed sample configuration',()=>{
  for(const n of [-1,NaN,1.1,61000001])assert.throws(()=>soundClock(0,n))
  const clock=soundClock(0,500000)
  assert.throws(()=>clock.finish())
  const pkt={at:0,frames:4000,rate:16000,planes:[new Float32Array(4000)]}
  clock.push(pkt)
  for(const at of [0,.2,.33])assert.throws(()=>clock.push({...pkt,at}))
  assert.throws(()=>clock.push({...pkt,at:.25,rate:22050}))
  assert.throws(()=>feed({wave:()=>NaN}))
  assert.throws(()=>feed({shift:-.25}))
})
test('a busy interval reports truncation instead of growing unbounded',()=>{
  const clock=soundClock(0,12000000),rate=8000
  const packet=Float32Array.from({length:rate},(_,i)=>tone(i/rate%0.08,0,.02))
  for(let i=0;i<12;i++)clock.push({at:i,frames:rate,rate,planes:[packet]})
  const {more,marks}=clock.finish()
  assert.equal(more,true)
  assert.equal(marks.length,120)
})
test('scanning never sends captions to a worker and accepts only bounded acoustic events',async()=>{
  let msg,done=0
  const worker={terminate(){done++},postMessage(packet){msg=packet}}
  const task=listenForMarks({},plan,new AbortController().signal,()=>worker)
  assert.deepEqual(msg.plan.cues,[])
  assert.ok(msg.scan)
  // This is the decoder's ingress, not just a mocked postMessage callback.
  const verified=readList(msg.plan,plan.source)
  assert.deepEqual(checkCut(verified),{start:1,end:2,length:1})
  assert.deepEqual(verified,{...plan,format:'techcode-clip/v1',muted:false,cues:[]})
  assert.throws(()=>readList(msg.plan,{...plan.source,bytes:918}))
  worker.onmessage({data:{marks:[{...mark,command:'send'}],raw:new Uint8Array(20),more:false}})
  assert.deepEqual(await task,{marks:[mark],more:false})
  assert.equal(done,1)
  for(const row of [{...mark,shape:'approve'},{...mark,atUs:0},{...mark,untilUs:2110000},null])
    assert.throws(()=>observations({marks:[row],more:false},1e6,2e6))
  assert.throws(()=>observations({marks:[mark,mark],more:false},1e6,2e6))
})
test('cancel and worker failure discard late events and video bytes',async()=>{
  let stop=0
  const worker={terminate:()=>stop++,postMessage(){}},controller=new AbortController()
  const task=listenForMarks({},plan,controller.signal,()=>worker)
  controller.abort()
  worker.onmessage({data:{marks:[mark],more:false}})
  await assert.rejects(task,{name:'AbortError'})
  const broken=listenForMarks({},plan,new AbortController().signal,()=>worker)
  worker.onmessage({data:{bytes:new Uint8Array(3),summary:{}}})
  await assert.rejects(broken,/音轨/)
  assert.equal(stop,2)
  const silent=listenForMarks({},plan,new AbortController().signal,()=>worker)
  worker.onmessage({data:{noTrack:true,bytes:'not returned'}})
  assert.deepEqual(await silent,{noTrack:true})
})

test('impact decay takes precedence over its pitch, with or without a delayed reflection',()=>{
  for(const room of [false,true]){
    let recognized=0
    for(let i=0;i<12;i++){
      for(const source of ['knock','chime','silence']){
        const {samples,rate,seconds}=fixture(source,i,room)
        const clock=soundClock(0,seconds*1e6)
        clock.push({at:0,frames:samples.length,planes:[samples],rate})
        const {marks}=clock.finish()
        if(source==='silence')assert.equal(marks.length,0)
        else{
          assert.equal(marks.length,1)
          if(source==='chime')assert.equal(marks[0].shape,'tone')
          else{
            assert.notEqual(marks[0].shape,'tone')
            if(marks[0].shape==='tap')recognized++
          }
        }
      }
    }
    assert.ok(recognized>=9)
  }
})

test('PCM marks at an exact 10 ms boundary do not depend on a decoder packet ending at sample 1024',()=>{
  const rate=48000
  let seed=36537+118
  const samples=new Float32Array(rate*1.5)
  for(let i=0;i<samples.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    samples[i]=(seed/2147483648-1)*.004
    const t=i/rate-.1-16*.013
    if(t>=0&&t<=.39)samples[i]+=.022*Math.sin(183*Math.PI*2*t)
  }
  const marks=chunk=>{
    const clock=soundClock(0,1500000)
    for(let i=0;i<samples.length;i+=chunk){
      const plane=samples.subarray(i,i+chunk)
      clock.push({at:i/rate,frames:plane.length,rate,planes:[plane]})
    }
    return clock.finish().marks
  }
  const baseline=marks(samples.length)
  assert.deepEqual(baseline,[{atUs:300000,untilUs:700000,shape:'other'}])
  for(const chunk of [1024,480,512,761,960,1152])assert.deepEqual(marks(chunk),baseline)
})
