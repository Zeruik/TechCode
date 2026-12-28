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

function joinPoint(first,next,zh){
  const stop=/[。！？.!?；;：:]$/u.test(first)
  return first+(zh?(stop?'':'。'):(stop?' ':'. '))+next
}

// When no length was requested, allow reading time for every page. The
// renderer uses the actual speech samples to place the cuts.
export function readingTime(slides){
  const seconds=slides.reduce((sum,s)=>{
    const text=s.bullets.join(' ')||s.title
    return sum+Math.max(3.2,.65+words(text)/(/\p{Script=Han}/u.test(text)?3.85:11))
  },0)
  return Math.min(60,Math.max(5,Math.ceil(seconds)))
}

export function chooseNarration(slides,duration){
  const text=slides.map(s=>s.title+' '+s.bullets.join(' ')).join(' ')
  const zh=/\p{Script=Han}/u.test(text)
  const language=zh?'zh':'en'
  if(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Arabic}]/u.test(text))
    throw signalFailure(unavailable)
  const ideal=duration/slides.length*(zh?4.2:12)
  // Share the budget across scenes. Keep one complete point per scene
  // before adding details, in order. Never truncate a spoken sentence.
  const total=ideal*slides.length
  const lines=slides.map(s=>s.bullets[0]||s.title)
  let used=lines.reduce((sum,line)=>sum+words(line),0)
  if(used>total*1.15){
    const shorter=slides.map((s,i)=>({i,saved:words(lines[i])-words(s.title)}))
      .sort((a,b)=>b.saved-a.saved)
    for(const {i,saved} of shorter){
      if(used<=total*1.12||saved<=0)break
      lines[i]=slides[i].title
      used-=saved
    }
  }else{
    const taken=slides.map(()=>1)
    for(let n=1;slides.some(s=>s.bullets.length>n);n++){
      for(const [i,s] of slides.entries()){
        if(taken[i]!==n||!s.bullets[n])continue
        const extra=words(s.bullets[n])
        if(used+extra>total*1.03)continue
        lines[i]=joinPoint(lines[i],s.bullets[n],zh)
        used+=extra
        taken[i]++
      }
    }
  }
  const ratio=used/total
  return {language,lines,speed:ratio>1.12?3:ratio>.92?2:ratio>.8?1:0}
}
export async function narrateStory(plan,signal,speaker=localNarrator){
  const {slides,fps}=plan
  const limit=plan.fitDuration?60*fps:plan.frames
  const {language,lines,speed}=chooseNarration(slides,plan.frames/fps)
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
        if(total>rate*limit/fps)throw signalFailure(long)
      }finally{pcm.fill(0)}
    }
    signal.throwIfAborted()
    const spans=chunks.map(a=>Math.max(Math.ceil(fps*1.45),Math.ceil((a.length/rate+.28)*fps)))
    const needed=spans.reduce((n,v)=>n+v,0)
    const frames=plan.fitDuration?Math.max(plan.frames,Math.ceil(needed/fps)*fps):plan.frames
    if(frames>limit)throw signalFailure(long)
    const free=frames-needed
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
