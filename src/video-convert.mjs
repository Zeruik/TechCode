// This module is only loaded by the export worker after a local click. No
// network source, plugin, tag passthrough or executable edit instructions.
import {Input, Output, Conversion, MP4, QTFF, WEBM, BlobSource, BufferSource,
  BufferTarget, WebMOutputFormat, VideoSampleSink, AudioSampleSink} from 'mediabunny'
import {soundClock} from './sound-marks.mjs'
import {checkCut,checkTimeline,identify,readList,maxClip,seconds} from './video-edits.mjs'

function image(sample) {
  const ctx = new OffscreenCanvas(24,16).getContext('2d',{willReadFrequently:true})
  sample.draw(ctx,0,0,24,16)
  return ctx.getImageData(0,0,24,16).data
}
function validateFrame(a,b) {
  if (!a || !b || a.length!==b.length) throw Error()
  let sum=0
  for (let n=0;n<a.length;n++) if (n%4!==3) sum+=Math.abs(a[n]-b[n])
  // This catches a wrong shot, a black frame, or major colour drift. It
  // doesn't imply pixel identity between a source and a lossy video.
  if (sum > 24*a.length*3/4) throw Error()
}
async function checkAudio(track,length) {
  if (await track.getCodec()!=='opus' || !await track.canDecode()) throw Error()
  let end=0, n=0
  for await (const frame of new AudioSampleSink(track).samples()) {
    try {
      if (++n>8000 || !Number.isFinite(frame.timestamp) || !Number.isFinite(frame.duration)
        || frame.duration<=0 || Math.abs(frame.timestamp-end)>0.085) throw Error()
      end=frame.timestamp+frame.duration
    } finally {frame.close()}
  }
  if(!n || Math.abs(end-length)>0.085) throw Error()
  return end
}
async function validate(bytes,expected) {
  const out = new Input({formats:[WEBM],source:new BufferSource(bytes)})
  try {
    const videos=await out.getVideoTracks(),sounds=await out.getAudioTracks()
    const v=videos[0]
    if (videos.length!==1 || sounds.length!==expected.sound || await v.getCodec()!=='vp9'
      || !await v.canDecode() || await v.getRotation()!==0 || await v.hasHighDynamicRange()
      || await v.getDisplayWidth()!==expected.width || await v.getDisplayHeight()!==expected.height) throw Error()
    const times=[]
    let end=0
    for await(const sample of new VideoSampleSink(v).samples()) {
      try {
        if(!times.length) validateFrame(expected.first,image(sample))
        times.push(sample.timestamp)
        if(times.length>expected.times.length) throw Error()
        if(times.length===expected.times.length) validateFrame(expected.last,image(sample))
        end=sample.timestamp+sample.duration
      } finally {sample.close()}
    }
    checkTimeline(expected.times,times,expected.length)
    if (!Number.isFinite(end) || Math.abs(times[0])>0.04 || Math.abs(end-expected.length)>0.04) throw Error()
    const audioEnd=expected.sound ? await checkAudio(sounds[0],expected.length) : null
    return {frames:times.length,start:times[0],last:times.at(-1),end,audioEnd}
  } finally {out.dispose()}
}

export async function transcode(file,plan,update) {
  const origin=await identify(file,plan.source.durationUs)
  const {muted}=readList(plan,origin)
  const {start,end,length}=checkCut(plan)
  const input=new Input({formats:[MP4,QTFF,WEBM],source:new BlobSource(file)})
  let lastFrame
  try {
    const videos=await input.getVideoTracks(), sounds=await input.getAudioTracks()
    const v=videos[0], a=sounds[0]
    if (videos.length!==1 || sounds.length>1 || (await input.getTracks()).length!==videos.length+sounds.length
      || !await v.canDecode() || await v.hasHighDynamicRange() || await v.getRotation()!==0) throw Error()
    const width=await v.getDisplayWidth(),height=await v.getDisplayHeight()
    if(width*height>1920*1080 || width<2 || height<2 || Math.max(width,height)>1920
      || width!==await v.getCodedWidth() || height!==await v.getCodedHeight()
      || Math.abs(await v.getFirstTimestamp())>0.04
      || Math.abs(await v.computeDuration()-seconds(origin.durationUs))>0.085) throw Error()
    if(a && !muted && (!await a.canDecode() || await a.getNumberOfChannels()>2
      || Math.abs(await a.getFirstTimestamp())>0.085 || await a.computeDuration()<end-0.085)) throw Error()
    const sound=Number(Boolean(a && !muted))
    const target=new BufferTarget()
    const output=new Output({format:new WebMOutputFormat(),target})
    let overflow=false,first
    target.onwrite=(_,n)=>{if(n>maxClip){overflow=true;throw Error()}}
    const times=[]
    const task=await Conversion.init({
      input,output,showWarnings:false,tags:{},trim:{start,end},
      video:{codec:'vp9',bitrate:2100000,forceTranscode:true,allowRotationMetadata:false,
        process(sample) {
          if (times.length>=3600) throw Error()
          if(!times.length) first=image(sample)
          lastFrame?.close()
          lastFrame=sample.clone()
          times.push(sample.timestamp)
          return sample
        }},
      audio:sound ? {codec:'opus',bitrate:96000,forceTranscode:true} : {discard:true}
    })
    if(!task.isValid || task.discardedTracks.some(d=>d.reason!=='discarded_by_user' || d.track!==a || sound)) throw Error()
    let shown=-1
    task.onProgress=progress=>{
      const percent=Math.floor(progress*100)
      if(percent>shown) update({stage:'encoding',percent:shown=Math.min(100,percent)})
    }
    await task.execute()
    if(overflow || !lastFrame || !target.buffer?.byteLength || target.buffer.byteLength>maxClip) throw Error()
    update({stage:'checking'})
    const summary=await validate(target.buffer,{first,last:image(lastFrame),width,height,sound,times,length})
    return {bytes:new Uint8Array(target.buffer),summary}
  } finally {lastFrame?.close();input.dispose()}
}

// A range is always explicit. A seek may decode the enclosing codec packet,
// but only the chosen samples contribute to a result. Do not collapse gaps.
export async function scanTrack(file,plan) {
  const origin=await identify(file,plan.source.durationUs)
  const {startUs,endUs}=readList(plan,origin)
  const {start,end}=checkCut(plan)
  const clock=soundClock(startUs,endUs)
  const input=new Input({formats:[MP4,QTFF,WEBM],source:new BlobSource(file)})
  try{
    const videos=await input.getVideoTracks(), audio=await input.getAudioTracks()
    if(videos.length!==1||audio.length>1||Math.abs(await videos[0].getFirstTimestamp())>.04||
       Math.abs(await videos[0].computeDuration()-seconds(origin.durationUs))>.085)throw Error()
    if(!audio.length)return {noTrack:true}
    const track=audio[0]
    if(!(await track.canDecode())||await track.getNumberOfChannels()>2)throw Error()
    let total=0
    const sink=new AudioSampleSink(track)
    for await(const sample of sink.samples(Math.max(0,start-.12),end)){
      try{
        const {timestamp,sampleRate:rate,numberOfChannels:channels,numberOfFrames:n}=sample
        if(++total>8500||!Number.isFinite(timestamp)||!Number.isInteger(rate)||rate<8000||rate>96000||
           !Number.isInteger(n)||n<1||n>rate*2||![1,2].includes(channels))throw Error()
        const offset=Math.max(0,Math.ceil((start-timestamp)*rate))
        const frames=Math.min(n,Math.ceil((end-timestamp)*rate))-offset
        if(frames<=0)continue
        const planes=Array.from({length:channels},(_,channel)=>{
          const data=new Float32Array(frames)
          sample.copyTo(data,{planeIndex:channel,frameOffset:offset,frameCount:frames,format:'f32-planar'})
          return data
        })
        try{clock.push({at:timestamp+offset/rate,rate,frames,planes})}
        finally{for(const data of planes)data.fill(0)}
      }finally{sample.close()}
    }
    return clock.finish()
  }finally{input.dispose()}
}
