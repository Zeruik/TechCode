import {localNarrator} from './voice-render.win.mjs'

// Offline text-to-speech only. No audio endpoint, microphone, SSML or file is opened.
const rate=16000
const unavailable='当前没有合适的本地旁白声音。可改用无声视频。'
const long='完整旁白放不进指定时长。请延长视频或改用无声视频。'
const signalFailure=message=>Object.assign(Error(message),{voice:true})
function crop(pcm){
  if(!(pcm instanceof Uint8Array)||pcm.length<32||pcm.length%2)throw signalFailure(unavailable)
  const samples=new Int16Array(pcm.buffer,pcm.byteOffset,pcm.byteLength/2)
  const sound=v=>Math.abs(v)>35
  const first=samples.findIndex(sound),last=samples.findLastIndex(sound)
  if(first<0||last-first<rate*.06)throw signalFailure(unavailable)
  return samples.slice(Math.max(0,first-960),last+1+1600)
}
function words(s){
  return s.replace(/[.?! ，、。！？…：；：—,:;、]/gu,'').length
}

export function chooseNarration(slides,duration){
  const text=slides.map(s=>s.title+' '+s.bullets.join(' ')).join(' ')
  const zh=/\p{Script=Han}/u.test(text)
  const language=zh?'zh':'en'
  if(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}]/u.test(text))
    throw signalFailure(unavailable)
  const ideal=duration/slides.length*(zh?4.2:12)
  const lines=slides.map(s=>{
    const a=s.bullets[0]
    if(a&&s.bullets.length===1&&words(a)<ideal*1.23)return a
    if(a&&words(s.title)>ideal&&words(a)<words(s.title))return a
    return s.title
  })
  const ratio=lines.reduce((sum,v)=>sum+words(v),0)/(ideal*lines.length)
  return {language,lines,speed:ratio>1.12?3:ratio>.92?2:ratio>.8?1:0}
}
export async function narrateStory(plan,signal,speaker=localNarrator){
  const {slides,frames,fps}=plan
  const {language,lines,speed}=chooseNarration(slides,frames/fps)
  const chunks=[]
  let engine
  try{
    signal.throwIfAborted()
    engine=speaker(language,speed)
    let total=0
    for(const line of lines){
      signal.throwIfAborted()
      const {pcm}=await engine.render(line,signal)
      try{
        const samples=crop(pcm)
        chunks.push(samples)
        total+=samples.length
        if(total>rate*frames/fps)throw signalFailure(long)
      }finally{pcm.fill(0)}
    }
    signal.throwIfAborted()
    const spans=chunks.map(a=>Math.max(Math.ceil(fps*1.45),Math.ceil((a.length/rate+.28)*fps)))
    const free=frames-spans.reduce((n,v)=>n+v,0)
    if(free<0)throw signalFailure(long)
    const pcm=new Int16Array(Math.round(rate*frames/fps)),cuts=[0]
    for(let i=0;i<chunks.length;i++){
      const size=spans[i]+Math.floor((i+1)*free/chunks.length)-Math.floor(i*free/chunks.length)
      const start=cuts[i]
      const offset=Math.min(.35,(size/fps-chunks[i].length/rate)*.43)
      pcm.set(chunks[i],Math.round((start/fps+offset)*rate))
      cuts.push(start+size)
    }
    return {pcm:new Uint8Array(pcm.buffer),cuts}
  }catch(e){
    signal.throwIfAborted()
    throw e.voice?e:signalFailure(unavailable)
  }finally{
    for(const chunk of chunks)chunk.fill(0)
    engine?.close()
  }
}
