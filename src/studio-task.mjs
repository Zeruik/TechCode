import {Output,CanvasSource,Mp4OutputFormat,WebMOutputFormat,BufferTarget,Input,BufferSource,
  VideoSampleSink,AudioBufferSource,AudioBufferSink,canEncodeAudio,MP4,WEBM} from 'mediabunny'
import {drawMovieFrame,frameScene,sceneStart} from './studio-canvas.mjs'

// Verify decoded timelines and a visual fingerprint for each shot. An encoder
// accepting frames is not proof that the output container is readable.
function thumbnail(frame){
  const ctx=new OffscreenCanvas(40,24).getContext('2d',{willReadFrequently:true})
  if(frame instanceof OffscreenCanvas)ctx.drawImage(frame,0,0,40,24)
  else frame.draw(ctx,0,0,40,24)
  return ctx.getImageData(0,0,40,24).data
}
function compare(a,b){
  let delta=0
  for(let n=0;n<a.length;n++)if(n%4!==3)delta+=Math.abs(a[n]-b[n])
  if(delta>22*a.length*.75)throw Error('picture')
}
// Render the exact timeline into small mono packets. No audio contexts,
// output devices or user-recorded sound are involved.
function speechSecond(plan,second){
  const samples=new Int16Array(plan.pcm.buffer,plan.pcm.byteOffset,plan.pcm.byteLength/2)
  const audio=new AudioBuffer({sampleRate:48000,length:48000,numberOfChannels:1})
  const data=audio.getChannelData(0),start=second*16000
  for(let i=0;i<16000;i++){
    const a=samples[start+i]/32768,b=(samples[start+i+1]||0)/32768
    data[i*3]=a;data[i*3+1]=(2*a+b)/3;data[i*3+2]=(a+2*b)/3
  }
  return audio
}
async function verifySpeech(input,plan){
  const track=await input.getPrimaryAudioTrack()
  if(!track||!await track.canDecode()||await track.getCodec()!==(plan.format==='mp4'?'aac':'opus')||
     await track.getSampleRate()!==48000||await track.getNumberOfChannels()!==1)throw Error()
  let end=0
  const levels=plan.slides.map(()=>0)
  for await(const {buffer,timestamp,duration} of new AudioBufferSink(track).buffers()){
    if(!Number.isFinite(timestamp)||!Number.isFinite(duration)||duration<=0||Math.abs(timestamp-end)>.08)throw Error()
    end=timestamp+duration
    const data=buffer.getChannelData(0)
    for(let i=0;i<data.length;i+=8){
      const frame=Math.floor((timestamp+i/buffer.sampleRate)*plan.fps)
      if(frame<0||frame>=plan.frames||Math.abs(data[i])<.002)continue
      levels[frameScene(plan,frame)]++
    }
  }
  if(Math.abs(end-plan.frames/plan.fps)>.1||levels.some(v=>v<100))throw Error()
}
async function verify(bytes,plan,cuts,software=false){
  const input=new Input({formats:[plan.format==='mp4'?MP4:WEBM],source:new BufferSource(bytes)})
  try{
    const tracks=await input.getTracks(),track=await input.getPrimaryVideoTrack()
    if(tracks.length!==(plan.pcm?2:1)||!track||await track.getDisplayWidth()!==plan.width||await track.getDisplayHeight()!==plan.height||
      !await track.canDecode()||await track.getCodec()!==(plan.format==='mp4'?'avc':'vp9'))throw Error('tracks')
    let count=0
    for await(const sample of new VideoSampleSink(track,software?{hardwareAcceleration:'prefer-software'}:{}).samples()){
      try{
        if(!Number.isFinite(sample.timestamp)||Math.abs(sample.timestamp-count/plan.fps)>.004||
          !Number.isFinite(sample.duration)||Math.abs(sample.duration-1/plan.fps)>.005)throw Error('timeline')
        if(cuts.has(count))compare(cuts.get(count),thumbnail(sample))
        if(++count>plan.frames)throw Error('missing')
      }finally{sample.close()}
    }
    if(count!==plan.frames)throw Error('missing')
    if(plan.pcm)try{await verifySpeech(input,plan)}catch{throw Error('audioCheck')}
    return count
  }finally{input.dispose()}
}

window.storyFrames.once(async(plan,report)=>{
  const canvas=new OffscreenCanvas(plan.width,plan.height)
  const ctx=canvas.getContext('2d',{alpha:false})
  const target=new BufferTarget()
  const mp4=plan.format==='mp4'
  let error='codec'
  const images=new Map()
  try{
    if(plan.photos?.length){
      error='asset'
      for(const photo of plan.photos){
        if(images.has(photo.page)||photo.page<1||photo.page>plan.slides.length||images.size>=8)throw Error()
        const bitmap=await createImageBitmap(new Blob([photo.data],{type:'image/jpeg'}))
        images.set(photo.page,bitmap)
        if(bitmap.width!==photo.width||bitmap.height!==photo.height)throw Error()
      }
      plan={...plan,images}
    }
    if(plan.album&&images.size!==plan.slides.length)return {error:'asset'}
    error='codec'
    const output=new Output({format:mp4?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat(),target})
    const source=new CanvasSource(canvas,{codec:mp4?'avc':'vp9',bitrate:2100000,keyFrameInterval:2})
    output.addVideoTrack(source,{frameRate:plan.fps})
    let audio
    if(plan.pcm){
      error='audio'
      const codec=mp4?'aac':'opus',bitrate=96000
      if(!await canEncodeAudio(codec,{sampleRate:48000,numberOfChannels:1,bitrate}))return {error}
      audio=new AudioBufferSource({codec,bitrate})
      output.addAudioTrack(audio)
    }
    error='codec'
    await output.start()
    const cuts=new Map([[0,null],[plan.frames-1,null]])
    plan.slides.forEach((_,i)=>cuts.set(Math.floor((sceneStart(plan,i)+sceneStart(plan,i+1))/2),null))
    let index=-1
    for(let frame=0;frame<plan.frames;frame++){
      const shot=frameScene(plan,frame)
      if(audio&&frame%plan.fps===0){
        error='audio'
        await audio.add(speechSecond(plan,frame/plan.fps))
        error=frame?'render':'codec'
      }
      if(shot!==index){report(shot);index=shot}
      drawMovieFrame(ctx,plan,frame)
      if(cuts.has(frame))cuts.set(frame,thumbnail(canvas))
      await source.add(frame/plan.fps,1/plan.fps)
      error='render'
    }
    audio?.close()
    source.close()
    await output.finalize()
    const bytes=target.buffer
    if(!bytes?.byteLength||bytes.byteLength>24*1024*1024)return {error:'size'}
    report(plan.slides.length)
    error='verify'
    let count
    try{count=await verify(bytes,plan,cuts)}
    catch(e){
      if(['audioCheck','tracks','timeline','missing','picture'].includes(e.message))throw e
      // A failed decoder initialization may be transient. Decode the same
      // sealed bytes once more, never re-run the model or bypass a mismatch.
      count=await verify(bytes,plan,cuts,true)
    }
    return {bytes,count,spoken:!!plan.pcm}
  }catch(e){return {error:['overflow','audioCheck','tracks','timeline','missing','picture'].includes(e.message)?e.message:error}}
  finally{
    for(const bitmap of images.values())bitmap.close()
    plan.pcm?.fill(0)
  }
})
