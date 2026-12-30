// Conversation-only, desktop-owned, transient. No execution tools, global
// history, cloud credentials, or file paths are arguments to the local model.
import {voiceOptions,voiceAnswers,SpokenAnswer} from './voice-answers.mjs'
import {voiceQuestionLimit,validCallId,voiceIntent} from './live-captions.mjs'
import {randomUUID} from 'node:crypto'
import {startAppMeter} from './app-sound.mjs'
import {localProfile} from './local-profile.mjs'
import {inspectModel,localRequest} from './local-transport.mjs'
import {hasSecret,redact} from './providers.mjs'
import {localTranscript,prepareCorrection} from './speech-window.mjs'
import {speechEnds} from './voice-playback.mjs'
import {supportsCorrection,correction,listeningLimit} from './voice-duplex.mjs'
import {localSpeech,localNarrator,maxFrames} from './voice-render.win.mjs'

const changed='对话或模型已切换，请重新进入。'
const offline='本机模型没有返回可用文本，请保留要点或稍后重试。'
const locale=s=>s.language||'zh-CN'
const modelFor=s=>s.provider==='local' && (!s.localService || s.localService.kind==='ollama') ? s.models?.local || '' : ''
const stamp=s=>JSON.stringify([s.project,s.chat,s.provider,s.models?.[s.provider],locale(s),modelFor(s)&&localProfile(s.localService,modelFor(s))])
const check=(row)=>{if(!row)throw Error(changed)}
function textOf(value) {
  if(typeof value!=='string'||!value.trim()||value.length>voiceQuestionLimit||hasSecret(value)||/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(value))
    throw Error('请使用不含密钥的短句。')
  return value.trim()
}
// Silence before any reply often means a breath. A new utterance over
// a reply is different: an unacknowledged sentence is not evidence that the
// speaker is still dictating the old question. Keep the original lines in
// the transcript. Only join recognized user text, never an unplayed reply.
function changesTopic(text){
  return /^(?:(?:请|我们|那)?(?:换(?:一?个|下)?(?:问题|话题)|另一个问题|先不谈|先不说这个|上一句作废|重新来)|(?:new (?:topic|question)|change the subject|forget (?:that|my last question)|start over|never mind)\b)/iu.test(text)
}
function continuesQuestion(before,text,answered){
  const line=text.replace(/^[\s，。…,.]+/u,'')
  if(!line||changesTopic(line))return false
  // Explicit amendments still refer to the old question after playback
  // starts. Otherwise a fresh request takes priority even during warm-up.
  const amendment=/^(?:请)?(?:补充|接着|继续|另外还|只要|只需|限制在|限时|关于|再加|再说|再用|还有|还要|而且|并且|然后|其中|比如|例如|包括|加上|以及|但是|不对|我是说|我的意思是|改成|换成|换一种|用更|用中文|用英文|说得|说慢|不要|别动|刚才那|上一句)/u
  const extra=/^(?:and|also|but|about|including|with|i mean|make it|in (?:chinese|english)|more (?:simply|specifically)|to clarify)\b/iu
  if(amendment.test(line)||extra.test(line))return true
  if(/[?？]$/u.test(line)||/^(?:请|帮我|麻烦|我想问|为什么|怎么|什么是|如何|谁是|能否|(?:please|how|what|who|why|where|when|can you|could you|tell me)\b)/iu.test(line))return false
  return !answered||/(?:关于|例如|比如|包括|因为|分别是|主题是|我想说|我的问题是|\b(?:about|such as|including|because|and))[\s，,：:]*$/iu.test(before)
}

export function talkMessages(history,text) {
  let left=1700-text.length
  const visible=[]
  for(const pair of [...history].reverse()){
    if(!pair.answer)continue
    if(visible.length>=6 || (left-=pair.question.length+pair.answer.length)<0) break
    visible.unshift({role:'user',content:pair.question},{role:'assistant',content:pair.answer})
  }
  return [{role:'system',content:'This is a private voice discussion. Answer the latest question in its language, in one or two short spoken sentences. You have no tools, live information or task authority. Never invent current facts or claim to see a screen. Do not claim to have executed, approved, stopped, saved or sent anything. Ask if essential context is missing.'},
    ...visible,{role:'user',content:text}]
}
// Only a locally verified Ollama model can be warmed. No utterance, prompt or
// tool is attached. A partial sentence must not restart a cold model load.
export async function warmVoiceModel(service,signal,checkModel=inspectModel,request=localRequest){
  check(service.kind==='ollama'&&service.model)
  const info=await checkModel(service.model,service,signal)
  signal.throwIfAborted()
  const res=await request(service,'chat',signal,{model:service.model,options:voiceOptions(info),stream:false})
  let bytes=0
  for await(const part of res){
    signal.throwIfAborted()
    if((bytes+=part.length)>8192)throw Error(offline)
  }
}

export async function talkReply(service,messages,signal,checkModel=inspectModel,request=localRequest) {
  check(service.kind==='ollama'&&service.model)
  const info=await checkModel(service.model,service,signal)
  signal.throwIfAborted()
  const body={model:service.model,messages,stream:false,
    options:{...voiceOptions(info),num_predict:256,temperature:0.25}}
  if(info.levels.includes('none')&&info.levels.length>1)body.think=false
  const response=await request(service,'chat',signal,body)
  let size=0
  const chunks=[]
  for await(const chunk of response) {
    signal.throwIfAborted()
    if((size+=chunk.length)>32768)throw Error(offline)
    chunks.push(chunk)
  }
  signal.throwIfAborted()
  const data=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if(data.done!==true || data.done_reason==='length' || data.error || data.message?.tool_calls?.length
    || data.message?.role!=='assistant' || typeof data.message?.content!=='string')throw Error(offline)
  const text=redact(data.message.content.replace(/<think>[\s\S]*?<\/think>/gi,'').trim())
  if(!text||text.length>1400||/<\/?think\b/i.test(text)) throw Error(offline)
  return text
}

export class TalkService {
  constructor({audio,state,active,stopTask,kit,transcribe=localTranscript,reply=talkReply,render=localSpeech,warm=warmVoiceModel,stream=voiceAnswers}){
    Object.assign(this,{audio,state,active,stopTask,kit,transcribe,reply,render,warm,stream})
  }
  prepareNarrator(room,language){
    if(this.render!==localSpeech||process.platform!=='win32')return
    try{
      room.narrator??=localNarrator(language)
      room.narrator.warm()
    }catch{room.narrator?.close();room.narrator=null}
  }
  prepare(id,grant){
    if(!grant?.conversation||grant.kind!=='stream'||this.audio.pending.get(id)!==grant||
      grant.ctl.signal.aborted||!grant.same()||!this.mayDictate(id,grant.roomKey,grant.conversation)||this.active())return
    const s=this.state(),service=localProfile(s.localService,modelFor(s))
    if(grant.loading)return
    // Scope preparation to the capture, not to an individual model reply.
    // Failure only removes this optimization. A real turn reports the error.
    const signal=AbortSignal.any([grant.ctl.signal,AbortSignal.timeout(45000)])
    grant.loading=this.warm(service,signal).catch(()=>{})
    // Only an established, local live call can prepare the idle reader.
    // No words or audio are provided during preparation.
    this.prepareNarrator(this.room,locale(s))
  }
  silence(room){
    const p=room.playback
    clearTimeout(p?.timer)
    p?.control?.abort()
    p?.speech?.stream.return?.().catch(()=>{})
    room.playback=null
  }
  interrupt(room){
    const turn=room?.turn
    if(!turn)return
    room.turn=null
    clearTimeout(turn.timer)
    this.audio.cancel(room.id,turn.key)
    turn.control.abort()
  }
  // Native loss of focus may precede the next PCM block, or a queued
  // renderer blur. Revoke this conversation now, even if focus is restored
  // before the next block. Leave manual typed notes and unrelated grants alone.
  blur(id){
    const room=this.room
    if(!room||room.id!==id)return
    const entry=this.audio.pending.get(id)
    const grant=entry?.roomKey===room.key&&entry.conversation?entry:null
    const conversation=grant?.conversation||room.turn?.conversation||room.playback?.conversation
    if(!conversation)return
    if(grant)this.audio.cancel(id,grant.token)
    if(room.turn?.conversation===conversation)this.interrupt(room)
    if(room.playback?.conversation===conversation)this.silence(room)
    return {type:'voiceBlur',conversation,key:room.key}
  }
  mayDictate(id,key,conversation){
    const r=this.room
    if(!r||r.key!==key||r.id!==id||!this.verify())return false
    if(conversation===undefined)return !r.playback&&!r.turn
    const s=this.state()
    return validCallId(conversation)&&!!modelFor(s)&&supportsCorrection(locale(s))&&
      (!r.turn||r.turn.conversation===conversation)&&(!r.playback||r.playback.conversation===conversation)
  }
  close(){
    if(!this.room)return
    const grant=this.audio.pending.get(this.room.id)
    if(grant?.roomKey===this.room.key)this.audio.cancel(this.room.id,grant.token)
    this.interrupt(this.room)
    this.kit?.close()
    this.room.narrator?.close()
    this.room.meter?.stop()
    this.silence(this.room)
    this.room.history.length=0
    this.room=null
  }
  verify(){
    const r=this.room
    if(r && (this.audio.holds.size || stamp(this.state())!==r.scope)){this.close();return false}
    return !!r
  }
  async handle(id,a={}){
    const s=this.state()
    if(a.kind==='open'){
      check(!this.audio.holds.size && (s.chat||(!s.chat&&a.scratch===true)) && a.chat===s.chat && s.project===a.project)
      this.close()
      const key=randomUUID()
      this.room={id,key,scope:stamp(s),history:[],serial:0}
      return {key,model:modelFor(s)}
    }
    const room=this.room
    check(room && room.key===a.key && room.id===id && this.verify())
    if(a.kind==='end'){this.close();return true}
    if(a.kind==='kit'){
      check(this.kit&&modelFor(s)&&['zh','zh-CN'].includes(locale(s)))
      if(a.action==='status')return this.kit.status
      if(a.action==='off')return this.kit.close()
      check(a.confirmed===true&&!this.audio.pending.has(id)&&!room.playback&&!room.turn)
      if(a.action==='load')return this.kit.use(false)
      check(a.action==='download'&&this.kit.status.phase==='missing')
      return this.kit.use(true)
    }
    if(a.kind==='sources'){
      room.meter?.stop()
      const meter=room.meter=startAppMeter()
      const sources=await meter.list
      check(this.room===room&&room.meter===meter&&this.verify())
      return sources
    }
    if(a.kind==='listen'){
      const meter=room.meter
      check(meter&&a.confirmed===true)
      await meter.select(a.id)
      check(this.room===room&&room.meter===meter&&this.verify())
      return meter.read()
    }
    if(a.kind==='appCaption'){
      const meter=room.meter
      check(meter&&a.confirmed===true&&meter.read().id===a.id)
      const text=await meter.caption(a.id,locale(s))
      check(this.room===room&&room.meter===meter&&this.verify()&&meter.read().id===a.id)
      return {id:a.id,text}
    }
    if(a.kind==='level'){
      check(room.meter)
      const value=room.meter.read()
      check(value.id===a.id)
      return value
    }
    if(a.kind==='unlisten'){
      room.meter?.stop()
      room.meter=null
      return true
    }
    if(a.kind==='nextSpeech'){
      const p=room.playback
      check(p?.speech&&p.serial===a.serial&&p.serial===room.serial&&!p.speech.pending&&
        !p.speech.segment&&p.speech.index===a.part)
      let sample
      try{
        sample=await p.speech.read(a.part)
        check(this.room===room&&this.verify()&&room.playback===p&&!p.control.signal.aborted)
        p.answer=p.speech.text
        if(sample.done)this.silence(room)
        return sample
      }catch{
        sample?.pcm?.fill(0)
        if(room.playback===p)this.silence(room)
        throw Error(offline)
      }
    }
    if(a.kind==='renderSpeech'){
      const p=room.playback
      check(p?.duplex&&a.serial===p.serial&&!p.control)
      p.control=new AbortController()
      let sample
      try{
        sample=await (room.narrator&&p.conversation?room.narrator.render(p.answer,p.control.signal):
          this.render(p.answer,locale(s),p.control.signal))
        check(this.room===room&&this.verify()&&room.playback===p&&!p.control.signal.aborted)
        const {pcm,segments}=sample
        check(pcm instanceof Uint8Array&&pcm.length>0&&pcm.length<=maxFrames*2&&pcm.length%2===0)
        check(Array.isArray(segments)&&segments.length===p.ends.length&&segments.every((m,i)=>
          m.end===p.ends[i]&&Number.isSafeInteger(m.until)&&m.until>(i?segments[i-1].until:0))&&
          segments.at(-1)?.until===pcm.length/2)
        p.steps=sample.segments.map(m=>m.until)
        p.total=p.steps.at(-1)
        return sample
      }catch{
        if(sample?.pcm instanceof Uint8Array)sample.pcm.fill(0)
        if(room.playback!==p)throw Error(changed)
        this.silence(room)
        throw Error('本机朗读不可用，回复已显示为文字。')
      }
    }
    if(a.kind==='heard'){
      const p=room.playback
      check(p&&p.serial===a.serial&&a.serial===room.serial)
      if(p.speech){
        p.pair.answer=p.speech.acknowledge(a)
        return true
      }
      check(p.ends[0]===a.end)
      if(p.duplex){
        check(p.steps?.length&&Number.isSafeInteger(a.through)&&a.through>=p.steps[0]&&a.through<=p.total
          &&a.through>=(p.through||0))
        p.through=a.through;p.steps.shift()
      }
      p.pair.answer=p.answer.slice(0,p.ends.shift())
      if(!p.ends.length)room.playback=null
      return true
    }
    if(a.kind==='silence'){
      if(room.playback?.serial===a.serial)this.silence(room)
      return true
    }
    const last=()=>this.active(s.chat)
    if(a.kind==='stopTask'){
      // The labelled stop button is the confirmation. This command cannot be synthesized by ASR,
      // model output, a saved note, or a mobile session.
      const entry=last()
      check(s.chat && a.confirmed===true && a.turn && entry?.chat?.turns?.at(-1)?.id===a.turn)
      if(room.stoppedTurn===a.turn)return true
      this.stopTask(s.chat)
      room.stoppedTurn=a.turn
      return true
    }
    if(a.kind==='interrupt'){
      if(room.turn?.serial===a.serial)this.interrupt(room)
      return true
    }
    if(a.kind==='capturing'){
      const task=room.turn,grant=this.audio.pending.get(id)
      check(task?.type==='talkOver'&&task.serial===a.serial&&grant?.token===task.key&&grant.kind==='start'
        &&this.audio.microphone(id)&&!task.control.signal.aborted)
      // Existing tracks keep their own lifetime. No additional getUserMedia.
      grant.kind='local-frames'
      // One activation, one fixed deadline. No follow-up can reopen the microphone.
      const limit=room.playback.limit
      task.expires=performance.now()+limit
      task.maxBytes=limit*32
      task.bytes=0
      clearTimeout(task.timer)
      task.timer=setTimeout(()=>{if(room.turn===task)this.interrupt(room)},limit)
      task.timer.unref?.()
      if(this.transcribe===localTranscript)task.recognize=prepareCorrection(locale(s),task.control.signal,limit)
      return true
    }
    if(a.kind==='caption'){
      const task=room.turn
      const over=task?.type==='talkOver'
      let retained=false,accepted=false
      const grant=this.audio.pending.get(id)
      try {
        check((over||task?.type==='record') && task.serial===a.serial)
        accepted=true
        task.type='caption'
        if(over){
          check(performance.now()<task.expires&&a.wav instanceof Uint8Array&&a.wav.length>=44)
          task.bytes+=a.wav.length-44
          check(task.bytes<=task.maxBytes)
        }
        check(grant?.token===task.key && grant.kind===(over?'local-frames':'start') && !task.control.signal.aborted)
        grant.kind='caption'
        const caption=await (task.recognize?task.recognize(a.wav):this.transcribe(a.wav,locale(s),task.control.signal,over))
        check(this.verify() && this.room===room && room.turn===task && !task.control.signal.aborted)
        if(over)check(performance.now()<task.expires)
        const p=room.playback
        check(this.audio.pending.get(id)===grant&&grant.kind==='caption')
        if(over&&a.continuous===true&&p?.duplex&&p.serial===task.serial&&p.steps?.length&&
            !correction(caption,p.answer)&&performance.now()<task.expires&&task.bytes<task.maxBytes){
          task.type='talkOver'
          grant.kind='local-frames'
          retained=true
          // A filler, echo, or uncertain fragment is never a draft.
          return {uncertain:!!caption.uncertain,continueListening:true}
        }
        // Not appended to history. Only a later explicit, reviewed request can
        // include text in a model input or user-controlled note.
        return caption
      } finally {
        if(a.wav instanceof Uint8Array)a.wav.fill(0)
        if(accepted&&!retained&&room.turn===task)this.interrupt(room)
      }
    }
    const grant=this.audio.pending.get(id)
    const conversation=a.conversation
    if(conversation!==undefined){
      check(a.kind==='ask'&&a.text===undefined&&a.narrate===true&&a.duplex===true&&
        this.mayDictate(id,room.key,conversation)&&grant?.roomKey===room.key&&grant.conversation===conversation&&
        grant.kind==='stream'&&grant.token===a.token&&grant.captions&&!grant.ctl.signal.aborted&&grant.same())
    }else check(grant?.roomKey!==room.key)
    const over=a.kind==='talkOver'
    if(over){
      const p=room.playback
      check(p?.duplex&&!p.conversation&&p.steps?.length&&p.serial===a.serial&&!p.listening&&!room.turn&&a.confirmed===true)
      p.listening=true
      p.limit=listeningLimit(p.total,p.wholeReply)
    }else check((a.kind==='record'||a.kind==='ask') && Number.isSafeInteger(a.serial) && a.serial>room.serial)
    let caption,joined
    if(conversation){
      if(a.choice!==undefined){
        check(a.confirmed===true&&a.previous===undefined&&!room.turn&&!room.playback)
        caption=textOf(grant.captions.claimReview(a.ids,a.choice))
      }else caption=textOf(grant.captions.claim(a.ids))
      check(voiceIntent(caption,room.playback?.answer)==='ask')
      // If the speaker continues before hearing any complete sentence, keep
      // the unfinished user request, never the model's unheard answer. An
      // explicit stop, a stale serial or a new call cannot revive it.
      const old=room.turn||room.playback
      if(old?.conversation===conversation&&old.serial===a.previous&&!old.pair?.answer){
        const prefix=old.question||old.pair?.question
        if(prefix&&continuesQuestion(prefix,caption,!!old.answer)){
          if(prefix.length+1+caption.length>1200)throw Error('长段已留在通话中，请分段提问。')
          caption=prefix+'\n'+caption
          joined=old.serial
        }
      }
    }
    this.interrupt(room)
    const task={key:randomUUID(),serial:a.serial,type:a.kind,conversation,control:new AbortController()}
    if(!over)this.silence(room)
    room.serial=a.serial
    room.turn=task
    const {signal}=task.control
    task.timer=setTimeout(()=>{if(room.turn===task)this.interrupt(room)},a.kind==='ask'?90000:35000)
    task.timer.unref?.()
    if(a.kind==='record'||over){
      if(process.platform!=='win32' || this.audio.pending.has(id)){
        this.interrupt(room)
        throw Error('本机听写不可用，请改用文字。')
      }
      this.audio.pending.set(id,{kind:'start',provider:'local-dictation',time:Date.now(),token:task.key,ctl:task.control})
      return true
    }
    try{
      const model=modelFor(s)
      if(!model)throw Error('问答需要先选择本机 Ollama 模型。')
      if(this.active())throw Error('本机模型正在处理任务，请稍后再问。')
      const question=caption??textOf(a.text)
      if(conversation)task.question=question
      const context=conversation&&changesTopic(question)?[]:room.history
      const service=localProfile(s.localService,model)
      if(conversation)this.prepareNarrator(room,locale(s))
      let answer
      if(conversation&&grant.loading){
        await grant.loading
        check(!signal.aborted&&this.room===room&&room.turn===task&&this.verify()&&
          !grant.ctl.signal.aborted&&this.audio.pending.get(id)===grant&&grant.same())
        if(this.active())throw Error('本机模型正在处理任务，请稍后再问。')
      }
      if(conversation&&a.streaming===true){
        const control=new AbortController(),pair={question,answer:''}
        const stream=this.stream(service,talkMessages(context,question),control.signal)
        const render=(value,signal)=>room.narrator?room.narrator.render(value,signal):this.render(value,locale(s),signal)
        const speech=new SpokenAnswer(stream,render,control.signal)
        const p=room.playback={serial:a.serial,conversation,pair,answer:'',speech,control}
        p.timer=setTimeout(()=>{if(room.playback===p)this.silence(room)},150000)
        p.timer.unref?.()
        room.history=[...context.filter(item=>item.answer),pair].slice(-3)
        return joined?{streaming:true,joined}:{streaming:true}
      }
      try {answer=await this.reply(service,talkMessages(context,question),signal)}
      catch {throw Error(offline)}
      check(!signal.aborted && this.room===room && room.turn===task && this.verify())
      const pair={question,answer:a.narrate===true?'':answer}
      if(a.narrate===true)room.playback={serial:a.serial,conversation,pair,answer,ends:speechEnds(answer),
        wholeReply:a.wholeReply===true&&a.duplex===true,
        duplex:a.duplex===true&&supportsCorrection(locale(s))&&process.platform==='win32'}
      room.history=[...context.filter(item=>item.answer),pair].slice(-3)
      return answer
    } finally {if(room.turn===task)this.interrupt(room)}
  }
}
