import {redact} from './providers.mjs'
import {inspectModel,localRequest} from './local-transport.mjs'
import {punctuationOnly,speechEnds} from './voice-playback.mjs'

export const voiceOptions=info=>({...info.tuning?.options,num_ctx:Math.min(info.localContext||4096,4096)})
const invalid=()=>Error('本机模型没有返回可用文本，请保留要点或稍后重试。')

// Stream only full sentences across the speech boundary. Provider thinking,
// initial partial words and incomplete responses are not playback receipts.
async function* records(source,signal){
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let buffer='',size=0
  for await(const bytes of source){
    signal.throwIfAborted()
    if((size+=bytes.byteLength)>524288)throw invalid()
    buffer+=decoder.decode(bytes,{stream:true})
    let end
    while((end=buffer.indexOf('\n'))>=0){
      const line=buffer.slice(0,end).trim()
      buffer=buffer.slice(end+1)
      if(line.length>32768)throw invalid()
      if(line)yield JSON.parse(line)
    }
    if(buffer.length>32768)throw invalid()
  }
  buffer+=decoder.decode()
  if(buffer.trim())yield JSON.parse(buffer)
}

function nextBreak(body,final){
  // A full stop inside a decimal or domain is not a sentence boundary.
  const stop=/[。！？!?；;\n]+|[.]+(?=\s)/u.exec(body)
  if(stop)return stop.index+stop[0].length
  return final?body.length:0
}
export async function* voiceAnswers(service,messages,signal,inspect=inspectModel,request=localRequest){
  if(service.kind!=='ollama'||!service.model)throw invalid()
  const info=await inspect(service.model,service,signal)
  signal.throwIfAborted()
  const body={model:service.model,messages,stream:true,
    options:{...voiceOptions(info),num_predict:256,temperature:0.25}}
  if(info.levels.includes('none')&&info.levels.length>1)body.think=false
  const source=await request(service,'chat',signal,body)
  let finished=false,pending='',chars=0,count=0
  for await(const packet of records(source,signal)){
    signal.throwIfAborted()
    const m=packet.message
    if(finished||packet.error||typeof packet.done!=='boolean'||m?.role!=='assistant'||
      m.tool_calls?.length||typeof m.content!=='string'||packet.done_reason==='length')throw invalid()
    if((chars+=m.content.length)>16384)throw invalid()
    pending+=m.content
    finished=packet.done
    // Some older models put private reasoning inline. Hold it until its
    // closing tag instead of forwarding a fragment to either UI or speaker.
    pending=pending.replace(/<think>[\s\S]*?<\/think>/gi,'')
    if(/<\/?think\b/i.test(pending)){
      if(finished)throw invalid()
      continue
    }
    let n
    while((n=nextBreak(pending,finished))>0){
      const text=redact(pending.slice(0,n))
      pending=pending.slice(n)
      if(!text.trim())continue
      if(++count>64||text.length>1400||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/u.test(text))throw invalid()
      yield text
      signal.throwIfAborted()
    }
  }
  if(!finished||!count)throw invalid()
}

// A single in-flight utterance binds the PCM boundaries, sentence offsets and
// receipt to a turn. No new batch can overtake a pending acknowledgement.
export class SpokenAnswer {
  constructor(stream,render,signal){
    Object.assign(this,{stream,render,signal})
    this.index=0
    this.text=''
    this.heard=''
    this.silent=false
  }
  async read(index){
    if(index!==this.index||this.pending||this.segment||this.finished)throw invalid()
    this.signal.throwIfAborted()
    this.pending=true
    let sample
    try{
      const {done,value}=await this.stream.next()
      this.signal.throwIfAborted()
      if(done){this.finished=true;return {done:true}}
      if(!value||this.text.length+value.length>1400)throw invalid()
      const offset=this.text.length
      this.text+=value
      // A closing quote or repeated stop may arrive in its own packet.
      // Display it without rendering silence or inventing a receipt.
      if(punctuationOnly(value)){
        this.index++
        return {part:index,text:value,punctuation:true}
      }
      if(!this.silent){
        try{sample=await this.render(value,this.signal)}
        catch{this.silent=true}
      }
      this.signal.throwIfAborted()
      if(!this.silent){
        const ends=speechEnds(value)
        const length=sample?.pcm?.length/2
        let last=0
        if(!ends.length||!Number.isSafeInteger(length)||length<=0||
          sample?.segments?.length!==ends.length||!sample.segments.every((s,i)=>{
            if(s.end!==ends[i]||!Number.isSafeInteger(s.until)||s.until<=last)return false
            last=s.until
            return true
          })||last!==length)throw invalid()
        this.segment={index,offset,ends,steps:sample.segments.map(m=>m.until),length,through:0}
      }
      this.index++
      return {part:index,text:value,silent:this.silent,...sample}
    }catch(e){
      sample?.pcm?.fill(0)
      throw e
    }finally{this.pending=false}
  }
  acknowledge({part,end,through}){
    const s=this.segment
    this.signal.throwIfAborted()
    if(!s||s.index!==part||s.ends[0]!==end||!Number.isSafeInteger(through)||
      through<s.steps[0]||through>s.length||through<s.through)throw invalid()
    s.through=through
    this.heard=this.text.slice(0,s.offset+end)
    s.steps.shift()
    s.ends.shift()
    if(!s.ends.length)this.segment=null
    return this.heard
  }
}
