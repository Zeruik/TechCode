import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setImmediate as turn} from 'node:timers/promises'
import {AudioService} from '../src/voice.mjs'
import {TalkService,warmVoiceModel} from '../src/voice-room.mjs'
import {voiceAnswers,SpokenAnswer} from '../src/voice-answers.mjs'
import {FinalCaptions,voiceIntent,readingDiff} from '../src/live-captions.mjs'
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

async function host(t,{reply=async()=>'开头。结尾。',scratch=false,warm,sentences,render}={}){
  const state={project:'p',chat:scratch?null:'c',provider:'local',models:{local:'demo:4b'},language:'zh-CN'}
  const audio=new AudioService(),calls=[]
  const talk=new TalkService({audio,warm,stream:sentences,state:()=>state,active:()=>false,stopTask:()=>assert.fail('task authority'),
    reply:async (s,m,signal)=>{calls.push(m);return reply(s,m,signal)},render:render|| (async()=>fakePcm())})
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
  const caption=async(text,review=false,alternate)=>{
    next=complete(text,review)
    if(alternate)next.segments[0].alternate=alternate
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
  assert.equal(s.call.gate.echo.source,null)
  assert.deepEqual(s.call.gate.echo.taps,[])
  assert.ok(s.call.gate.echo.work.every(value=>!value))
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

test('playback uses device boundaries, can resume only its own suffix and never reports a late frame',async t=>{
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
  t.after(()=>v.close())
  await v.start(fakePcm())
  stamp=.067
  clock.currentTime=.105
  v.hold(true)
  const rendered=v.rendered
  assert.ok(rendered>v.book.played&&rendered<v.book.total)
  assert.deepEqual(heard.map(r=>r.end),[3])
  assert.equal(sources[0].stopped,true)
  stamp=clock.currentTime=2
  v.tick()
  assert.equal(v.rendered,rendered)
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

const frame=(content,done=false,rest={})=>Buffer.from(JSON.stringify({
  message:{role:'assistant',content,thinking:'private'},done,...rest
})+'\n')
const response=(packets,signal=new AbortController().signal)=>voiceAnswers(
  {kind:'ollama',model:'fixture:4b'},[],signal,async()=>({levels:['none','low']}),async(_service,op,_signal,body)=>{
    assert.equal(op,'chat')
    assert.equal(body.stream,true)
    assert.equal(body.think,false)
    assert.equal(body.options.num_predict,256)
    return packets
  })
test('speech streams the first complete sentence before another token, without reasoning, decimal splits or partial UTF-8',async()=>{
  let more=false
  const replies=async function*(){
    const initial=Buffer.concat([frame('<thi'),frame('nk>不要朗读。'),frame('</think>温度 3.5 度。')])
    for(const byte of initial)yield Uint8Array.of(byte)
    more=true
    yield Buffer.concat([frame('请核对'),frame('地点。'),frame('',true)])
  }
  const stream=response(replies())
  assert.deepEqual(await stream.next(),{value:'温度 3.5 度。',done:false})
  assert.equal(more,false)
  assert.equal((await stream.next()).value,'请核对地点。')
  assert.ok((await stream.next()).done)
})
test('an incomplete stream, tool request, malformed record or late frame cannot be marked successful',async()=>{
  for(const packets of [
    [frame('hello')],[frame('unterminated',true,{done_reason:'length'})],
    [frame('',true,{message:{role:'assistant',content:'!',tool_calls:[{name:'stop'}]}})],
    [frame('<think>隐式推理。',true)], [frame('ok',true),frame('late',false)],
    [frame('ok',false),Buffer.from('{"error":"timeout"}')], [Buffer.of(0xff)], [Buffer.alloc(34000)]
  ])await assert.rejects(Array.fromAsync(response(packets)))
})
const unitAudio=async text=>({pcm:new Uint8Array(2000),segments:[{end:text.length,until:1000}]})
test('a delayed receipt from the previous sentence or previous call cannot enter the resumed answer',async t=>{
  const prompts=[]
  const sentences=async function*(_service,msg){
    prompts.push(msg)
    yield '甲。'
    yield '乙。'
  }
  const f=await host(t,{sentences,render:unitAudio})
  const start=await f.caption('能详细解释吗')
  assert.deepEqual(await f.ask(start,{streaming:true}),{streaming:true})
  const read=part=>f.send('nextSpeech',{serial:start,part})
  const heard=(part,serial=start)=>f.send('heard',{serial,part,end:2,through:1000})
  assert.equal((await read(0)).text,'甲。')
  await assert.rejects(read(1))
  await assert.rejects(heard(1))
  assert.equal(f.talk.room.history[0].answer,'')
  await heard(0)
  assert.equal((await read(1)).text,'乙。')
  await assert.rejects(heard(0))
  assert.equal(f.talk.room.history[0].answer,'甲。')
  const second=await f.caption('我有新的问题')
  await f.ask(second,{previous:start,streaming:true})
  await assert.rejects(heard(1))
  await f.send('nextSpeech',{serial:second,part:0})
  assert.deepEqual(prompts[1].slice(1).map(m=>m.content),['能详细解释吗','甲。','我有新的问题'])
  await heard(0,second)
  await f.send('nextSpeech',{serial:second,part:1})
  await heard(1,second)
  assert.deepEqual(await f.send('nextSpeech',{serial:second,part:2}),{done:true})
  assert.equal(f.talk.room.history[1].answer,'甲。乙。')
  await assert.rejects(heard(1,second))
})
test('stop takes precedence over late synthesis; cancelled buffers are wiped and never acknowledged',async t=>{
  const render=later(),began=later()
  const f=await host(t,{sentences:async function*(){yield '响应。'},render:async()=>{began.resolve();return render.promise}})
  const serial=await f.caption('应该停止')
  await f.ask(serial,{streaming:true})
  const late=assert.rejects(f.send('nextSpeech',{serial,part:0}))
  await began.promise
  await f.send('silence',{serial})
  const pcm=(await unitAudio('响应。'))
  pcm.pcm.fill(7)
  render.resolve(pcm)
  await late
  assert.equal(f.talk.room.history[0].answer,'')
  assert.ok(pcm.pcm.every(x=>!x))
})
test('missing narration can fall back to text without crediting any unheard suffix',async()=>{
  const ctl=new AbortController()
  const parts=async function*(){yield '已读。';yield '无声。';yield '只显示。'}
  let renders=0
  const reply=new SpokenAnswer(parts(),async v=>{
    if(++renders>1)throw Error()
    return unitAudio(v)
  },ctl.signal)
  await reply.read(0)
  reply.acknowledge({part:0,end:3,through:1000})
  assert.equal((await reply.read(1)).silent,true)
  assert.equal((await reply.read(2)).silent,true)
  assert.equal(renders,2)
  assert.equal(reply.heard,'已读。')
  assert.equal(reply.text,'已读。无声。只显示。')
  assert.ok((await reply.read(3)).done)
})

test('ambient hints are local only, opt-in, bounded, and discarded when the mic closes',()=>{
  const s=scenario()
  s.mic[0].report({phase:'listening',draft:''})
  assert.equal(s.events.at(-1).monitoring,false)
  s.frames(100,true)
  const since=s.call.frames
  s.call.monitor(true)
  const meter=s.call.meter
  for(let n=0;n<45;n++){
    // DC in a 10 ms bin is intentionally ignored. Exercise a transient
    // with alternating levels inside the bin, never a playback source.
    for(let i=0;i<4;i++){
      const block=new Float32Array(320)
      block.fill(.06,0,40);block.fill(-.06,40,80)
      s.mic[0].frame(block)
    }
    s.frames(46)
  }
  s.mic[0].report({phase:'listening',draft:''})
  assert.ok(meter.recent.length>0&&meter.recent.length<=10)
  assert.ok(meter.recent.every(r=>r.atUs>=since*20000&&Object.keys(r).length===3))
  assert.equal(s.requests.length,0)
  s.call.mute()
  assert.equal(meter.clock,null)
  assert.deepEqual(meter.recent,[])
  assert.equal(s.events.at(-1).monitoring,false)
  s.call.start()
  s.mic.at(-1).report({phase:'listening',draft:''})
  assert.equal(s.events.at(-1).monitoring,false)
  s.call.close()
})
test('a second reading of a brief acknowledgement cannot turn into a prompt or an action',async()=>{
  const s=scenario()
  s.finish('能再解释一下吗',1)
  await s.answer()
  s.frames(5,true)
  s.mic[0].commit([{text:'考的',alternate:'好的',review:true,id:2}])
  s.frames(40)
  s.mic[0].report({phase:'listening',draft:''})
  assert.equal(s.players[0].held,false)
  assert.equal(s.requests.length,1)
  assert.equal(s.edits.at(-1).review,true)
  s.frames(5,true)
  s.mic[0].commit([{text:'听一下',alternate:'停一下',review:true,id:3}])
  s.frames(40)
  s.mic[0].report({phase:'listening',draft:''})
  assert.equal(s.players[0].closed,true)
  assert.equal(s.requests.length,1)
  s.call.close()
})

test('when the second reader abstains, even a confident first guess stays out of the model',async()=>{
  for(const read of [async()=>'',async()=>{throw Error()},async()=>({tentative:'第五章'}),async()=>({tentative:'第七章'})]){
    const r=new SentenceReview({read})
    r.record(new Uint8Array(10400))
    const item={text:'第五章',review:false,start:0,count:4800}
    r.update({...empty,segments:[item]})
    await turn()
    const segment=r.update(empty).segments[0]
    assert.ok(segment.review)
    if(segment.alternate)assert.equal(segment.alternate,'第七章')
    r.clear()
  }
})


test('a verifier crash is not an opt-out, including when unmuting the same call',async()=>{
  const work=later()
  let fail,clip
  const kit=new VoiceKit('qa',{load:async()=>({}),start:(_files,_signal,onError)=>{
    fail=onError
    return {ready:Promise.resolve(),read:pcm=>{clip=pcm;return work.promise}}
  }})
  kit.use()
  await turn()
  const active=new SentenceReview(kit.verifier)
  active.record(new Uint8Array(9600).fill(18))
  const input={...empty,segments:[{text:'复核短句',start:0,count:4800,review:false}]}
  assert.equal(active.update(input).verifying,true)
  fail()
  assert.equal(kit.status.phase,'failed')
  assert.ok(clip.every(n=>n===0))
  work.resolve('复核短句')
  await turn()
  assert.ok(active.update(empty).segments[0].review)
  assert.ok(active.update(input).segments[0].review)
  active.clear()
  const resumed=new SentenceReview(kit.verifier)
  assert.ok(resumed.update(input).segments[0].review)
  resumed.clear()
  kit.close()
  assert.equal(kit.verifier,undefined)
})

test('100 sequential interrupts during synthesis leave no credited speech or late audio',async t=>{
  for(let i=0;i<100;i++){
    const pending=later(),ready=later()
    const f=await host(t,{sentences:async function*(){yield '上一句。'},render:()=>{ready.resolve();return pending.promise}})
    const serial=await f.caption('插话测试')
    await f.ask(serial,{streaming:true})
    const rejected=assert.rejects(f.send('nextSpeech',{serial,part:0}))
    await ready.promise
    const sound=await unitAudio('上一句。')
    sound.pcm.fill(1)
    if(i%2)pending.resolve(sound)
    const revoked=f.send('silence',{serial})
    if(!(i%2))pending.resolve(sound)
    await Promise.all([revoked,rejected])
    assert.ok(sound.pcm.every(n=>!n))
    assert.equal(f.talk.room.history[0].answer,'')
    await assert.rejects(f.send('heard',{serial,part:0,end:4,through:1600}))
    f.talk.close()
  }
})


test('native focus loss revokes a live grant and a queued reply without waiting for audio or renderer blur',async t=>{
  const started=later(),clip=later()
  const f=await host(t,{sentences:async function*(){yield '测试。'},render:()=>{started.resolve();return clip.promise}})
  const serial=await f.caption('长句试验')
  const grant=f.audio.pending.get(1)
  await f.ask(serial,{streaming:true})
  const read=assert.rejects(f.send('nextSpeech',{part:0,serial}))
  await started.promise
  assert.equal(f.talk.blur(2),undefined)
  assert.ok(!grant.ctl.signal.aborted)
  const key=f.talk.room.key
  const lost=f.talk.blur(1)
  assert.deepEqual(lost,{key,type:'voiceBlur',conversation:grant.conversation})
  assert.equal(f.audio.pending.size,0)
  assert.ok(grant.ctl.signal.aborted)
  assert.equal(f.talk.room.playback,null)
  assert.equal(f.talk.blur(1),undefined)
  const pcm=await unitAudio('测试。')
  pcm.pcm.fill(4)
  clip.resolve(pcm)
  await read
  assert.ok(pcm.pcm.every(n=>!n))
  await assert.rejects(f.stream('chunk',{conversation:grant.conversation,seq:1,data:new Uint8Array(640)}),/录音不会自动恢复/)
  assert.equal(f.talk.room.history[0].answer,'')
  assert.equal(f.talk.room.key,key)
  f.talk.close()
})

test('focus loss revokes voice after the mic is muted but leaves unrelated grants alone',async t=>{
  const f=await host(t)
  const serial=await f.caption('回答以后静音')
  await f.ask(serial)
  const {conversation}=f.audio.pending.get(1)
  await f.stream('cancel')
  const unrelated={token:randomUUID(),ctl:new AbortController()}
  f.audio.pending.set(1,unrelated)
  assert.equal(f.talk.blur(1).conversation,conversation)
  assert.ok(!unrelated.ctl.signal.aborted)
  await assert.rejects(f.send('renderSpeech',{serial}))
  f.audio.cancel(1)
})


test('a thinking pause combines confirmed phrases once without delaying captions or barge-in',async()=>{
  const s=scenario()
  s.call.waitLonger(true)
  s.frames(4,true)
  s.finish('我们来讨论',1)
  assert.equal(s.requests.length,0)
  assert.equal(s.events.at(-1).text,'我们来讨论')
  s.frames(25)
  s.frames(4,true)
  s.finish('第二页的插图',2)
  assert.equal(s.requests.length,0)
  s.frames(61)
  s.mic[0].report({phase:'listening',draft:''})
  assert.equal(s.requests.length,0)
  s.frames(1)
  s.mic[0].report({phase:'listening',draft:''})
  assert.equal(s.requests.length,1)
  assert.deepEqual(s.messages.find(x=>x.kind==='ask').ids,[1,2])
  assert.equal(s.edits[0].question,'我们来讨论 第二页的插图')
  await s.answer()
  s.frames(3,true)
  assert.ok(s.players[0].held)
  s.finish('先别说',3)
  assert.ok(s.players[0].closed)
  assert.equal(s.requests.length,1)
  s.call.close()
})
test('hanging up while waiting preserves an unconfirmed alternative with no automatic request',()=>{
  const s=scenario()
  s.call.waitLonger(true)
  s.frames(3,true)
  s.mic[0].commit([{text:'的事业',review:true,alternate:'第十页',id:1}])
  s.frames(40)
  s.mic[0].report({phase:'listening',draft:''})
  s.call.close()
  assert.equal(s.requests.length,0)
  assert.deepEqual(s.edits,[{question:'的事业',review:true,alternate:'第十页'}])
})


const ambiguousSpeech={draft:'',segments:[{text:'请打开第三列',alternate:'请打开第三页',review:true}]}

test('only the current, complete disputed sentence is eligible for manual in-call correction',()=>{
  let now=0
  const c=new FinalCaptions(()=>now)
  for(const item of [empty,{...empty,draft:'新话'},{...empty,missed:true},{...empty,verifying:true},complete('下一句')]){
    const {id}=c.observe(ambiguousSpeech).segments[0]
    assert.throws(()=>c.claim([id]))
    c.observe(item)
    if(item===empty){
      assert.throws(()=>c.claimReview([id],'custom'))
      assert.throws(()=>c.claimReview([id-1,id],'original'))
      assert.equal(c.claimReview([id],'original'),'请打开第三列')
    }
    assert.throws(()=>c.claimReview([id],'alternate'))
  }
  const aged=c.observe(ambiguousSpeech).segments[0].id
  now+=60001
  assert.throws(()=>c.claimReview([aged],'original'))
  for(const bad of [{...ambiguousSpeech,missed:true},{...ambiguousSpeech,draft:'下一段'},
    {...ambiguousSpeech,segments:[...ambiguousSpeech.segments,...ambiguousSpeech.segments]},
    {...ambiguousSpeech,segments:[{text:'停一下',review:true}]}]){
    const {id}=c.observe(bad).segments.at(-1)
    assert.throws(()=>c.claimReview([id],'original'))
  }
})

test('a confirmed choice consumes only the host-side transcript once, with no renderer text or prior question',async t=>{
  const f=await host(t)
  const id=await f.caption('请打开第三列',true,'请打开第三页')
  const choice={choice:'alternate',confirmed:true}
  for(const extra of [{confirmed:false},{choice:'anything'},{previous:8},{text:'替换原句'},{ids:[id+1]},{token:randomUUID()}])
    await assert.rejects(f.ask(id,{...choice,...extra}))
  assert.equal(f.calls.length,0)
  await f.ask(id,choice)
  assert.equal(f.calls[0].at(-1).content,'请打开第三页')
  await f.send('silence',{serial:id})
  await assert.rejects(f.ask(id,{serial:id+1,...choice}))
  assert.equal(f.calls.length,1)
  const next=await f.caption('下一段内容')
  await f.ask(next)
  assert.equal(f.calls.length,2)
})
test('picking a candidate in a live call neither duplicates the utterance nor restarts the mic',async()=>{
  const s=scenario()
  s.mic[0].commit([{...ambiguousSpeech.segments[0],id:1}])
  s.frames(38)
  s.mic[0].report({phase:'listening',draft:''})
  assert.equal(s.requests.length,0)
  const key=s.edits[0].option
  assert.ok(key)
  assert.equal(s.call.choose(key,'alternate'),true)
  assert.equal(s.call.choose(key,'original'),false)
  assert.equal(s.edits.at(-1).corrects,key)
  assert.equal(s.edits.at(-1).question,'请打开第三页')
  assert.equal(s.requests.length,1)
  assert.equal(s.messages[0].choice,'alternate')
  assert.equal(s.messages[0].confirmed,true)
  assert.equal(s.messages[0].text,undefined)
  await s.answer()
  s.finish('补充要求',2)
  assert.equal(s.requests.length,2)
  assert.equal(s.mic.length,1)
  s.call.close()
})
test('new speech, mute and hang-up invalidate a stale confirmation even before another final',()=>{
  for(const transition of [s=>s.frames(3,true),s=>s.call.close(),s=>s.call.mute(),
    s=>s.mic[0].report({phase:'listening',draft:'更正'})]){
    const s=scenario()
    s.finish('确认原话',1,true)
    const {option}=s.edits[0]
    assert.ok(option)
    transition(s)
    assert.equal(s.call.choose(option,'original'),false)
    assert.equal(s.requests.length,0)
    s.call.close()
  }
})


test('choosing a reading exposes the actual differing words without normalizing numbers or splitting code points',()=>{
  assert.deepEqual(readingDiff('请打开第三列','请打开第三页'),['请打开第三','列',''])
  assert.deepEqual(readingDiff('不要动标题','不要总标题'),['不要','动','标题'])
  assert.deepEqual(readingDiff('第十一页','第十页'),['第十','一','页'])
  assert.deepEqual(readingDiff('选𠮷字','选𠮸字'),['选','𠮷','字'])
  for(const [a,b] of [['第十页','第十二页'],['附录','附录'],['念一下',null]])
    assert.equal(readingDiff(a,b).join(''),a)
})


test('an ongoing thought can last over a minute without reviving stale speech or accepting an expired choice',()=>{
  let now=0
  const c=new FinalCaptions(()=>now)
  function speak(n,dt){
    const ids=[]
    for(let i=0;i<n;i++){
      now+=dt
      const result=c.observe(complete('一段'))
      ids.push(result.segments[0].id)
      c.observe(empty)
    }
    return ids
  }
  const one=speak(70,1200)
  assert.equal(c.claim(one),Array(70).fill('一段').join(' '))
  assert.throws(()=>c.claim(one))
  const old=speak(30,2500)
  now+=6100
  assert.throws(()=>c.claim(old))
  const stale=speak(2,2000)
  now+=20000
  const next=speak(30,2500)
  assert.throws(()=>c.claim([...stale,...next]))
  assert.equal(c.claim(next),Array(30).fill('一段').join(' '))
  const late=speak(2,2200)
  now+=61000
  assert.throws(()=>c.claim([...late,...speak(1,100)]))
  const disputed=c.observe(complete('未确定',true))
  now+=61000
  assert.throws(()=>c.claimReview([disputed.segments[0].id],'original'))
})

test('a disputed last clause can be corrected without re-speaking an agreed prefix',async t=>{
  const f=await host(t)
  const a=await f.caption('第一段保持不变')
  const b=await f.caption('请解释第三列',true,'请解释第三页')
  const ids=[a,b],choice={ids,confirmed:true,choice:'alternate'}
  for(const extra of [{ids},{...choice,ids:[b,a]},{...choice,ids:[a,a,b]},{...choice,ids:[a-1,b]},
    {...choice,text:'替换整句'},{...choice,previous:2},{...choice,confirmed:false}]){
    await assert.rejects(f.ask(b,extra))
  }
  assert.equal(f.calls.length,0)
  await f.ask(b,choice)
  assert.equal(f.calls[0].at(-1).content,'第一段保持不变 请解释第三页')
  await f.send('silence',{serial:b})
  await assert.rejects(f.ask(b,{...choice,serial:b+1}))
  assert.equal(f.calls.length,1)
})

test('a single disagreement at the end keeps both full readings on the same live mic',()=>{
  const s=scenario(),m=s.mic[0]
  m.commit([{id:11,text:'我想了解'}])
  m.commit([{id:12,text:'风向',review:true,alternate:'方向'}])
  s.frames(42)
  m.report({phase:'listening',draft:''})
  const row=s.edits.at(-1)
  assert.equal(row.question,'我想了解 风向')
  assert.equal(row.alternate,'我想了解 方向')
  assert.equal(s.requests.length,0)
  assert.ok(s.call.choose(row.option,'alternate'))
  assert.deepEqual(s.messages[0].ids,[11,12])
  assert.equal(s.edits.at(-1).question,'我想了解 方向')
  assert.equal(s.mic.length,1)
  assert.equal(s.call.choose(row.option,'alternate'),false)
  s.call.close()
})

test('late confirmation cannot reintroduce a previous speaking turn or combine a stop cue',()=>{
  for(const [prefix,tail,gap] of [['先停一下','想了解',500],['请解释','请暂停',200],['很久以前','请解释',11000]]){
    let t=0
    const c=new FinalCaptions(()=>t)
    c.observe(complete(prefix))
    t+=gap
    c.observe(complete(tail,true))
    assert.throws(()=>c.claimReview([1,2],'original'))
  }
})


test('a fresh nearby stop cue can silence a reply which happens to quote that cue',async()=>{
  const s=scenario()
  s.finish('怎样禁止朗读',1)
  s.requests[0].resolve('你可以说先别说。');await turn()
  s.renders[0].resolve(fakePcm());await turn()
  // A transcript echo alone must not stop or restart the player.
  s.finish('先别说',2)
  assert.ok(!s.players[0].closed)
  s.frames(4,true)
  s.finish('先别说',3)
  assert.equal(s.players[0].closed,true)
  assert.equal(s.requests.length,1)
  assert.equal(s.events.at(-1).mic,'listening')
  s.call.close()
})


test('unconfirmed clauses are never auto-claimed, but one explicit full-text comparison may cover a low-confidence prefix',()=>{
  for(const at of [0,1]){
    const c=new FinalCaptions()
    const input=[complete('第十页',true),complete('不要总标题',true)]
    input[at].segments[0].alternate=at?'不要动标题':'第十一页'
    for(const line of input)c.observe(line)
    assert.throws(()=>c.claim([1,2]))
    assert.throws(()=>c.claimReview([1],'original'))
    assert.equal(c.claimReview([1,2],'alternate'),at?'第十页 不要动标题':'第十一页 不要总标题')
    assert.throws(()=>c.claimReview([1,2],'original'))
  }
  const two=new FinalCaptions()
  two.observe(ambiguousSpeech)
  two.observe(ambiguousSpeech)
  assert.throws(()=>two.claimReview([1,2],'alternate'))
  assert.throws(()=>two.claimReview([1,2],'original'))
  const lost=new FinalCaptions()
  lost.observe({...complete('第十页',true),missed:true})
  lost.observe(ambiguousSpeech)
  assert.throws(()=>lost.claimReview([1,2],'original'))
})

test('the model sees no sentence until the user chooses the entire mixed reading',async t=>{
  const f=await host(t)
  const a=await f.caption('第十页',true)
  const b=await f.caption('不要总标题',true,'不要动标题')
  const opts={ids:[a,b],choice:'alternate',confirmed:true}
  await assert.rejects(f.ask(b,{ids:opts.ids}))
  await assert.rejects(f.ask(b,{...opts,confirmed:false}))
  assert.equal(f.calls.length,0)
  await f.ask(b,opts)
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].at(-1).content,'第十页 不要动标题')
})


test('a long utterance stays intact for the visible review window, never for automatic resubmission',()=>{
  for(const wait of [6100,15200,54800]){
    for(const choice of ['original','alternate']){
      let now=0
      const c=new FinalCaptions(()=>now)
      const ids=[],prefix=[]
      for(let i=0;i<34;i++){
        now+=2100
        const text='第'+i+'项'
        ids.push(c.observe(complete(text)).segments[0].id)
        prefix.push(text)
      }
      now+=2100
      ids.push(c.observe(ambiguousSpeech).segments[0].id)
      const until=now+wait
      for(;now<until;now+=100)c.observe(empty)
      assert.throws(()=>c.claim(ids))
      assert.throws(()=>c.claimReview([ids[0],ids.at(-1)],choice))
      const suffix=choice==='original'?'请打开第三列':'请打开第三页'
      assert.equal(c.claimReview(ids,choice),[...prefix,suffix].join(' '))
      assert.throws(()=>c.claimReview(ids,choice))
    }
  }
})

test('silence cannot prolong review across expiry, fresh speech, a gap, or revocation',()=>{
  for(const transition of ['expire','mute','draft','missed','verify','speak']){
    let ms=0
    const c=new FinalCaptions(()=>ms)
    const ids=[]
    for(let i=0;i<36;i++){
      ms+=2000
      ids.push(c.observe(i===0?ambiguousSpeech:complete('完整')).segments[0].id)
    }
    ms+=12000
    c.observe(empty)
    if(transition==='expire'){ms+=48001;c.observe(empty)}
    if(transition==='mute')c.clear()
    if(transition==='draft')c.observe({...empty,draft:'另一句'})
    if(transition==='missed')c.observe({...empty,missed:true})
    if(transition==='verify')c.observe({...empty,verifying:true})
    if(transition==='speak')c.observe(complete('新的话'))
    assert.throws(()=>c.claimReview(ids,'alternate'),transition)
    assert.throws(()=>c.claim(ids),transition)
  }
})


test('a new question over an unfinished first sentence does not replay unrelated requests',async t=>{
  const prompts=[]
  const f=await host(t,{sentences:async function*(_service,messages){
    prompts.push(messages)
    yield '未听完的回答。'
  },render:unitAudio})
  let previous
  async function say(text,expected){
    const serial=await f.caption(text)
    const result=await f.ask(serial,{previous,streaming:true})
    const res=await f.send('nextSpeech',{part:0,serial})
    assert.equal(res.text,'未听完的回答。')
    assert.deepEqual(prompts.at(-1).slice(1),[{role:'user',content:expected}])
    if(previous)assert.equal(result.joined,expected===text?undefined:previous)
    previous=serial
  }
  await say('今天的天气很好','今天的天气很好')
  await say('请打开第三页','请打开第三页')
  await say('我准备介绍古代建筑','我准备介绍古代建筑')
  await say('补充一点，限时五分钟','我准备介绍古代建筑\n补充一点，限时五分钟')
  await say('什么是光合作用','什么是光合作用')
  await say('用更简单的说法','什么是光合作用\n用更简单的说法')
  await say('Change the subject. What time is it?','Change the subject. What time is it?')
  await say('Tell me about tides','Tell me about tides')
  await say('And include an example','Tell me about tides\nAnd include an example')
  await say('Please explain rainbows instead','Please explain rainbows instead')
  await assert.rejects(f.send('heard',{serial:previous-1,part:0,end:7,through:1000}))
  assert.ok(f.talk.room.history.every(pair=>!pair.answer))
})

test('an explicit new request during model loading cannot inherit a long abandoned prompt',async t=>{
  const gate=later()
  const f=await host(t,{warm:async()=>gate.promise})
  const a=await f.caption('请给我解释海洋和气候的关系')
  const one=assert.rejects(f.ask(a))
  const b=await f.caption('换个话题，帮我解释二叉树')
  const two=f.ask(b,{previous:a})
  gate.resolve()
  await one
  await two
  assert.deepEqual(f.calls.map(list=>list.at(-1).content),['换个话题，帮我解释二叉树'])
})


test('the thread shows a merge only for a matching host reply, not for a late serial',async()=>{
  for(const id of [1,22,undefined]){
    const s=scenario()
    s.finish('第一句',1)
    s.finish('补充一点',2)
    assert.ok(!s.edits.some(e=>e.joined))
    s.requests[1].resolve({streaming:true,joined:id})
    await turn()
    assert.deepEqual(s.edits.filter(e=>e.joined).map(e=>e.serial),id===1?[1]:[])
    s.requests[0].resolve({streaming:true,joined:2})
    await turn()
    assert.ok(!s.edits.some(e=>e.serial===2&&e.joined))
    s.call.close()
  }
})

test('explicit topic changes stop sending older heard history but do not erase the visible previous lines',async t=>{
  const f=await host(t)
  const a=await f.caption('讨论旧材料')
  await f.ask(a)
  await f.send('renderSpeech',{serial:a})
  await f.send('heard',{serial:a,end:3,through:800})
  const b=await f.caption('换个话题，潮汐是怎么来的')
  await f.ask(b,{previous:a})
  assert.deepEqual(f.calls[1].slice(1),[{role:'user',content:'换个话题，潮汐是怎么来的'}])
  assert.equal(f.talk.room.history.length,1)
  assert.equal(f.talk.room.history[0].question,'换个话题，潮汐是怎么来的')
})


test('preparing the local reader requires live capture, sends no words and is scoped to that room',async t=>{
  const f=await host(t)
  let count=0,disposed=0
  const talk=f.talk
  const entry=f.audio.pending.get(1)
  const room=talk.room
  talk.prepareNarrator=(target,language,...args)=>{
    assert.equal(target,room)
    assert.equal(language,'zh-CN')
    assert.deepEqual(args,[])
    count++
    room.narrator={close(){disposed++}}
  }
  talk.warm=async()=>{}
  talk.prepare(2,entry)
  talk.prepare(1,{...entry})
  assert.equal(count,0)
  talk.prepare(1,entry)
  talk.prepare(1,entry)
  assert.equal(count,1)
  assert.equal(room.playback,undefined)
  assert.deepEqual(f.calls,[])
  talk.close()
  talk.prepare(1,entry)
  assert.equal(disposed,1)
  assert.equal(count,1)
})


test('continuous answers count stable review time once, preserving new words, uncertainty and the selected pause',async()=>{
  for(const mode of ['agreed','changed','review','next','continued','extended','ordinary']){
    const s=scenario(),m=s.mic[0]
    if(mode==='extended')s.call.waitLonger(true)
    s.frames(5,true)
    s.frames(35)
    m.report({phase:'listening',draft:'说明原因',verifying:mode!=='ordinary'})
    s.frames(4,mode==='continued')
    const text=mode==='changed'?'原理是什么':'说明原因'
    m.commit([{text,id:1,review:mode==='review'}])
    m.report({phase:'listening',draft:mode==='next'?'还':''})
    assert.equal(s.requests.length,mode==='agreed'?1:0,mode)
    if(['changed','ordinary','continued','extended'].includes(mode)){
      s.frames(102)
      m.report({phase:'listening',draft:''})
      assert.equal(s.requests.length,1,mode)
    }
    if(mode==='review'){
      s.frames(6)
      m.report({phase:'listening',draft:''})
      assert.equal(s.requests.length,0)
      assert.ok(s.edits.at(-1).review)
    }
    s.call.close()
  }
})


test('punctuation split across transport packets remains visible, with no fake receipt or silent next answer',async()=>{
  const parts=async function*(){yield '是吗？';yield '！”';yield '下一句。'}
  const rendered=[]
  const reply=new SpokenAnswer(parts(),async v=>{
    rendered.push(v)
    if(v==='！”')throw Error('no PCM for punctuation')
    return unitAudio(v)
  },new AbortController().signal)
  await reply.read(0)
  reply.acknowledge({part:0,end:3,through:1000})
  const mark=await reply.read(1)
  assert.equal(mark.punctuation,true)
  assert.equal(mark.text,'！”')
  assert.equal(mark.pcm,undefined)
  assert.throws(()=>reply.acknowledge({part:1,end:2,through:1000}))
  assert.equal(reply.heard,'是吗？')
  assert.equal((await reply.read(2)).silent,false)
  reply.acknowledge({part:2,end:4,through:1000})
  assert.deepEqual(rendered,['是吗？','下一句。'])
  assert.equal(reply.text,'是吗？！”下一句。')
  assert.ok((await reply.read(3)).done)
})


test('spoken time units require a complete independent match, not just an equivalent-looking number',async()=>{
  const samples=[
    ['1 min.有多少秒','一分钟有多少秒','一分钟有多少秒'],
    ['再等20 sec.再说','再等二十秒再说','再等二十秒再说'],
    ['已经过了 12 hr.','已经过了十二小时','已经过了 十二小时'],
    ['再等3 min.再说','再等四分钟再说',null],
    ['再等3 min.再说',{tentative:'再等三分钟再说'},null],
    ['再等3 min.再说','',null],
    ['再等1.5 min.再说','再等十五分钟再说',null],
    ['再等10 min.再说','再等一分钟再说',null],
    ['再等2 min.再说','再等两分钟再说',null],
    ['再等3 min.再说','再等三秒再说',null],
    ['昨天 10点','昨天十点',null],
    ['等3min.py','等三分钟',null],
    ['原始值是 1 min.','原始值是一分钟',null,true]
  ]
  for(const [text,raw,expected,missed=false] of samples){
    const r=new SentenceReview({read:async()=>raw})
    r.record(new Uint8Array(10400))
    const item={text,review:true,start:0,count:4800}
    const batch=r.update({...empty,segments:[item],missed})
    await turn()
    const row=batch.segments[0]||r.update(empty).segments[0]
    assert.equal(row.review,expected===null,text)
    assert.equal(row.text,expected??text)
    if(text==='再等3 min.再说'&&raw==='再等四分钟再说')assert.equal(row.alternate,raw)
    r.clear()
  }
})


test('an isolated ambient mark can appear and expire without waiting for a speech result',()=>{
  const s=scenario()
  const mic=s.mic[0]
  mic.report({phase:'listening',draft:''})
  s.call.monitor(true)
  const emit=n=>{while(n-->0)mic.frame(new Float32Array(320))}
  const transient=new Float32Array(320)
  transient.fill(.06,0,40)
  transient.fill(-.06,40,80)
  mic.frame(transient)
  emit(99)
  assert.equal(s.events.at(-1).marks.length,1)
  emit(1600)
  assert.equal(s.events.at(-1).marks.length,0)
  assert(!s.requests.length)
  s.call.close()
})
