// Optional one-reply headphone test. No background recording, cloud
// adapter, automatic submission, command dispatch or replay on recovery.
import {NearSpeech,PlaybackLedger,correction,rate,listeningLimit} from './voice-duplex.mjs'
import {watchTracks,stopTracks} from './voice-focus.mjs'

const missing=()=>Error('当前音频设备不支持插话，请用按住说。')
const lost=()=>Error('声音设备或音频时钟已变化，请重新提问。')
const ignore=()=>{}
export async function listenDuringReply(turn,text,send,onStatus){
  const signal=turn.controller.signal
  const identity={},mic=new AbortController()
  let near=new NearSpeech(),waiting=null,activeWav=null
  let audio,pcm,samples,buffer,device,input,scope,poll,expiry,cap,releaseTracks
  let ledger,output,gain,start,queued=Promise.resolve(),tail,finish,fail
  let listening=false,decoding=false,out=false,done=false,candidate=null,error
  const finished=new Promise((resolve,reject)=>{finish=resolve;fail=reject})
  // A device can be revoked while getUserMedia is still opening.
  finished.catch(ignore)
  const notify=()=>{if(!done&&!signal.aborted)onStatus({listening,decoding,out,lowered:near.ducked})}
  function dropStream(){
    clearTimeout(expiry)
    releaseTracks?.();releaseTracks=null
    stopTracks(device);device=null
    input?.disconnect()
    if(scope){
      scope.port.onmessage=null;scope.onprocessorerror=null
      scope.port.postMessage('end')
      scope.port.close();scope.disconnect()
      scope=null
    }
    listening=false
    waiting?.fill(0);waiting=null
    activeWav?.fill(0);activeWav=null
    near.clear()
  }
  function endInput(){
    if(mic.signal.aborted)return
    mic.abort()
    dropStream();decoding=false
    send('interrupt').catch(ignore)
    notify();settle()
  }
  function endOutput(){
    if(!out)return
    out=false;clearInterval(poll);clearTimeout(tail);ledger.close()
    // Stop the local source before making IPC calls. An ended event or
    // delayed acknowledgement never queues audio.
    output.onended=null
    try{gain.gain.cancelScheduledValues(0);gain.gain.value=0;output.stop()}catch{}
    output.disconnect();gain.disconnect()
    notify();settle()
  }
  function settle(){
    if(done||out||listening||decoding)return
    done=true
    queued.then(()=>finish({candidate,error}),fail)
  }
  function abort(e){
    if(done)return
    done=true
    endOutput();endInput()
    fail(e instanceof Error?e:lost())
  }
  function check(){
    signal.throwIfAborted()
    if(done||document.hidden||audio.state!=='running')throw lost()
  }
  function lower(speaking){
    if(!out)return
    gain.gain.cancelScheduledValues(audio.currentTime)
    gain.gain.setTargetAtTime(speaking ? .18 : 1,audio.currentTime,.008)
  }
  function observe(){
    if(!out)return ledger.played
    check()
    const {contextTime}=audio.getOutputTimestamp()
    if(!Number.isFinite(contextTime)||contextTime<0)throw lost()
    const frame=Math.max(0,Math.min(samples.length,Math.floor((contextTime-start)*rate)))
    // Account only for complete, timestamped boundaries. A suspended or
    // prematurely ended graph supplies no proof of the unheard suffix.
    for(const msg of ledger.update(identity,'played',frame)){
      queued=queued.then(()=>{signal.throwIfAborted();return send('heard',msg)})
      queued.catch(abort)
    }
    if(frame===samples.length){
      endOutput()
      if(listening&&(turn.wholeReply||!near.ducked&&!decoding))endInput()
    }
    return frame
  }
  // The worklet stays on the original track. While the local recognizer
  // checks a short phrase, retain at most one following candidate in RAM.
  // Do not reopen the device, extend its lease or pass a filler to the model.
  async function caption(){
    const wav=near.take()
    near=new NearSpeech(near.next)
    if(decoding){
      if(waiting){wav.fill(0);throw lost()}
      waiting=wav
      return
    }
    decoding=true;activeWav=wav;notify()
    try{
      for(;;){
        const result=await send('caption',{wav:activeWav,continuous:true})
        activeWav?.fill(0);activeWav=null
        if(done||mic.signal.aborted)return
        check()
        if(result?.continueListening&&out&&!turn.noMic&&document.hasFocus()){
          if(waiting){activeWav=waiting;waiting=null;continue}
          decoding=false
          lower(near.ducked);notify()
          return
        }
        if(correction(result,text)){
          candidate=result;error=undefined
          endOutput()
        }else if(result?.uncertain){
          error='听到声音但无法确定说话内容。请按住说。'
        }else if(!result?.continueListening){
          error='本次未确认插话，可按住说。'
        }
        break
      }
    }catch{
      if(!mic.signal.aborted)error='插话未识别，请用按住说。'
    }finally{
      if(decoding&&!mic.signal.aborted){lower(false);endInput()}
    }
  }
  function read(e){
    const {block,seq,overrun}=e.data||{}
    try{
      if(!listening||signal.aborted||done)return
      if(overrun)throw lost()
      const frame=observe()
      if(!listening)return
      const action=near.push(seq,block,samples,frame)
      scope.port.postMessage('read')
      if(action==='lower'||action==='raise'){lower(decoding||action==='lower');notify()}
      if(action==='check')caption().catch(abort)
    }catch(e){abort(e)}
    finally{block?.fill(0)}
  }
  signal.throwIfAborted()
  signal.addEventListener('abort',abort,{once:true})
  try{
    const prepared=await send('renderSpeech')
    pcm=prepared.pcm
    signal.throwIfAborted()
    if(!(pcm instanceof Uint8Array)||pcm.byteLength%2!==0||!pcm.byteLength)throw missing()
    ledger=new PlaybackLedger(identity,prepared.segments,pcm.byteLength/2)
    ledger.update(identity,'received',ledger.total)
    audio=new AudioContext({sampleRate:rate,latencyHint:'interactive'})
    if(!audio.audioWorklet||typeof audio.getOutputTimestamp!=='function'||audio.sampleRate!==rate)throw missing()
    await audio.audioWorklet.addModule('./worker-voice.js')
    signal.throwIfAborted()
    await audio.resume()
    check()
    audio.onstatechange=()=>{if(!done&&audio.state!=='running')abort(lost())}
    buffer=audio.createBuffer(1,ledger.total,rate)
    samples=buffer.getChannelData(0)
    const raw=new DataView(pcm.buffer,pcm.byteOffset,pcm.byteLength)
    for(let i=0;i<samples.length;i++)samples[i]=raw.getInt16(i*2,true)/32768
    pcm.fill(0)
    output=audio.createBufferSource();output.buffer=buffer
    gain=audio.createGain()
    output.connect(gain);gain.connect(audio.destination)
    if(turn.noMic||!document.hasFocus())throw lost()
    await send('talkOver',{confirmed:true})
    check()
    if(turn.noMic||!document.hasFocus())throw lost()
    cap=setTimeout(()=>abort(missing()),16000)
    const open=navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false})
    device=await Promise.race([open.then(stream=>{
      if(done||turn.noMic||mic.signal.aborted||signal.aborted){stopTracks(stream);throw lost()}
      return stream
    }),finished.then(()=>{throw lost()})])
    clearTimeout(cap)
    check()
    releaseTracks=watchTracks(device,()=>abort(lost()))
    check()
    // Start the privacy deadline as soon as the device is live. A delayed
    // desktop acknowledgment must not extend the microphone lease.
    const duration=listeningLimit(ledger.total,turn.wholeReply)
    expiry=setTimeout(()=>{
      if(!listening)abort(lost())
      else turn.stopInput?.()
    },duration)
    await Promise.race([send('capturing'),finished])
    check()
    if(turn.noMic||!document.hasFocus())throw lost()
    input=audio.createMediaStreamSource(device)
    scope=new AudioWorkletNode(audio,'techcode-voice-input',{numberOfOutputs:0,channelCount:1,channelCountMode:'explicit',
      processorOptions:{mode:'reply',limit:Math.ceil(duration/20)}})
    scope.onprocessorerror=()=>abort(lost())
    scope.port.onmessage=read
    input.connect(scope)
    start=audio.currentTime+.03
    output.start(start)
    // Starting a source can detach previously returned channel views.
    samples=buffer.getChannelData(0)
    ledger.update(identity,'queued',ledger.total)
    listening=out=true
    turn.stopOutput=()=>{
      endOutput()
      // A longer, playback-only grant ends with playback. The original
      // single-phrase option still has its independent short mic control.
      if(turn.wholeReply)endInput()
    }
    turn.stopInput=()=>{lower(false);endInput()}
    notify()
    poll=setInterval(()=>{try{observe()}catch(e){abort(e)}},24)
    tail=setTimeout(()=>abort(lost()),(buffer.duration+4)*1000)
    return await finished
  }finally{
    done=true
    signal.removeEventListener('abort',abort)
    clearTimeout(cap);clearInterval(poll);clearTimeout(tail)
    turn.stopInput=turn.stopOutput=null
    endOutput();endInput();dropStream()
    if(audio){audio.onstatechange=null;audio.close().catch(ignore)}
    pcm?.fill(0)
    if(samples?.length)samples.fill(0)
    if(buffer)buffer.getChannelData(0).fill(0)
  }
}
