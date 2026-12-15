import {watchTracks,stopTracks} from './voice-focus.mjs'

// Only this press owns the stream. Letting go during the operating system's
// permission prompt must not start a new recording after the prompt closes.
export async function holdAudio(turn,ready,open=opts=>navigator.mediaDevices.getUserMedia(opts),make=stream=>new MediaRecorder(stream)){
  const {signal}=turn.controller
  signal.throwIfAborted()
  const stream=await open({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false})
  let release
  try {
    signal.throwIfAborted()
    return await new Promise((resolve,reject)=>{
      const recorder=make(stream),pieces=[]
      let done=false,timer
      const fail=()=>finish(null)
      function finish(data) {
        if(done)return
        done=true
        signal.removeEventListener('abort',fail)
        clearTimeout(timer)
        turn.release=null
        recorder.onstop=recorder.onerror=recorder.ondataavailable=null
        pieces.length=0
        if(data)resolve(data)
        else reject(signal.reason||Error('无法录音，请检查麦克风。'))
      }
      signal.addEventListener('abort',fail,{once:true})
      release=watchTracks(stream,fail)
      if(done)return
      recorder.onerror=fail
      recorder.ondataavailable=e=>{if(!done)pieces.push(e.data)}
      recorder.onstop=() => {
        if(!turn.released||!pieces.length)return fail()
        finish(new Blob(pieces,{type:recorder.mimeType}))
      }
      turn.release=()=>{
        if(done||turn.released)return
        turn.released=true
        clearTimeout(timer)
        timer=setTimeout(fail,1800)
        try{recorder.stop()}catch{fail()}
      }
      try{
        recorder.start()
        timer=setTimeout(turn.release,14500)
        ready()
      }catch{fail()}
    })
  } finally {release?.();stopTracks(stream)}
}

// Local output only. Never substitute an unlisted or online voice.
export function readAloud(text,locale,turn,synth=speechSynthesis,make=s=>new SpeechSynthesisUtterance(s)) {
  return new Promise((resolve,reject)=>{
    const {signal}=turn.controller
    signal.throwIfAborted()
    const preferred=(locale||'zh-CN').split('-')[0].toLowerCase()
    const best=()=>synth.getVoices().find(v=>v.localService&&v.lang?.toLowerCase().split(/[-_]/)[0]===preferred)
    let waiting,limit,spoken=false,done=false
    const noVoice=()=>finish(Error('本机无法朗读，请查看文字。'))
    function finish(error) {
      if(done)return
      done=true
      signal.removeEventListener('abort',cancel)
      synth.removeEventListener('voiceschanged',say)
      clearTimeout(waiting);clearTimeout(limit)
      if(error && spoken)synth.cancel()
      if(error)reject(error)
      else resolve()
    }
    const cancel=()=>finish(signal.reason||new DOMException('Aborted','AbortError'))
    function say(){
      if(done||spoken||signal.aborted)return
      const voice=best()
      if(!voice)return
      clearTimeout(waiting)
      const u=make(text)
      u.voice=voice;u.lang=voice.lang
      u.onend=()=>finish()
      u.onerror=noVoice
      limit=setTimeout(noVoice,90000)
      spoken=true
      try{synth.speak(u)}catch{noVoice()}
    }
    signal.addEventListener('abort',cancel,{once:true})
    synth.addEventListener('voiceschanged',say)
    waiting=setTimeout(noVoice,1300)
    say()
  })
}
