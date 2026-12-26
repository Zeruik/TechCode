import assert from 'node:assert/strict'
import test from 'node:test'
import {speechEvents} from '../src/voice-stream.win.mjs'

// Ten millisecond energy envelopes. The deliberately fragmented transport
// must not move the onset of a burst relative to the recognizer timeline.
const silence=n=>Array(n).fill(0)
const tap=[70,82,44,28,16,14,10,7,5]
const taps=[...silence(9),...tap,...silence(21),...tap,...silence(15),...tap,...silence(16)]
const broad=[...silence(6),60,120,160,140,90,65,46,28,26,19,...Array(13).fill(14),...silence(15)]
const word=[...silence(8),16,21,40,51,64,72,68,65,65,57,55,48,44,43,32,20,16,...silence(8)]
// Several compact syllables separated by pauses. The local peaks matter
// even when a single louder syllable dominates the whole utterance.
const shortWord=[...silence(7),20,41,54,58,55,43,31,17,...silence(12)]
const event=(kind,value)=>kind+Buffer.from(value).toString('base64')
function feed(engine,levels,step=20){
  const data=new Int16Array(160*levels.length)
  for(let i=0;i<data.length;i++)data[i]=levels[Math.floor(i/160)]*32*((i%step)<step/2?1:-1)
  const bytes=new Uint8Array(data.buffer)
  for(let i=0;i<bytes.length;i+=498)engine.record(bytes.subarray(i,i+498))
}
const timed=(levels,text,start=0)=>start+' '+(160*levels.length)+' '+text

test('low confidence isolated impacts and a broadband burst abstain without inventing a caption',()=>{
  for(const [levels,period] of [[taps,30],[broad,10]]){
    const c=speechEvents(true,true)
    feed(c,levels,period)
    c.push(event('H','临时'))
    c.push(event('T',timed(levels,'示例')))
    assert.deepEqual(c.take(),{draft:'',segments:[],missed:true})
    assert.deepEqual(c.take(),{draft:'',segments:[],missed:false})
    feed(c,word)
    c.push(event('T',timed(word,'73',160*levels.length)))
    assert.equal(c.take().segments[0].text,'73')
  }
})

test('short speech, stop cues, simultaneous speech and incomplete evidence retain their original review state',()=>{
  for(const [levels,caption,kind='T',offset=0] of [
    [word,'22'],[word,'马路'],[taps,'先别说'],[broad,'please pause'],
    [[...shortWord,...shortWord,...shortWord.map(n=>n*1.75)],'请继续'],
    [[...taps,...word],'三次'],[[...broad,...word],'打开那一页'],[silence(80),'下一页'],
    [taps,'可信','C'],[taps,'时间错位','T',16000],[taps,'不完整','T',-160000]
  ]){
    const c=speechEvents(true,true)
    feed(c,levels)
    if(offset<0)feed(c,silence(1200))
    c.push(event(kind,timed(levels,caption,Math.max(0,offset))))
    const result=c.take()
    assert.equal(result.missed,false,caption)
    assert.equal(result.segments.length,1)
    assert.equal(result.segments[0].review,kind==='T')
    assert.equal(result.segments[0].text,caption)
  }
})

test('clear drops all acoustic state, normal dictation never applies the live call rule',()=>{
  const c=speechEvents(true,true)
  feed(c,taps)
  c.clear()
  c.push(event('T',timed(taps,'旧帧')))
  assert.equal(c.take().segments.length,1)
  const dictation=speechEvents(true)
  feed(dictation,taps)
  dictation.push(event('T',timed(taps,'继续核对')))
  assert.equal(dictation.take().segments.length,1)
})
