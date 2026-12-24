import {watchTracks,stopTracks} from './voice-focus.mjs'

export {joinDictation} from './live-captions.mjs'

export function streamMic({request,screen,report,commit,finished,focus,conversation,frame}){
  const token=crypto.randomUUID()
  const rpc=(kind,a={})=>request('dictation',{kind,token,screen,...(conversation?{conversation}:{}),...a})
  let release,watch,media,ctx,source,node,seq=0,batch=[],next=0,tail=Promise.resolve()
  // Live calls can pick up a finished local review sooner. Bound outstanding
  // requests by the same 1.2 s of PCM, not the number of messages.
  const blocks=conversation?4:6
  let pending=0,closed=false,finishing=false,started=false,review=false,missed=false
  const noop=()=>{}
  const lost='麦克风或听写连接已变化，请重新开始。'
  function releaseInput(){
    watch?.();watch=null
    stopTracks(media);media=null
    if(node){
      node.port.onmessage=null
      node.onprocessorerror=null
      node.port.postMessage('end')
      node.port.close()
      node.disconnect();node=null
    }
    source?.disconnect();source=null
    if(ctx){ctx.onstatechange=null;ctx.close().catch(noop);ctx=null}
  }
  function end(warning){
    if(closed)return
    closed=true
    window.removeEventListener('blur',cancel)
    navigator.mediaDevices.removeEventListener('devicechange',failure)
    releaseInput()
    for(const samples of batch)samples.fill(0)
    batch=[]
    release?.()
    rpc('cancel').catch(noop)
    finished(warning)
  }
  function cancel(){end()}
  function failure(){end(lost)}
  function error(e){
    if(closed)return
    const msg=e?.message
    end(typeof msg==='string'&&/[\u4e00-\u9fff]/.test(msg)?msg:'听写中断，请检查麦克风和 Windows 语音语言包。')
  }
  function update({draft,segments,missed:unclear,verifying}){
    if(closed)return
    if(segments.length)commit(segments,{missed:unclear})
    review||=segments.some(row=>row.review)
    missed||=!!unclear
    report({token,phase:finishing?'ending':'listening',draft,review,missed,unclear:!!unclear,verifying:!!verifying})
  }
  function flush(){
    if(!batch.length)return
    if(pending*blocks>=60)throw Error('听写处理跟不上，请稍后重新开始。')
    const bytes=new Int16Array(320*batch.length)
    for(const [i,block] of batch.entries()){
      for(let j=0;j<320;j++)bytes[i*320+j]=Math.min(32767,Math.max(-32768,Math.round(block[j]*32768)))
      block.fill(0)
    }
    batch=[]
    const id=seq++
    pending++
    tail=tail.then(async()=>{
      try{
        if(closed)return
        const result=await rpc('chunk',{seq:id,data:new Uint8Array(bytes.buffer)})
        if(!closed)update(result)
      }finally{bytes.fill(0);pending--}
    }).catch(error)
  }
  function input({data}){
    if(data?.overrun){
      if(!finishing)end('听写处理跟不上，请稍后重新开始。')
      return
    }
    const {seq,block}=data||{}
    if(closed||finishing||seq!==next++||!(block instanceof Float32Array)||block.length!==320){
      block?.fill(0)
      if(!finishing)failure()
      return
    }
    node.port.postMessage('read')
    try{
      frame?.(block)
      if(closed){block.fill(0);return}
      batch.push(block)
      if(batch.length>=blocks)flush()
    }catch(e){block.fill(0);error(e)}
  }
  async function finish(){
    if(closed||finishing)return
    if(!started)return cancel()
    finishing=true
    releaseInput()
    report({token,phase:'ending',review,missed})
    try{
      flush()
      await tail
      if(closed)return
      const last=await rpc('finish',{seq})
      if(closed)return
      update(last)
      end(missed||last.draft?'有声音未能确认，请检查草稿。':review?'听写完成，部分文字请核对后再发。':undefined)
    }catch(e){error(e)}
  }
  async function start(){
    try{
      release=focus.enter(cancel)
      report({token,phase:'opening'})
      window.addEventListener('blur',cancel)
      if(document.hidden||!document.hasFocus())return end(conversation?'请切回通话窗口，再点开始连续通话。':undefined)
      ctx=new AudioContext({sampleRate:16000})
      if(!ctx.audioWorklet||ctx.sampleRate!==16000)throw Error(lost)
      await Promise.all([ctx.resume(),ctx.audioWorklet.addModule('./worker-voice.js'),rpc('start',conversation?{confirmed:true}:{})])
      if(closed)return
      const selected=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true},video:false})
      if(closed){stopTracks(selected);return}
      media=selected
      watch=watchTracks(media,failure)
      if(closed)return
      navigator.mediaDevices.addEventListener('devicechange',failure)
      await rpc('capture')
      if(closed)return
      if(document.hidden||!document.hasFocus()||ctx.state!=='running')return cancel()
      ctx.onstatechange=()=>{if(ctx&&ctx.state!=='running'&&!finishing)failure()}
      source=ctx.createMediaStreamSource(media)
      node=new AudioWorkletNode(ctx,'techcode-voice-input',{numberOfOutputs:0,channelCount:1,channelCountMode:'explicit',processorOptions:{mode:'dictation'}})
      node.onprocessorerror=failure
      node.port.onmessage=input
      source.connect(node)
      started=true
      report({token,phase:'listening'})
    }catch(e){error(e)}
  }
  return {start,cancel,finish,token}
}
