// Conversation-only, desktop-owned, transient. No execution tools, global
// history, cloud credentials, or file paths are arguments to the local model.
import {randomUUID} from 'node:crypto'
import {startAppMeter} from './app-sound.mjs'
import {localProfile} from './local-profile.mjs'
import {inspectModel,localRequest} from './local-transport.mjs'
import {hasSecret,redact} from './providers.mjs'
import {localTranscript,prepareCorrection} from './speech-window.mjs'
import {speechEnds} from './voice-playback.mjs'
import {supportsCorrection,correction,listeningLimit} from './voice-duplex.mjs'
import {localSpeech} from './voice-render.win.mjs'

const changed='对话或模型已切换，请重新进入。'
const offline='本机模型没有返回可用文本，请保留要点或稍后重试。'
const locale=s=>s.language||'zh-CN'
const modelFor=s=>s.provider==='local' && (!s.localService || s.localService.kind==='ollama') ? s.models?.local || '' : ''
const stamp=s=>JSON.stringify([s.project,s.chat,s.provider,s.models?.[s.provider],locale(s),modelFor(s)&&localProfile(s.localService,modelFor(s))])
const check=(row)=>{if(!row)throw Error(changed)}
function textOf(value) {
  if(typeof value!=='string'||!value.trim()||value.length>600||hasSecret(value)||/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(value))
    throw Error('请使用不含密钥的短句。')
  return value.trim()
}
export function talkMessages(history,text) {
  let left=1700-text.length
  const visible=[]
  for(const pair of [...history].reverse()){
    if(!pair.answer)continue
    if(visible.length>=6 || (left-=pair.question.length+pair.answer.length)<0) break
    visible.unshift({role:'user',content:pair.question},{role:'assistant',content:pair.answer})
  }
  return [{role:'system',content:'This is a private voice discussion. Reply in the language of the question, in two short spoken sentences. You have no tools or task authority. Do not claim to have executed, approved, stopped, saved or sent anything. Ask if essential context is missing.'},
    ...visible,{role:'user',content:text}]
}
export async function talkReply(service,messages,signal,checkModel=inspectModel,request=localRequest) {
  check(service.kind==='ollama'&&service.model)
  const info=await checkModel(service.model,service,signal)
  signal.throwIfAborted()
  const body={model:service.model,messages,stream:false,
    options:{...info.tuning?.options,num_ctx:Math.min(info.localContext||4096,4096),num_predict:256,temperature:0.25}}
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
  constructor({audio,state,active,stopTask,transcribe=localTranscript,reply=talkReply,render=localSpeech}){
    Object.assign(this,{audio,state,active,stopTask,transcribe,reply,render})
  }
  silence(room){
    room.playback?.control?.abort()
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
  mayDictate(id,key){
    const r=this.room
    return !!r&&r.key===key&&r.id===id&&!r.playback&&!r.turn&&this.verify()
  }
  close(){
    if(!this.room)return
    const grant=this.audio.pending.get(this.room.id)
    if(grant?.roomKey===this.room.key)this.audio.cancel(this.room.id,grant.token)
    this.interrupt(this.room)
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
      check(!this.audio.holds.size && s.chat && a.chat===s.chat && s.project===a.project)
      this.close()
      const key=randomUUID()
      this.room={id,key,scope:stamp(s),history:[],serial:0}
      return {key,model:modelFor(s)}
    }
    const room=this.room
    check(room && room.key===a.key && room.id===id && this.verify())
    if(a.kind==='end'){this.close();return true}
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
    if(a.kind==='renderSpeech'){
      const p=room.playback
      check(p?.duplex&&a.serial===p.serial&&!p.control)
      p.control=new AbortController()
      const sample=await this.render(p.answer,locale(s),p.control.signal)
      try{
        check(this.room===room&&this.verify()&&room.playback===p&&!p.control.signal.aborted)
        check(sample.segments.length===p.ends.length&&sample.segments.every((m,i)=>m.end===p.ends[i]))
        p.steps=sample.segments.map(m=>m.until)
        p.total=p.steps.at(-1)
        return sample
      }catch(e){sample.pcm?.fill(0);throw e}
    }
    if(a.kind==='heard'){
      const p=room.playback
      check(p&&p.serial===a.serial&&a.serial===room.serial&&p.ends[0]===a.end)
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
      // Deliberate two-click stop. This command cannot be synthesized by ASR,
      // model output, a saved note, or a mobile session.
      const entry=last()
      check(a.confirmed===true && a.turn && entry?.chat?.turns?.at(-1)?.id===a.turn)
      this.stopTask(s.chat)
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
    check(this.audio.pending.get(id)?.roomKey!==room.key)
    const over=a.kind==='talkOver'
    if(over){
      const p=room.playback
      check(p?.duplex&&p.steps?.length&&p.serial===a.serial&&!p.listening&&!room.turn&&a.confirmed===true)
      p.listening=true
      p.limit=listeningLimit(p.total,p.wholeReply)
    }else check((a.kind==='record'||a.kind==='ask') && Number.isSafeInteger(a.serial) && a.serial>room.serial)
    this.interrupt(room)
    const task={key:randomUUID(),serial:a.serial,type:a.kind,control:new AbortController()}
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
      const question=textOf(a.text)
      const service=localProfile(s.localService,model)
      let answer
      try {answer=await this.reply(service,talkMessages(room.history,question),signal)}
      catch {throw Error(offline)}
      check(!signal.aborted && this.room===room && room.turn===task && this.verify())
      const pair={question,answer:a.narrate===true?'':answer}
      if(a.narrate===true)room.playback={serial:a.serial,pair,answer,ends:speechEnds(answer),
        wholeReply:a.wholeReply===true&&a.duplex===true,
        duplex:a.duplex===true&&supportsCorrection(locale(s))&&process.platform==='win32'}
      room.history=[...room.history,pair].slice(-3)
      return answer
    } finally {if(room.turn===task)this.interrupt(room)}
  }
}
