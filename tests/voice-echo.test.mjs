import test from 'node:test'
import assert from 'node:assert/strict'
import {frameSize} from '../src/voice-duplex.mjs'
import {SpeechGate} from '../src/voice-conversation.mjs'

// Numerical test vectors only. No device access, speech or media files.
function vector(seed){
  let x=0
  return Float32Array.from({length:frameSize*40},(_,i)=>{
    if(i%3===0){
      seed=Math.imul(1664525,seed)+1013904223>>>0
      x=(seed/4294967296-.5)*.42
    }
    return x
  })
}
const peak=values=>Math.max(...Array.from(values,Math.abs))
const input=(ref,start,taps)=>Float32Array.from({length:frameSize},(_,i)=>
  taps.reduce((sum,[lag,gain])=>sum+(ref[start+i-lag]||0)*gain,0))

for(const [name,path] of [
  ['one path',[[0,.87]]],
  ['several reflections',[[0,.64],[47,.17],[257,-.09],[802,.055]]],
  ['inverted playback',[[0,-.62],[149,-.13]]]
]){
  test('continuous speech rejects '+name+' but retains a quiet interruption',()=>{
    const gate=new SpeechGate(),samples=vector(5),other=vector(62)
    const speaker={samples,book:{played:0}}
    for(let i=0;i<27;i++){
      const start=(i+4)*frameSize
      speaker.book.played=start+1003
      const block=input(samples,start,path)
      if(i>=24)for(let j=0;j<frameSize;j++)block[j]+=.19*other[start+j]
      assert.equal(gate.feed(block,speaker),i===26)
      assert.equal(peak(gate.echo.work),0)
      if(i===23)assert.ok(peak(block)<.003)
      if(i>=24)assert.ok(peak(block)>.02)
    }
    gate.reset()
    assert.equal(gate.near,false)
    assert.equal(gate.echo.source,null)
    assert.equal(gate.echo.next,-1)
    assert.deepEqual(gate.echo.taps,[])
  })
}

test('clock drift, a different reply and then no speaker never reuse the old reference',()=>{
  const gate=new SpeechGate(),samples=vector(121),other=vector(345),book={played:0}
  for(let i=1;i<27;i++){
    const start=frameSize*i
    book.played=start+1741
    const raw=input(samples,start,[[Math.floor(i/6),.42+.25*(i%7)/7]])
    assert.equal(gate.feed(raw,{samples,book}),false)
    assert.ok(peak(raw)<.001)
  }
  const frame=samples.slice(27*frameSize,28*frameSize)
  const same=new Float32Array(frame)
  book.played+=frameSize
  gate.feed(frame,{samples:other,book})
  assert.deepEqual(frame,same)
  assert.deepEqual(gate.echo.taps,[])
  gate.feed(frame,undefined)
  assert.deepEqual(frame,same)
  assert.equal(gate.echo.source,null)
  assert.equal(gate.feed(frame,undefined),true)
})
test('silence after a match never copies playback into the microphone',()=>{
  const gate=new SpeechGate(),samples=vector(19),book={played:0}
  for(let i=1;i<14;i++){
    const start=i*frameSize
    book.played=start+812
    const block=i<4?samples.slice(start,start+frameSize):new Float32Array(frameSize)
    assert.equal(gate.feed(block,{samples,book}),false)
    assert.equal(peak(block),0)
  }
})


test('the echo clock can lead the device clock, including a partially aligned first frame',()=>{
  const gate=new SpeechGate(),samples=vector(2)
  const speaker={samples,book:{played:0},rendered:0}
  const leaked=[]
  for(let i=0;i<18;i++){
    const start=i*frameSize-127
    speaker.book.played=Math.max(0,start-810)
    speaker.rendered=start+430
    const frame=input(samples,start,[[0,.62],[80,.19],[344,-.08]])
    gate.feed(frame,speaker)
    if(peak(frame)>.003)leaked.push(i)
  }
  assert.deepEqual(leaked,[])
  assert.equal(gate.near,false)
  // A sample past the end of the render queue cannot be the reply.
  const notYet=samples.slice(22*frameSize,23*frameSize)
  const same=new Float32Array(notYet)
  gate.feed(notYet,speaker)
  assert.deepEqual(notYet,same)
})


test('a short sibilant followed by a vowel counts as a single near-speech attack, but hiss alone never stops the reply',()=>{
  const gate=new SpeechGate()
  const high=()=>Float32Array.from({length:frameSize},(_,i)=>i%3===1?.02:-.01)
  const vowel=()=>Float32Array.from({length:frameSize},(_,i)=>i%30<15?.026:-.026)
  for(let i=0;i<12;i++)assert.equal(gate.feed(high()),false)
  assert.equal(gate.feed(vowel()),false)
  gate.reset()
  assert.equal(gate.feed(high()),false)
  assert.equal(gate.feed(high()),false)
  assert.equal(gate.feed(new Float32Array(frameSize)),false)
  assert.equal(gate.feed(vowel()),true)
  gate.reset()
  assert.equal(gate.feed(high()),false)
  assert.equal(gate.feed(high()),false)
  for(let n=0;n<5;n++)assert.equal(gate.feed(new Float32Array(frameSize)),false)
  assert.equal(gate.feed(vowel()),false)
})


test('a late reflection of a periodic reference cannot displace the earlier paths',()=>{
  let seed=1
  const samples=Float32Array.from({length:320*30},(_,i)=>{
    seed=Math.imul(1664525,seed)+1013904223>>>0
    return .14*(Math.sin(i*.175)+.3*Math.cos(i*.096)+.4*(seed/4294967296-.5))
  })
  const speaker={samples,book:{played:0}},gate=new SpeechGate()
  for(let i=0;i<10;i++){
    const pos=i*frameSize
    speaker.book.played=pos+730
    const frame=input(samples,pos,[[0,1],[137,.19],[41,.32],[730,-.12]])
    assert.equal(gate.feed(frame,speaker),false)
    assert.ok(peak(frame)<.002)
  }
})


test('a paused reply stops adapting to the user and old words expire on the frozen output clock',()=>{
  const gate=new SpeechGate(),samples=vector(1092),book={played:0}
  const speaker={samples,book,held:false}
  const pos=frameSize*4
  book.played=pos+1744
  gate.feed(samples.slice(pos,pos+frameSize),speaker)
  assert.equal(gate.echo.taps.length,1)
  const fixed=gate.echo.taps[0].gain
  gate.near=true
  speaker.held=true
  const mixed=input(samples,pos+frameSize,[[0,1.11]])
  gate.feed(mixed,speaker)
  assert.equal(gate.echo.taps[0].gain,fixed)
  assert.ok(peak(mixed)>.012)
  for(let i=0;i<15;i++)gate.feed(new Float32Array(frameSize),speaker)
  const repeated=samples.slice(pos,pos+frameSize)
  const original=new Float32Array(repeated)
  gate.feed(repeated,speaker)
  assert.deepEqual(repeated,original)
  assert.deepEqual(gate.echo.taps,[])
})
