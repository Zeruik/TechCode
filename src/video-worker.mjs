import {transcode} from './video-convert.mjs'
self.onmessage=async ({data})=>{
  try {
    const result=await transcode(data.file,data.plan,value=>self.postMessage(value))
    self.postMessage(result,[result.bytes.buffer])
  } catch { self.postMessage({failed:true}) }
}
