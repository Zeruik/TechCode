import {transcode,scanTrack} from './video-convert.mjs'
self.onmessage=async ({data})=>{
  try {
    if(data.scan===true){
      self.postMessage(await scanTrack(data.file,data.plan))
      return
    }
    const result=await transcode(data.file,data.plan,value=>self.postMessage(value))
    self.postMessage(result,[result.bytes.buffer])
  } catch { self.postMessage({failed:true}) }
}
