import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PlaybackLedger,NearSpeech,correction,supportsCorrection,rate,frameSize} from '../src/voice-duplex.mjs'
import {pcmBytes} from '../src/speech-window.mjs'
import {localSpeech} from '../src/voice-render.win.mjs'

test('only offer microphone interruptions where a correction recognizer exists',()=>{
  for(const language of [undefined,'zh-CN','zh','en','en-US'])assert.equal(supportsCorrection(language),true)
  for(const language of ['ja','de','fr','ru','it','ko','pt-BR','es',null])assert.equal(supportsCorrection(language),false)
})
const frames=ms=>ms*rate/1000
test('received 2400ms, queued 1600ms, played 740ms: neither a partial word nor the 1250ms sentinel survives',()=>{
  const chunks=['已播完。','断点跨句。','标记1250。','排队部分。','尚未排队。']
  const key={},steps=[650,810,1250,1600,2400].map((v,i)=>({end:chunks.slice(0,i+1).join('').length,until:frames(v)}))
  const t=new PlaybackLedger(key,steps,frames(2400))
  const put=(stage,ms)=>t.update(key,stage,frames(ms))
  assert.deepEqual(put('received',2400),[])
  assert.deepEqual(put('queued',1600),[])
  assert.deepEqual(t.update({},'played',frames(1600)),[])
  assert.deepEqual(put('played',740),[{end:4,through:frames(740)}])
  assert.deepEqual(put('played',740),[])
  const proof=t.close()
  assert.equal(chunks.join('').slice(0,proof.end),'已播完。')
  assert.deepEqual(put('played',1600),[])
  assert.deepEqual(t.close(),proof)
})
test('no guessed, reversed, excessive or detached device receipts',()=>{
  for(const end of [0,-1,2.2,Infinity])assert.throws(()=>new PlaybackLedger({},[{end,until:2}],2))
  for(const bad of [51,-1,29,NaN]){
    const id={},l=new PlaybackLedger(id,[{end:1,until:100}],100)
    l.update(id,'received',80);l.update(id,'queued',50);l.update(id,'played',30)
    assert.throws(()=>l.update(id,'played',bad))
    assert.deepEqual(l.update(id,'played',45),[])
  }
})
const signal=(amp=.1,f=210)=>Float32Array.from({length:frameSize},(_,i)=>amp*Math.sin(i*f*Math.PI*2/rate))
test('echo, an isolated tap, a short burst and a repeated frame cannot propose a turn',()=>{
  const detector=new NearSpeech(),ref=new Float32Array(8000)
  const voice=signal(),tap=signal(.7,6700),silence=signal(0)
  ref.set(voice,3120)
  for(let i=0;i<10;i++)assert.equal(detector.push(i,voice,ref,6000),'monitor')
  assert.equal(detector.echo,10)
  assert.equal(detector.push(10,tap,ref,6000),'monitor')
  ref.fill(0)
  for(let i=11;i<15;i++)assert.notEqual(detector.push(i,voice,ref,6000),'check')
  assert.equal(detector.ducked,true)
  for(let i=15;i<30;i++)assert.notEqual(detector.push(i,silence,ref,6000),'check')
  assert.equal(detector.ducked,false)
  assert.throws(()=>detector.push(29,voice,ref,6000))
  assert.ok(detector.samples.every(s=>s===0))
})
test('bounded pre-roll retains the beginning of a correction and is cleared on withdrawal',()=>{
  const d=new NearSpeech(),ref=new Float32Array(5000)
  for(let i=0;i<80;i++)d.push(i,signal(.002),ref,2000)
  for(let i=80;i<94;i++)assert.equal(d.push(i,signal(.3),ref,2000),i===82?'lower':i<82?'monitor':'pending')
  for(let i=94;i<109;i++)assert.equal(d.push(i,signal(0),ref,2000),i===108?'check':'pending')
  const wav=d.take(),bytes=pcmBytes(wav)
  const pcm=new Int16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2)
  const start=pcm.findIndex(sample=>Math.abs(sample)>3000)
  assert.ok(start>=frameSize*10&&start<frameSize*15)
  assert.ok(d.samples.every(s=>s===0))
  assert.equal(d.push(109,signal(),ref,2000),'closed')
  wav.fill(0)
})
test('only a clear local correction may mute the current answer, never an echo or uncertain caption',()=>{
  for(const text of ['不对，应该这样。','停一下','等一下','Hold on!']){
    assert.ok(correction({text,uncertain:false},'不同回复'))
    assert.ok(!correction({text,uncertain:true},'不同回复'))
    assert.ok(!correction({text,uncertain:false},'我刚说过 '+text))
  }
  for(const text of ['嗯嗯','好','对','对对对','好的啊','咳咳','停止当前任务','确认点击','敲击声','明天的天气'])assert.ok(!correction({text,uncertain:false},'示例'))
})
test('local SAPI returns bounded raw PCM and each real sentence boundary, without speaker playback',
  {skip:process.platform!=='win32'||process.env.TECHCODE_SAPI_TEST!=='1'},async()=>{
    const result=await localSpeech('今天上海天气怎么样？请核对日期。','zh-CN',AbortSignal.timeout(15000))
    assert.deepEqual(result.segments.map(m=>m.end),[10,16])
    assert.ok(result.segments[0].until>0&&result.segments[0].until<result.segments[1].until)
    assert.equal(result.segments[1].until*2,result.pcm.byteLength)
    assert.ok(result.pcm.some(x=>x>0))
    result.pcm.fill(0)
  })

test('a delayed capture confirmation cannot keep an already opened microphone past 15 seconds',async t=>{
  const {listenDuringReply}=await import('../src/voice-listen.mjs')
  const track=Object.assign(new EventTarget(),{readyState:'live',stop(){this.readyState='ended'}})
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]}
  const channel=new Float32Array(160)
  class FakeAudio {
    audioWorklet={addModule:async()=>{}}
    sampleRate=16000
    state='running'
    getOutputTimestamp(){}
    async resume(){}
    async close(){}
    createBuffer(){return {getChannelData:()=>channel}}
    createBufferSource(){return {connect(){}}}
    createGain(){return {connect(){}}}
  }
  const mocks={document:{hasFocus:()=>true},AudioContext:FakeAudio,navigator:{mediaDevices:{getUserMedia:async()=>stream}}}
  for(const [name,value] of Object.entries(mocks)){
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{if(old)Object.defineProperty(globalThis,name,old);else delete globalThis[name]})
  }
  let cutoff
  t.mock.method(globalThis,'setTimeout',(cb,ms)=>{if(ms===15000)cutoff=cb})
  const sent=[]
  const send=async op=>{
    sent.push(op)
    if(op==='renderSpeech')return {pcm:new Uint8Array(320),segments:[{end:1,until:160}]}
    if(op==='capturing')return new Promise(()=>{})
  }
  const task=listenDuringReply({controller:new AbortController()},'A',send,()=>{})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(sent.at(-1),'capturing')
  assert.equal(track.readyState,'live')
  cutoff()
  assert.equal(track.readyState,'ended')
  await assert.rejects(task,/设备/)
  assert.equal(sent.at(-1),'interrupt')
})

test('a weak match must persist at the same delay and withdrawal clears both reference frames',()=>{
  const ref=new Float32Array(10000)
  const first=signal(.1,210),other=signal(.1,590),mixed=signal(.1,410)
  for(let j=0;j<frameSize;j++)mixed[j]=first[j]+.5*mixed[j]
  for(let n=0;n<3;n++)ref.set(first,3200+n*frameSize)
  const d=new NearSpeech()
  d.push(0,other,ref,3200)
  d.push(1,mixed,ref,3520)
  d.push(2,mixed,ref,3840)
  assert.equal(d.echo,0)
  d.push(3,mixed,ref,4160)
  assert.equal(d.echo,1)
  d.clear()
  for(const samples of [d.samples,d.older,d.previous])assert.ok(samples.every(n=>n===0))
})
