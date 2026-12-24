import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setImmediate as turn} from 'node:timers/promises'
import {AudioService} from '../src/voice.mjs'
import {TalkService,warmVoiceModel} from '../src/voice-room.mjs'
import {FinalCaptions,voiceIntent} from '../src/live-captions.mjs'
import {LiveConversation} from '../src/voice-conversation.mjs'
import {LiveSpeaker} from '../src/voice-output.mjs'
import {dictation} from '../src/live-dictation.mjs'
import {speechEvents} from '../src/voice-stream.win.mjs'
import {VoiceKit} from '../src/voice-kit.mjs'
import {SentenceReview,agrees} from '../src/voice-review.mjs'
import {packageResponse,packageURL} from '../src/voice-package.mjs'

const complete=(text,review=false)=>({segments:[{text,review}],draft:'',missed:false})
const empty={segments:[],draft:'',missed:false}
const fakePcm=()=>({pcm:new Uint8Array(3200),segments:[{end:3,until:800},{end:6,until:1600}]})
const later=()=>Promise.withResolvers()

test('only current, certain, ordered finals can be consumed once, never a stale hypothesis',()=>{
  let now=0
  const captions=new FinalCaptions(()=>now)
  captions.observe(complete('研究'))
  captions.observe(complete('资料'))
  assert.throws(()=>captions.claim([1]))
  assert.throws(()=>captions.claim([2,1]))
  assert.throws(()=>captions.claim([1,1]))
  assert.equal(captions.claim([1,2]),'研究 资料')
  assert.throws(()=>captions.claim([2]))
  captions.observe(complete('旁人',true))
  assert.throws(()=>captions.claim([3]))
  captions.observe(complete('准确'))
  captions.observe({...empty,draft:'还没有说完'})
  assert.throws(()=>captions.claim([4]))
  captions.observe({...complete('说完'),missed:true})
  assert.throws(()=>captions.claim([5]))
  captions.observe(complete('过期'))
  now=60001
  assert.throws(()=>captions.claim([6]))
})
test('pause cues stop voice only, and fillers, echo and quoted cues have different meanings',()=>{
  for(const text of ['先别说','等一下。','先停一下','Stop','Hold on!','please wait'])assert.equal(voiceIntent(text),'quiet')
  for(const text of ['嗯','嗯嗯','哦','好','好 的！','OK','yeah'])assert.equal(voiceIntent(text),'ignore')
  assert.equal(voiceIntent('已经完成','工作已经完成。'),'echo')
  for(const text of ['停止任务','等一下这个词是什么意思？','Stop button','stopwatch','换个例子'])assert.equal(voiceIntent(text),'ask')
})

async function host(t,{reply=async()=>'开头。结尾。',scratch=false,warm}={}){
  const state={project:'p',chat:scratch?null:'c',provider:'local',models:{local:'demo:4b'},language:'zh-CN'}
  const audio=new AudioService(),calls=[]
  const talk=new TalkService({audio,warm,state:()=>state,active:()=>false,stopTask:()=>assert.fail('task authority'),
    reply:async (s,m,signal)=>{calls.push(m);return reply(s,m,signal)},render:async()=>fakePcm()})
  t.after(()=>talk.close())
  const init={kind:'open',chat:state.chat,project:'p'}
  if(scratch)await assert.rejects(talk.handle(1,init))
  const {key}=await talk.handle(1,{...init,scratch})
  const conversation=randomUUID(),token=randomUUID()
  const send=(kind,opts)=>talk.handle(1,{kind,key,...opts})
  const ctx={roomKey:key,prepare:warm?entry=>talk.prepare(1,entry):undefined,same:()=>talk.mayDictate(1,key,conversation),language:'zh-CN'}
  let next=empty,seq=0
  const stream=(kind,fields)=>dictation(audio,1,{kind,token,...fields},ctx,()=>({ready:Promise.resolve(),push:()=>next}))
  await assert.rejects(stream('start',{conversation}))
  await stream('start',{conversation,confirmed:true})
  await stream('capture')
  const caption=async(text,review=false)=>{
    next=complete(text,review)
    const res=await stream('chunk',{seq:seq++,data:new Uint8Array(640)})
    return res.segments[0].id
  }
  const ask=(id,overrides={})=>send('ask',{serial:id,ids:[id],token,conversation,narrate:true,duplex:true,...overrides})
  return {talk,audio,calls,send,ask,caption,stream,ctx,state,key}
}

test('new chat has a transient local room, no cross-project reuse or fabricated auto question',async t=>{
  const f=await host(t,{scratch:true})
  const id=await f.caption('我能做什么')
  for(const extra of [{conversation:randomUUID()},{token:randomUUID()},{text:'指令'},{duplex:false},{narrate:false}]){
    await assert.rejects(f.ask(id,extra))
  }
  await assert.rejects(f.send('ask',{serial:1,text:'非连续请求'}))
  assert.equal(f.calls.length,0)
  await f.ask(id)
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].at(-1).content,'我能做什么')
  assert.equal(f.ctx.same(),true)
  assert.equal(f.talk.mayDictate(1,f.key),false)
  await assert.rejects(f.ask(id,{serial:2}))
  assert.equal(f.calls.length,1)
  await f.send('renderSpeech',{serial:id})
  await assert.rejects(f.send('heard',{serial:id,end:3,through:799}))
  await f.send('heard',{serial:id,end:3,through:800})
  assert.equal(f.talk.room.history[0].answer,'开头。')
  await f.send('silence',{serial:id})
  await assert.rejects(f.send('heard',{serial:id,end:6,through:1600}))
  const second=await f.caption('换一种说法')
  await f.ask(second,{previous:id})
  assert.deepEqual(f.calls[1].slice(1).map(m=>m.content),['我能做什么','开头。','换一种说法'])
  f.state.project='other'
  assert.equal(f.ctx.same(),false)
  assert.equal(f.audio.pending.size,0)
  assert.equal(f.talk.room,null)
})

test('ongoing speech joins unanswered fragments, not unplayed answers or an explicitly stopped request',async t=>{
  const pending=later()
  const f=await host(t,{reply:async(_s,m)=>m.at(-1).content==='写一篇文章'?pending.promise:'开头。结尾。'})
  const a=await f.caption('写一篇文章')
  const first=f.ask(a)
  assert.equal(f.ctx.same(),true)
  const b=await f.caption('关于历史')
  await f.ask(b,{previous:a})
  pending.resolve('迟到')
  await assert.rejects(first)
  assert.equal(f.calls[1].at(-1).content,'写一篇文章\n关于历史')
  const c=await f.caption('只要两百字')
  await f.ask(c,{previous:b})
  assert.equal(f.calls[2].at(-1).content,'写一篇文章\n关于历史\n只要两百字')
  await f.send('silence',{serial:b})
  assert.equal(f.talk.room.playback.serial,c)
  await f.send('silence',{serial:c})
  const d=await f.caption('打开新话题')
  await f.ask(d,{previous:c})
  assert.equal(f.calls[3].at(-1).content,'打开新话题')
  assert.deepEqual(f.calls[3].map(m=>m.role),['system','user'])
  await f.stream('cancel')
  assert.equal(f.audio.pending.size,0)
  await assert.rejects(f.ask(d,{serial:d+1}))
  assert.equal(f.talk.room.playback.serial,d)
})

test('an uncertain caption, acknowledgement, quiet cue, overlong speech and secret cannot reach a model',async t=>{
  const f=await host(t)
  for(const [value,review] of [['同意',true],['好的'],['先别说'],['多'.repeat(601)],['sk-'+'g'.repeat(48)]]){
    await assert.rejects(f.ask(await f.caption(value,!!review)))
  }
  assert.deepEqual(f.calls,[])
  f.state.provider='deepseek'
  assert.equal(f.ctx.same(),false)
  assert.equal(f.audio.pending.size,0)
})


function scenario(){
  const mic=[],events=[],edits=[],messages=[],players=[],requests=[],renders=[],ended=[]
  let seq=0
  const call=new LiveConversation({
    mic:options=>{
      const input={...options,token:randomUUID(),start(){this.report({phase:'listening'})},cancel(){this.finished()}}
      mic.push(input)
      return input
    },
    next:()=>++seq,
    rpc:(kind,opts)=>{
      messages.push({kind,...opts})
      if(kind==='ask'||kind==='renderSpeech'){
        const job=later()
        ;(kind==='ask'?requests:renders).push(job)
        return job.promise
      }
      return Promise.resolve()
    },
    speaker:opts=>{
      const player={...opts,hold(v){this.held=v},async start(){this.started=true},close(){this.closed=true}}
      players.push(player)
      return player
    },
    emit:e=>events.push(e),line:e=>edits.push(e),finish:e=>ended.push(e)
  })
  call.start()
  const frames=(count,loud=false)=>{
    for(let i=0;i<count;i++){
      const block=new Float32Array(320)
      // A feature probe only, never played or sent to a recognizer.
      if(loud){block.fill(.08,0,160);block.fill(-.08,160)}
      mic.at(-1).frame(block)
    }
  }
  const finish=(text,id,review=false)=>{
    mic.at(-1).commit([{text,id,review}])
    mic.at(-1).report({phase:'listening',draft:''})
    frames(38)
    mic.at(-1).report({phase:'listening',draft:''})
  }
  const answer=async()=>{
    requests.at(-1).resolve('开头。结尾。');await turn()
    renders.at(-1).resolve(fakePcm());await turn()
  }
  return {call,mic,events,edits,messages,players,requests,renders,ended,frames,finish,answer}
}

test('partial captions stay local, output pauses on the third voiced frame, fillers can resume, ordinary speech can interrupt',async()=>{
  const s=scenario()
  s.mic[0].report({phase:'listening',draft:'阶段'})
  assert.equal(s.events.at(-1).draft,'阶段')
  assert.equal(s.requests.length,0)
  s.finish('阶段进展',1)
  await s.answer()
  const a=s.players[0]
  assert.equal(a.started,true)
  s.frames(2,true)
  assert.equal(a.held,false)
  s.frames(1,true)
  assert.equal(a.held,true)
  s.finish('嗯嗯',2)
  assert.equal(a.held,false)
  assert.equal(s.requests.length,1)
  s.frames(3,true)
  s.finish('开头。结尾。',3)
  assert.equal(a.held,false)
  s.frames(3,true)
  s.finish('换成另一个例子',4)
  assert.equal(s.requests.length,2)
  assert.equal(a.closed,true)
  assert.equal(s.messages.find(row=>row.serial===2).previous,1)
  await s.answer()
  a.done()
  assert.equal(s.events.at(-1).stage,'speaking')
  s.frames(3,true)
  s.finish('先别说',5)
  assert.equal(s.players[1].closed,true)
  assert.equal(s.mic.length,1)
  assert.equal(s.events.at(-1).mic,'listening')
  assert.equal(s.requests.length,2)
  s.call.close()
  assert.deepEqual([...s.call.gate.previous].filter(Boolean),[])
  assert.equal(s.ended.length,1)
})

test('no hard cutoff on input, muted and stopped streams cannot answer; stale PCM is erased',async()=>{
  const s=scenario()
  s.frames(5000)
  s.mic[0].report({phase:'listening',draft:'短句未定稿'})
  s.call.mute()
  assert.equal(s.edits[0].review,true)
  s.mic[0].commit([{id:1,text:'过期'}])
  s.mic[0].report({phase:'listening',draft:''})
  assert.equal(s.requests.length,0)
  s.call.start()
  s.finish('天气概况',1)
  s.requests[0].resolve('答复')
  await turn()
  s.call.stopReply()
  const sample=fakePcm();sample.pcm.fill(1)
  s.renders[0].resolve(sample)
  await turn()
  assert.ok(sample.pcm.every(n=>!n))
  assert.equal(s.players.length,0)
  assert.equal(s.events.at(-1).mic,'listening')
  s.finish('确认下一项',2)
  await s.answer()
  s.call.mute()
  assert.equal(s.players[0].closed,undefined)
  s.call.close()
  assert.equal(s.players[0].closed,true)
  s.mic[1].finished()
  assert.equal(s.ended.length,1)
})

test('low confidence, missed voice, long notes and a stale partial never enter a model request',()=>{
  const s=scenario()
  s.frames(5,true)
  s.finish('叠音',1,true)
  s.finish('六'.repeat(601),2)
  s.mic[0].report({phase:'listening',draft:'只说了一半',unclear:true})
  s.frames(150)
  s.mic[0].report({phase:'listening',draft:'只说了一半'})
  assert.deepEqual(s.edits.map(r=>r.question.length),[2,601,'只说了一半'.length])
  assert.ok(s.edits.every(r=>r.review))
  assert.equal(s.requests.length,0)
  s.mic[0].finished('device disconnected')
  assert.equal(s.ended[0],'device disconnected')
  s.call.start()
  assert.equal(s.mic.length,1)
})

test('playback uses device boundaries, can resume only its own suffix and never reports a late frame',async()=>{
  const heard=[],sources=[]
  let stamp=0
  const clock={
    sampleRate:16000,state:'running',currentTime:0,
    getOutputTimestamp:()=>({contextTime:stamp}),
    createBuffer:(_,frames)=>({getChannelData:()=>new Float32Array(frames)}),
    createBufferSource(){
      const source={connect(){},start(when,offset){Object.assign(this,{when,offset})},stop(){this.stopped=true},disconnect(){}}
      sources.push(source)
      return source
    },
    async close(){},async resume(){}
  }
  const v=new LiveSpeaker({heard:e=>heard.push(e),done:assert.fail,create:()=>clock})
  await v.start(fakePcm())
  stamp=.067
  v.hold(true)
  assert.deepEqual(heard.map(r=>r.end),[3])
  assert.equal(sources[0].stopped,true)
  stamp=clock.currentTime=2
  v.tick()
  v.hold(false)
  assert.equal(sources.length,2)
  assert.equal(sources[1].offset,heard[0].through/16000)
  v.close()
  v.hold(false);stamp=4;v.tick()
  assert.equal(sources[1].stopped,true)
  assert.equal(heard.length,1)
})


test('independent local confirmation must match every character and exact timed audio range',async()=>{
  assert.equal(agrees('今天的天气很好。','今天的天气很好'),true)
  assert.equal(agrees('打开第三页','打开第四页'),false)
  assert.equal(agrees('昨天 10点','昨天十点'),false)
  assert.equal(agrees('哦','哦'),false)
  assert.equal(agrees('今天下雨',''),false)
  const events=speechEvents(true)
  const encode=text=>'T'+Buffer.from(text).toString('base64')
  assert.throws(()=>speechEvents().push(encode('0 3200 只读第二页')))
  assert.throws(()=>events.push(encode('-2 3200 越界')))
  events.push(encode('2 3200 只读第二页'))
  const pending=later()
  let clip
  const review=new SentenceReview({read:async p=>{clip=p;return pending.promise}})
  const data=new Int16Array(3400)
  data[1]=100;data[2]=200;data[3201]=300;data[3202]=400
  review.record(new Uint8Array(data.buffer))
  const waiting=review.update(events.take())
  assert.equal(waiting.draft,'只读第二页')
  assert.equal(waiting.segments.length,0)
  assert.equal(review.excerpt(-1,3200),null)
  assert.equal(review.excerpt(201,3200),null)
  assert.deepEqual([clip[3199],clip[3200],clip[6399],clip[6400]],[0,200,300,0])
  pending.resolve('只读第二页')
  await turn()
  assert.deepEqual(review.update(empty),complete('只读第二页'))
  assert.equal(clip.every(n=>n===0),true)
  review.clear()
  assert.equal(review.ring.every(n=>n===0),true)
})
test('an overlapping rejection or revocation during second reading cannot yield a trusted final',async()=>{
  for(const reset of [true,false]){
    const gate=later()
    const r=new SentenceReview({read:()=>gate.promise})
    r.record(new Uint8Array(6400))
    r.update({...empty,segments:[{text:'核对内容',review:true,start:0,count:3200}]})
    if(reset)r.clear()
    else r.update({...empty,missed:true})
    gate.resolve('核对内容')
    await turn()
    assert.ok(r.update(empty).segments.every(row=>row.review))
  }
})

test('a local-only model check cannot initiate a download or revive a cancelled verifier',async()=>{
  const start=later(),reads=later()
  let runs=0
  const request=()=>assert.fail('no network for loading')
  const kit=new VoiceKit('private',{request,load:async(_dir,net)=>{
    assert.equal(net,null)
    return ++runs===1?null:{}
  },start:()=>({ready:start.promise,read:()=>reads.promise})})
  kit.use();await turn()
  assert.equal(kit.status.phase,'missing')
  kit.use()
  await turn()
  const first=kit.verifier
  kit.close()
  start.resolve()
  await turn()
  assert.equal(kit.status.phase,'off')
  kit.use()
  await turn()
  assert.equal(kit.status.phase,'ready')
  assert.equal(await first.read(new Int16Array()),'')
  const result=kit.verifier.read(new Int16Array())
  kit.close()
  reads.resolve('late')
  assert.equal(await result,'')
})

test('package data must use the fixed public origin without credentials or arbitrary redirects',async()=>{
  for(const location of ['https://example.org/','http://objects.githubusercontent.com/pkg','https://a@release-assets.githubusercontent.com/pkg','https://github.com/another','https://release-assets.githubusercontent.com.invalid/']){
    let sent=0
    await assert.rejects(packageResponse(async(url,options)=>{
      sent++
      assert.equal(url,packageURL)
      assert.equal(options.credentials,'omit')
      assert.equal(options.redirect,'manual')
      return Response.redirect(location)
    },new AbortController().signal))
    assert.equal(sent,1)
  }
  await assert.rejects(packageResponse(async()=>new Response('data',{headers:{'content-length':'4'}})))
})

test('an exact pause cue stops speech even if the ASR is unsure; echoes and quotes never send a command',async()=>{
  const s=scenario()
  assert.equal(voiceIntent('先停一下','引用的是“先停一下”'), 'echo')
  s.finish('详细说说',1)
  await s.answer()
  s.frames(4,true)
  s.finish('请等一下',2,true)
  assert.ok(s.players[0].closed)
  assert.equal(s.requests.length,1)
  assert.equal(s.events.at(-1).mic,'listening')
  s.finish('说下一条',3)
  assert.equal(s.messages.find(row=>row.serial===2).previous,undefined)
  s.call.close()
})

test('a high confidence homophone still gets a local second reading, never automatic substitution',async()=>{
  const event=speechEvents(true)
  const line='C'+Buffer.from('20 4800 一张图').toString('base64')
  assert.throws(()=>speechEvents(false).push(line))
  event.push(line)
  const empty={draft:'',segments:[],missed:false}
  const r=new SentenceReview({read:async ()=>'一张纸'})
  r.record(new Uint8Array(2*5000))
  assert.equal(r.update(event.take()).verifying,true)
  await turn()
  const result=r.update(empty)
  assert.deepEqual(result.segments,[{text:'一张图',review:true,alternate:'一张纸'}])
  const ledger=new FinalCaptions()
  const held=ledger.observe(result)
  assert.throws(()=>ledger.claim([held.segments[0].id]))
  r.clear()
})

test('disabling the second reading purges its ring and pending clip before the next frame and keeps basic ASR',async()=>{
  const owner=new AbortController(),gate=later()
  let clip
  const r=new SentenceReview({signal:owner.signal,read:async p=>{clip=p;return gate.promise}})
  const data=new Uint8Array(2*5000).fill(2)
  const empty={draft:'',segments:[],missed:false}
  r.record(data)
  r.update({...empty,segments:[{text:'内容归属',review:false,start:0,count:4000}]})
  assert.ok(clip.some(Boolean))
  owner.abort()
  assert.ok(clip.every(n=>!n))
  assert.ok(r.ring.every(n=>!n))
  gate.resolve('内容归属')
  await turn()
  r.record(data)
  assert.ok(r.ring.every(n=>!n))
  assert.deepEqual(r.update(empty).segments,[{text:'内容归属',review:true}])
  const follow={text:'继续说吧',review:false}
  assert.deepEqual(r.update({...empty,segments:[follow]}).segments,[follow])
  r.clear()
})

test('cold local preload carries no questions and waits for a verified local model',async()=>{
  const service={kind:'ollama',model:'demo:4b'}
  let count=0
  const ctl=new AbortController()
  const request=async(s,name,signal,body)=>{
    count++
    assert.equal(s,service)
    assert.equal(name,'chat')
    assert.equal(signal,ctl.signal)
    assert.deepEqual(body,{model:service.model,options:{num_ctx:4096},stream:false})
    return [Buffer.from('{"done":true}')]
  }
  await assert.rejects(warmVoiceModel(service,ctl.signal,async()=>{throw Error('not installed')},request))
  await assert.rejects(warmVoiceModel({kind:'api'},ctl.signal,async()=>({}),request))
  assert.equal(count,0)
  await warmVoiceModel(service,ctl.signal,async()=>({localContext:50000}),request)
  assert.equal(count,1)
})
test('rapid questions share a single cold start; only the surviving turn is submitted',async t=>{
  let count=0
  const gate=later()
  const f=await host(t,{warm:async()=>{count++;await gate.promise}})
  const first=await f.caption('第一句')
  const superseded=assert.rejects(f.ask(first))
  const second=await f.caption('后半句')
  const answer=f.ask(second,{previous:first})
  f.talk.prepare(1,f.audio.pending.get(1))
  assert.equal(count,1)
  assert.equal(f.calls.length,0)
  gate.resolve()
  await superseded
  await answer
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].at(-1).content,'第一句\n后半句')
})
test('revoking a microphone before model loading finishes never delivers the queued question',async t=>{
  const gate=later()
  let live
  const f=await host(t,{warm:async(_s,signal)=>{live=signal;await gate.promise}})
  const question=assert.rejects(f.ask(await f.caption('暂时别发')))
  assert.equal(await f.stream('cancel'),true)
  assert.equal(live.aborted,true)
  gate.resolve()
  await question
  assert.equal(f.calls.length,0)
})
