import test from 'node:test'
import assert from 'node:assert/strict'
import {AudioService} from '../src/voice.mjs'
import {TalkService,talkMessages,talkReply} from '../src/voice-room.mjs'
import {holdAudio,readAloud} from '../src/voice-local.mjs'
import {pcmBytes,recognition} from '../src/speech-window.mjs'
import {wave} from '../src/audio.mjs'
import {EventEmitter} from 'node:events'
import {Readable} from 'node:stream'

function create(conf={}) {
  const state={provider:'local',models:{local:'office:4b'},chat:'c',project:'p',language:'zh-CN'}
  const events=new EventEmitter(),audio=new AudioService()
  const jobs={c:{chat:{turns:[{id:'turn-1'}]}}}
  const stopped=[],sent=[]
  const talk=new TalkService({audio,state:()=>state,active:id=>jobs[id],stopTask:id=>stopped.push(id),
    reply:async(s,m)=>{sent.push(m);return 'A'},transcribe:async()=>({text:'停止当前任务',uncertain:true}),...conf})
  audio.watchPower(events,()=>talk.close())
  const open=async(id=3)=>{const room=await talk.handle(id,{kind:'open',chat:state.chat,project:state.project})
    return (kind,a={})=>talk.handle(id,{key:room.key,kind,...a})}
  return {open,talk,events,state,audio,stopped,sent,jobs}
}
test('questions never carry project IDs or a task capability, and a stop needs a matching turn',async()=>{
  const {open,stopped,sent,jobs}=create()
  const send=await open()
  await send('ask',{serial:1,text:'停止当前任务'})
  assert.deepEqual(stopped,[])
  assert.equal(sent[0].length,2)
  assert.deepEqual(sent[0][1],{role:'user',content:'停止当前任务'})
  await assert.rejects(send('stopTask',{turn:'turn-1'}))
  jobs.c.chat.turns.push({id:'turn-2'})
  await assert.rejects(send('stopTask',{turn:'turn-1',confirmed:true}))
  await send('stopTask',{turn:'turn-2',confirmed:true})
  assert.deepEqual(stopped,['c'])
  await send('end')
  await assert.rejects(send('ask',{serial:2,text:'old'}))
})
test('aborted answer cannot enter a later turn, and late interrupt has no effect on that turn',async()=>{
  const replies={}
  const {open,talk}=create({reply:(_s,m)=>new Promise(resolve=>{replies[m.at(-1).content]=resolve})})
  const send=await open()
  const one=send('ask',{serial:1,text:'first'})
  await send('interrupt',{serial:1})
  const two=send('ask',{serial:2,text:'second'})
  await send('interrupt',{serial:1})
  replies.first('late')
  await assert.rejects(one)
  assert.equal(talk.room.history.length,0)
  replies.second('current')
  assert.equal(await two,'current')
  assert.deepEqual(talk.room.history,[{question:'second',answer:'current'}])
  await assert.rejects(send('ask',{serial:2,text:'repeat'}))
})
test('retarget, scope change, lock, draft spill and remote provider never re-use the local discussion',async()=>{
  const {open,state,events,talk,sent}=create()
  const a=await open()
  await a('ask',{serial:1,text:'private'})
  state.chat='different'
  await assert.rejects(a('ask',{serial:2,text:'stale'}))
  const b=await open()
  await b('ask',{serial:1,text:'another'})
  assert.ok(!JSON.stringify(sent[1]).includes('private-note'))
  assert.ok(!sent[1].some(x=>x.content==='private'))
  const c=await open()
  await assert.rejects(b('end'))
  state.models.local='changed'
  await assert.rejects(c('ask',{serial:2,text:'changed'}))
  state.provider='deepseek'
  const d=await open()
  await assert.rejects(d('ask',{serial:1,text:'no automatic fallback'}))
  events.emit('lock-screen')
  assert.equal(talk.room,null)
  await assert.rejects(open())
  events.emit('unlock-screen')
  await assert.rejects(d('end'))
  assert.equal(sent.length,2)
})
test('no provisional caption, unknown speaker, file path, or chat summary in room history', {skip:process.platform!=='win32'},async()=>{
  const {open,talk,audio,sent,stopped}=create()
  const send=await open()
  await send('record',{serial:1})
  assert.ok(audio.microphone(3))
  const wav=new Uint8Array([27,55])
  const provisional=await send('caption',{serial:1,wav})
  assert.equal(provisional.text,'停止当前任务')
  assert.deepEqual(Array.from(wav),[0,0])
  assert.deepEqual(stopped,[])
  assert.deepEqual(talk.room.history,[])
  assert.equal(audio.microphone(3),false)
  await send('ask',{serial:2,text:'已改正'})
  assert.equal(sent.length,1);assert.equal(sent[0].length,2)
  assert.equal(sent[0][1].content,'已改正')
  await send('end')
  const next=await open()
  await next('record',{serial:1})
  await next('end')
  assert.equal(audio.pending.size,0)
  await assert.rejects(next('caption',{serial:1,wav}))
})
test('no delayed subtitle after mute, hide, or permission loss',{skip:process.platform!=='win32'},async()=>{
  let release
  const {open,audio,events}=create({transcribe:async()=>new Promise(resolve=>{release=resolve})})
  const go=await open()
  await go('record',{serial:1})
  const wav=new Uint8Array([1,2])
  const pending=go('caption',{serial:1,wav})
  events.emit('suspend')
  release({text:'late'})
  await assert.rejects(pending)
  assert.equal(audio.pending.size,0)
  assert.deepEqual(Array.from(wav),[0,0])
})
test('bounded context and limited local generation omit the tool protocol',async()=>{
  const s={kind:'ollama',model:'demo:4b'},ctl=new AbortController()
  const g=talkMessages(Array.from({length:10},(_,i)=>({question:'q'+i,answer:'a'+i})),'now')
  assert.equal(g.length,8)
  assert.equal(g[1].content,'q7')
  const info=async()=>({levels:['none','enabled'],localContext:65536})
  const respond=v=>async(actual,op,signal,body)=>{
    assert.equal(actual,s);assert.equal(op,'chat');assert.equal(signal,ctl.signal)
    assert.equal(body.options.num_ctx,4096);assert.equal(body.think,false)
    assert.ok(!Object.hasOwn(body,'tools'))
    return Readable.from([Buffer.from(JSON.stringify(v))])
  }
  const reply={done:true,message:{role:'assistant',content:'ok'}}
  assert.equal(await talkReply(s,g,ctl.signal,info,respond(reply)),'ok')
  for(const bad of [{done:false},{done_reason:'length'},{message:{...reply.message,tool_calls:[{}]}},{message:{role:'tool',content:'ok'}}])
    await assert.rejects(talkReply(s,g,ctl.signal,info,respond({...reply,...bad})))
  await assert.rejects(talkReply({...s,kind:'compatible'},g,ctl.signal,info,respond(reply)))
})
test('no local dictation on invalid samples or ambiguous output',()=>{
  const src=wave(new Uint8Array(32000),16000)
  assert.equal(pcmBytes(src).length,32000)
  for(const sample of [wave(new Uint8Array(32000),48000),new Uint8Array(),src.slice(0,-2),wave(new Uint8Array(480002),16000)])
    assert.throws(()=>pcmBytes(sample))
  assert.deepEqual(recognition('[{"text":"first","score":0.9},{"text":"second","score":0.2}]'),{text:'first second',uncertain:true})
  for(const raw of ['[]','{}','[{"text":"a","score":1.5}]','[{"text":"a","score":null}]','bad'])assert.throws(()=>recognition(raw))
})
function mic(){
  let count=0
  const track=Object.assign(new EventTarget(),{muted:false,readyState:'live',stop(){count++}})
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]}
  const turn={controller:new AbortController()}
  const recorder={mimeType:'audio/webm',start(){},stop(){this.ondataavailable({data:new Uint8Array([1])});this.onstop()}}
  return {track,stream,recorder,turn,count:()=>count}
}
test('releasing while permission dialog is open disposes of the late stream before start',async()=>{
  const m=mic()
  let grant
  const req=holdAudio(m.turn,()=>assert.fail(),()=>new Promise(resolve=>{grant=resolve}),()=>assert.fail())
  m.turn.controller.abort()
  grant(m.stream)
  await assert.rejects(req)
  assert.equal(m.count(),1)
})
test('hold-to-talk stops the physical track on release, interruption, or loss of device',async()=>{
  for(const how of ['release','abort','mute','ended','unexpected']){
    const m=mic()
    let start
    const ready=new Promise(resolve=>{start=resolve})
    const p=holdAudio(m.turn,start,async()=>m.stream,()=>m.recorder)
    await ready
    if(how==='release'){
      m.turn.release()
      assert.equal((await p).size,1)
    }else{
      if(how==='abort')m.turn.controller.abort()
      else if(how==='unexpected')m.recorder.stop()
      else m.track.dispatchEvent(new Event(how))
      await assert.rejects(p)
    }
    assert.equal(m.count(),1)
  }
})
test('an interruption cancels actual synthesis and no delayed callbacks replay old audio',async()=>{
  const spoken=[]
  let calls=0
  const synth=Object.assign(new EventTarget(),{
    getVoices:()=>[{lang:'zh-CN',localService:false},{lang:'zh-CN',localService:true}],
    speak:u=>spoken.push(u),cancel:()=>calls++
  })
  const a={controller:new AbortController()}
  const p=readAloud('sample','zh-CN',a,synth,()=>({}))
  assert.ok(spoken[0].voice.localService)
  a.controller.abort()
  await assert.rejects(p)
  assert.equal(calls,1)
  const b=readAloud('next','zh-CN',{controller:new AbortController()},synth,()=>({}))
  spoken[0].onend()
  spoken[0].onerror()
  synth.dispatchEvent(new Event('voiceschanged'))
  assert.equal(calls,1)
  assert.equal(spoken.length,2)
  spoken[1].onend()
  await b
})
