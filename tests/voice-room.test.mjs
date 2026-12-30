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
  await send('stopTask',{turn:'turn-2',confirmed:true}) // repeated click, one effect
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

test('a local spoken reply enters model context only one finished fragment at a time',async()=>{
  const {open,talk}=create({reply:async()=> '核对第二页。保留原件！'})
  const send=await open()
  await send('ask',{serial:1,text:'怎么做',narrate:true})
  assert.equal(talk.room.history[0].answer,'')
  await assert.rejects(send('heard',{serial:1,end:11}))
  await send('heard',{serial:1,end:6})
  await assert.rejects(send('heard',{serial:1,end:6}))
  await send('silence',{serial:1})
  await assert.rejects(send('heard',{serial:1,end:11}))
  assert.equal(talk.room.history[0].answer,'核对第二页。')
  await send('ask',{serial:2,text:'接下来',narrate:true})
  await send('silence',{serial:1})
  await send('heard',{serial:2,end:6})
  await send('heard',{serial:2,end:11})
  assert.equal(talk.room.history[1].answer,'核对第二页。保留原件！')
  await send('end')
})

test('late playback callback cannot report heard words or launch another fragment',async()=>{
  const {playAnswer,speechEnds}=await import('../src/voice-playback.mjs')
  assert.deepEqual(speechEnds('我'.repeat(55)+'🦊好'),[57,58])
  const turn={controller:new AbortController()},played=[],heard=[]
  let complete
  const run=playAnswer('第一句。第二句。','zh',turn,t=>new Promise(r=>{played.push(t);complete=r}),e=>heard.push(e))
  turn.controller.abort();complete()
  await assert.rejects(run)
  assert.deepEqual(played,['第一句。'])
  assert.deepEqual(heard,[])
})

test('no implicit capture or transfer of app sound to a different room',async()=>{
  const {open,talk,state}=create()
  const send=await open()
  await assert.rejects(send('level',{id:'fake'}))
  let stops=0,started=false
  talk.room.meter={stop:()=>stops++,select:()=>{started=true},read:()=>({id:'one',level:1})}
  await assert.rejects(send('listen',{id:'one'}))
  assert.equal(started,false)
  await assert.rejects(send('level',{id:'other'}))
  assert.equal((await send('listen',{id:'one',confirmed:true})).level,1)
  state.project='different'
  await assert.rejects(send('level',{id:'one'}))
  assert.equal(stops,1)
  assert.equal(talk.room,null)
})

test('app caption needs new consent, cannot act or enter speech history, expires on stop or change',async()=>{
  for(const mode of ['stop','replace','lock','read']){
    const {open,talk,stopped,sent,events}=create()
    const send=await open()
    let accept,requested=0
    const meter={stop(){},read:()=>({id:'sample',level:1}),caption:(id,language)=>{
      assert.equal(id,'sample')
      assert.equal(language,'zh-CN')
      requested++
      return new Promise(r=>accept=r)
    }}
    talk.room.meter=meter
    await assert.rejects(send('appCaption',{id:'sample'}))
    await assert.rejects(send('appCaption',{id:'stale',confirmed:true}))
    assert.equal(requested,0)
    const result=send('appCaption',{id:'sample',confirmed:true})
    assert.equal(requested,1)
    if(mode==='stop')await send('unlisten')
    if(mode==='replace')talk.room.meter={...meter}
    if(mode==='lock')events.emit('lock-screen')
    accept('停止当前任务')
    if(mode==='read')assert.deepEqual(await result,{id:'sample',text:'停止当前任务'})
    else await assert.rejects(result)
    assert.deepEqual(talk.room?.history||[],[])
    assert.deepEqual([stopped,sent],[[],[]])
    talk.close()
  }
})

const duplexProbe=()=>({
  reply:async()=>'第一句。不要记住。',render:async()=>({pcm:new Uint8Array(6400),
    segments:[{end:4,until:1600},{end:9,until:3200}]})
})
const experimental={skip:process.platform!=='win32'}
test('one explicit microphone grant per rendered answer, separate stop controls and no synthetic task action',experimental,async()=>{
  const {audio,open,talk,stopped}=create(duplexProbe())
  const send=await open(),serial=1,grant={serial,confirmed:true}
  await send('ask',{text:'说明',serial,narrate:true,duplex:true})
  await assert.rejects(send('talkOver',grant))
  assert.equal(audio.microphone(3),false)
  await send('renderSpeech',{serial})
  await assert.rejects(send('renderSpeech',{serial}))
  await assert.rejects(send('talkOver',{serial}))
  await send('talkOver',grant)
  assert.equal(audio.microphone(3),true)
  await send('capturing',{serial})
  assert.equal(audio.microphone(3),false)
  await assert.rejects(send('capturing',{serial}))
  await assert.rejects(send('heard',{serial,through:1599,end:4}))
  await send('heard',{serial,through:1800,end:4})
  await send('silence',{serial})
  assert.equal(audio.pending.size,1)
  const wav=new Uint8Array(44).fill(1)
  assert.equal((await send('caption',{serial,wav})).text,'停止当前任务')
  assert.ok(wav.every(b=>!b))
  assert.equal(audio.pending.size,0)
  assert.deepEqual(stopped,[])
  await assert.rejects(send('heard',{serial,through:3200,end:9}))
  assert.equal(talk.room.history[0].answer,'第一句。')
  await send('end')
})
test('mic off leaves output valid, cannot reopen that grant or inherit approval on a later turn',experimental,async()=>{
  const {audio,open,talk}=create(duplexProbe())
  const send=await open(),grant={serial:1,confirmed:true}
  await send('ask',{serial:1,narrate:true,text:'第一问',duplex:true})
  await send('renderSpeech',grant)
  await send('talkOver',grant)
  await send('interrupt',grant)
  await assert.rejects(send('talkOver',grant))
  await send('heard',{serial:1,through:1800,end:4})
  assert.equal(talk.room.history[0].answer,'第一句。')
  assert.equal(audio.pending.size,0)
  await send('ask',{serial:2,narrate:true,text:'第二问'})
  await assert.rejects(send('renderSpeech',{serial:2}))
  await assert.rejects(send('talkOver',{serial:2,confirmed:true}))
  await assert.rejects(send('heard',{serial:1,through:3200,end:9}))
  await send('silence',{serial:1})
  await send('heard',{serial:2,end:4})
  assert.equal(talk.room.history[1].answer,'第一句。')
  await send('end')
})
test('lock or conversation change wipes late rendered samples, without opening a microphone',experimental,async()=>{
  for(const stop of ['locked','retarget','stop','later']){
    let complete
    const {open,state,events,audio}=create({...duplexProbe(),render:()=>new Promise(resolve=>{complete=resolve})})
    const send=await open()
    await send('ask',{serial:1,text:'甲',narrate:true,duplex:true})
    const late=send('renderSpeech',{serial:1})
    if(stop==='locked')events.emit('lock-screen')
    else if(stop==='retarget')state.chat='other'
    else if(stop==='stop')await send('silence',{serial:1})
    else await send('ask',{serial:2,text:'乙'})
    const result=await duplexProbe().render()
    result.pcm.fill(2)
    complete(result)
    await assert.rejects(late)
    assert.ok(result.pcm.every(x=>x===0))
    assert.equal(audio.microphone(3),false)
  }
})

async function openDuplex(probe){
  const send=await probe.open()
  await send('ask',{serial:1,narrate:true,text:'说明',duplex:true})
  await send('renderSpeech',{serial:1})
  await send('talkOver',{serial:1,confirmed:true})
  await send('capturing',{serial:1})
  return send
}
test('one duplex lease survives fillers with no extra microphone grant, draft, user history or action',experimental,async()=>{
  const replies=['好的','嗯','停一下']
  const calls=[]
  const f=create({...duplexProbe(),reply:async(s,m)=>{calls.push(m);return '第一句。不要记住。'},transcribe:async()=>({text:replies.shift(),uncertain:false})})
  const send=await openDuplex(f)
  const {expires,key}=f.talk.room.turn
  for(let i=0;i<2;i++){
    const wav=new Uint8Array(3244).fill(8)
    const cue=await send('caption',{serial:1,wav,continuous:true})
    assert.deepEqual(cue,{continueListening:true,uncertain:false})
    assert.ok(wav.every(x=>x===0))
    assert.equal(f.talk.room.turn.expires,expires)
    assert.equal(f.audio.pending.get(3).token,key)
    assert.equal(f.audio.microphone(3),false)
    await assert.rejects(send('talkOver',{serial:1,confirmed:true}))
    await assert.rejects(send('capturing',{serial:1}))
  }
  await send('heard',{serial:1,through:1610,end:4})
  const cue=await send('caption',{serial:1,wav:new Uint8Array(3244),continuous:true})
  assert.equal(cue.text,'停一下')
  assert.equal(cue.continueListening,undefined)
  assert.equal(f.audio.pending.size,0)
  assert.deepEqual(f.talk.room.history,[{question:'说明',answer:'第一句。'}])
  assert.equal(calls.length,1)
  assert.deepEqual(f.stopped,[])
  await send('end')
})
test('expired, oversized and revoked duplex replies cannot reopen or retain samples',experimental,async()=>{
  for(const reason of ['expiry','size','mute','switch']){
    const wait=Promise.withResolvers()
    const f=create({...duplexProbe(),transcribe:async()=>wait.promise})
    const send=await openDuplex(f)
    if(reason==='expiry')f.talk.room.turn.expires=0
    if(reason==='size')f.talk.room.turn.bytes=478000
    const wav=new Uint8Array(3244).fill(3)
    const pending=send('caption',{serial:1,wav,continuous:true})
    const rejected=assert.rejects(pending)
    if(reason==='mute')await send('interrupt',{serial:1})
    if(reason==='switch')f.state.chat='other'
    wait.resolve({text:'好的',uncertain:false})
    await rejected
    assert.ok(wav.every(v=>!v))
    assert.equal(f.audio.pending.size,0)
    assert.ok(!f.talk.room?.turn)
    assert.deepEqual(f.stopped,[])
    f.talk.close()
  }
})
test('duplicate or stale duplex caption cannot consume an in-flight turn',experimental,async()=>{
  const wait=Promise.withResolvers()
  const f=create({...duplexProbe(),transcribe:async()=>wait.promise})
  const send=await openDuplex(f)
  const pending=send('caption',{serial:1,wav:new Uint8Array(3244),continuous:true})
  for(const serial of [1,0]){
    const wav=new Uint8Array(3244).fill(2)
    await assert.rejects(send('caption',{serial,wav,continuous:true}))
    assert.ok(wav.every(v=>!v))
    assert.ok(f.talk.room.turn)
  }
  wait.resolve({text:'停一下',uncertain:false})
  assert.equal((await pending).text,'停一下')
  assert.equal(f.audio.pending.size,0)
  await send('end')
})

test('streaming captions require this idle room and expire on hangup, model switch or end',async()=>{
  const {open,talk,state,audio,sent}=create()
  for (const action of ['end','reopen','model']) {
    const send=await open()
    const {key}=talk.room
    assert.equal(talk.mayDictate(3,key),true)
    assert.equal(talk.mayDictate(4,key),false)
    assert.equal(talk.mayDictate(3,'other'),false)
    const ctl=new AbortController()
    audio.pending.set(3,{ctl,token:'stream',kind:'stream',roomKey:key})
    await assert.rejects(send('ask',{serial:1,text:'draft'}))
    assert.equal(sent.length,0)
    if(action==='model'){state.models.local='new';assert.equal(talk.mayDictate(3,key),false)}
    else if(action==='reopen')await open()
    else await send('end')
    assert.equal(ctl.signal.aborted,true)
    assert.equal(audio.pending.size,0)
    assert.equal(talk.mayDictate(3,key),false)
  }
  const send=await open(), ctl=new AbortController()
  audio.pending.set(3,{ctl,token:'new',roomKey:'another-room'})
  await send('end')
  assert.equal(ctl.signal.aborted,false)
  audio.cancel(3)
})

test('only the selected voice reply can span a longer narration and duplicate starts cannot extend it',experimental,async()=>{
  for (const wholeReply of [true,false,undefined]) {
    const {talk,open,audio}=create({...duplexProbe(),render:async()=>({
      pcm:new Uint8Array(32*28000),segments:[{end:4,until:160000},{end:9,until:448000}]})})
    const send=await open()
    await send('ask',{serial:1,narrate:true,duplex:true,wholeReply,text:'朗读'})
    await send('renderSpeech',{serial:1})
    await send('talkOver',{serial:1,confirmed:true,wholeReply:true})
    await send('capturing',{serial:1,wholeReply:true})
    const {expires,maxBytes}=talk.room.turn
    assert.equal(maxBytes,32*(wholeReply?28000:15000))
    await assert.rejects(send('capturing',{serial:1}))
    assert.equal(expires,talk.room.turn.expires)
    await send('interrupt',{serial:1})
    assert.equal(audio.pending.size,0)
    await send('end')
  }
})


test('speech boundaries keep punctuation and closing quotes with pronounceable words',async()=>{
  const {speechEnds}=await import('../src/voice-playback.mjs')
  const sentence='说'.repeat(56)
  assert.deepEqual(speechEnds(sentence+'？'),[57])
  assert.deepEqual(speechEnds(sentence+'？”\n继续。'),[59,62])
  assert.deepEqual(speechEnds('真的吗？！然后呢？'),[5,9])
  assert.deepEqual(speechEnds('？再见！'),[4])
  assert.deepEqual(speechEnds('“开头。”'),[5])
  assert.deepEqual(speechEnds('第一句。\n\n第二句。'),[6,10])
  assert.deepEqual(speechEnds('🙂'.repeat(28)+'。'),[57])
})

test('a failed audio request is localised without a retry, a raw device name or a false permissions diagnosis',async()=>{
  for(const [name,message] of [['NotAllowedError',/权限/],['NotFoundError',/找不到麦克风/],
    ['NotReadableError',/占用/],['Other',/无法录音/]]){
    const m=mic()
    let opened=0
    const request=holdAudio(m.turn,()=>assert.fail(),async constraints=>{
      ++opened
      assert.equal(constraints.video,false)
      throw Object.assign(Error('Personal device 58'),{name})
    },()=>assert.fail())
    await assert.rejects(request,e=>message.test(e.message)&&!e.message.includes('Personal'))
    assert.equal(opened,1)
    assert.equal(m.count(),0)
  }
})

test('a failed local reader cannot leave a playable grant or mark unplayed syllables as heard',experimental,async()=>{
  for(const fault of ['closed','empty','odd','short','reverse','too-long','bad-index']){
    const pcm=new Uint8Array(fault==='empty'?0:fault==='odd'?6399:fault==='short'?3198:fault==='too-long'?2080002:6400).fill(7)
    const {audio,open,talk}=create({...duplexProbe(),render:async()=>{
      if(fault==='closed')throw Error('private engine diagnostic')
      return {pcm,segments:[{end:4,until:1600},{end:fault==='bad-index'?7:9,until:fault==='reverse'?400:pcm.length/2}]}
    }})
    const send=await open()
    await send('ask',{serial:1,narrate:true,duplex:true,text:'第一轮'})
    await assert.rejects(send('renderSpeech',{serial:1}),/朗读/)
    assert.equal(talk.room.playback,null,fault)
    assert.equal(audio.microphone(3),false)
    if(fault!=='closed')assert.ok(pcm.every(v=>v===0))
    await assert.rejects(send('heard',{serial:1,through:1600,end:4}))
    await assert.rejects(send('talkOver',{serial:1,confirmed:true}))
    assert.ok(!talk.room.history[0].answer)
    await send('ask',{serial:2,narrate:true,text:'下一轮'})
    await send('heard',{serial:2,end:4})
    assert.deepEqual(talk.room.history,[{question:'下一轮',answer:'第一句。'}])
    await send('end')
  }
})
