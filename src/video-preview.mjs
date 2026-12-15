import {editList} from './video-edits.mjs'
import {observations} from './sound-marks.mjs'

// No main-process file write can begin until a complete worker result and a
// separate native directory choice. Stop, timeout, or closing kills WebCodecs.
export function encodeVideo(file,plan,signal,update,spawn) {
  return clipWorker({file,plan,signal,update,spawn})
}
export function listenForMarks(file,plan,signal,spawn) {
  // A sound probe has no use for captions, output settings or destination.
  const {startUs,endUs,source}=plan
  return clipWorker({file,plan:editList({startUs,endUs,source,muted:false,cues:[]}),signal,scan:true,spawn})
}
function clipWorker({file,plan,signal,update,scan=false,spawn=()=>new Worker('./worker-clip.js')}) {
  return new Promise((resolve,reject)=>{
    if(signal.aborted) return reject(signal.reason)
    const worker=spawn()
    const fail=()=>finish(new Error(scan?'无法定位声音，请缩短区间或检查音轨。':'无法导出或读回核验未通过，请保存清单。'))
    const timer=setTimeout(fail,scan?30000:180000)
    const cancel=()=>finish(signal.reason || new DOMException('Aborted','AbortError'))
    let done=false
    function finish(error,data) {
      if(done) return
      done=true
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      worker.terminate()
      if(error) reject(error)
      else resolve(data)
    }
    signal.addEventListener('abort',cancel,{once:true})
    worker.onerror=fail
    worker.onmessageerror=fail
    worker.onmessage=({data})=>{
      if(done) return
      if(scan) {
        if(data?.noTrack===true)return finish(null,{noTrack:true})
        try{finish(null,observations(data,plan.startUs,plan.endUs))}catch{fail()}
      }
      else if(data?.stage) update(data)
      else if(data?.bytes instanceof Uint8Array && data.summary) finish(null,data)
      else fail()
    }
    try {worker.postMessage({file,plan,scan})} catch {fail()}
  })
}
