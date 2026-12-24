import {SentenceReview} from './voice-review.mjs'
import {FinalCaptions,validCallId} from './live-captions.mjs'
import {startLocalStream} from './voice-stream.win.mjs'

// The renderer must keep the same visible composer, capture grant and device.
// Only explicit starts may open a microphone. Live audio never uses a cloud ASR.
export async function dictation(audio,id,args,context,create=startLocalStream){
  const {kind,token,data,seq}=args
  const current=()=>audio.pending.get(id)
  let entry=current(),claimed=false
  const ended=entry?.conversation||args.conversation?'通话已结束，录音不会自动恢复。':'听写已停止。已转写的文字保留在草稿。'
  const valid=()=>entry&&entry===current()&&!audio.holds.size&&!entry.ctl.signal.aborted&&entry.same()
  try{
    if(!validCallId(token))throw Error(ended)
    if(kind==='cancel')return !!entry?.same&&audio.cancel(id,token)
    if(kind==='start'){
      if(audio.holds.size)throw Error('录音授权已过期。')
      if(entry)throw Error('请先结束当前录音，再开启连续听写。')
      if(args.conversation&&context.focused?.()===false)throw Error('请切回通话窗口，再点开始连续通话。')
      if(!context.same())throw Error('对话或模型已切换，请重新进入。')
      entry={provider:context.screen?'local-screen':'local-dictation',kind:'loading',token,time:Date.now(),
        ctl:new AbortController(),same:context.same,roomKey:context.roomKey,seq:0}
      if(args.conversation!==undefined){
        if(context.screen||!context.roomKey||!validCallId(args.conversation)||args.confirmed!==true)throw Error(ended)
        entry.conversation=args.conversation
        entry.captions=new FinalCaptions()
        if(context.verifier)entry.review=new SentenceReview(context.verifier)
        entry.ctl.signal.addEventListener('abort',()=>{
          entry.captions.clear()
          entry.review?.clear()
        },{once:true})
      }
      audio.pending.set(id,entry)
      claimed=true
      entry.speech=create(context.language,entry.ctl.signal,!!entry.review,!!entry.conversation)
      await entry.speech.ready
      if(!valid())throw Error(ended)
      entry.kind='start';entry.time=Date.now()
      entry.timer=setTimeout(()=>audio.cancel(id,token),30000)
      entry.ctl.signal.addEventListener('abort',()=>clearTimeout(entry.timer),{once:true})
      return true
    }
    if(entry?.token!==token||!entry?.speech||!valid())throw Error(ended)
    if(kind==='capture'&&entry.kind==='start'&&audio.microphone(id)){
      entry.kind='stream'
      if(entry.conversation)context.prepare?.(entry)
    }else if(kind==='chunk'&&entry.kind==='stream'&&seq===entry.seq){
      if(!(data instanceof Uint8Array)||data.byteLength<2||data.byteLength>12800||data.byteLength%2)throw Error(ended)
      ++entry.seq
    }else if(kind==='finish'&&entry.kind==='stream'&&seq===entry.seq){
      entry.kind='finishing'
      clearTimeout(entry.timer)
      const response=await entry.speech.finish()
      if(!valid())throw Error(ended)
      audio.cancel(id,token)
      return response
    }else throw Error(ended)
    clearTimeout(entry.timer)
    entry.timer=setTimeout(()=>audio.cancel(id,token),5000)
    if(kind==='capture')return true
    entry.review?.record(data)
    const raw=entry.speech.push(data)
    const result=entry.review?entry.review.update(raw):raw
    return entry.captions?entry.captions.observe(result):result
  }catch(error){
    // A duplicate start (even the same token) did not acquire the grant.
    // Only its owner can tear down an already running stream.
    if((kind!=='start'||claimed)&&entry?.token===token&&entry===current()&&entry?.same)audio.cancel(id,token)
    throw error
  }finally{
    if(data instanceof Uint8Array)data.fill(0)
  }
}
