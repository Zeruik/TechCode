// Conversation-only, desktop-owned, transient. No execution tools, global
// history, cloud credentials, or file paths are arguments to the local model.
import {randomUUID} from 'node:crypto'
import {localProfile} from './local-profile.mjs'
import {inspectModel,localRequest} from './local-transport.mjs'
import {hasSecret,redact} from './providers.mjs'
import {localTranscript} from './speech-window.mjs'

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
  constructor({audio,state,active,stopTask,transcribe=localTranscript,reply=talkReply}){
    Object.assign(this,{audio,state,active,stopTask,transcribe,reply})
  }
  interrupt(room){
    const turn=room?.turn
    if(!turn)return
    room.turn=null
    clearTimeout(turn.timer)
    this.audio.cancel(room.id,turn.key)
    turn.control.abort()
  }
  close(){
    if(!this.room)return
    this.interrupt(this.room)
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
    if(a.kind==='caption'){
      const task=room.turn
      check(task?.type==='record' && task.serial===a.serial)
      task.type='caption'
      const grant=this.audio.pending.get(id)
      try {
        check(grant?.token===task.key && grant.kind==='start' && !task.control.signal.aborted)
        grant.kind='caption'
        const caption=await this.transcribe(a.wav,locale(s),task.control.signal)
        check(this.verify() && this.room===room && room.turn===task && !task.control.signal.aborted)
        // Not appended to history. Only a later explicit, reviewed request can
        // include text in a model input or user-controlled note.
        return caption
      } finally {
        if(a.wav instanceof Uint8Array)a.wav.fill(0)
        if(room.turn===task)this.interrupt(room)
      }
    }
    check((a.kind==='record'||a.kind==='ask') && Number.isSafeInteger(a.serial) && a.serial>room.serial)
    this.interrupt(room)
    const task={key:randomUUID(),serial:a.serial,type:a.kind,control:new AbortController()}
    room.serial=a.serial
    room.turn=task
    const {signal}=task.control
    task.timer=setTimeout(()=>{if(room.turn===task)this.interrupt(room)},a.kind==='record'?35000:90000)
    task.timer.unref?.()
    if(a.kind==='record'){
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
      room.history=[...room.history,{question,answer}].slice(-3)
      return answer
    } finally {if(room.turn===task)this.interrupt(room)}
  }
}
