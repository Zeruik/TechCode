// No main-process file write can begin until a complete worker result and a
// separate native directory choice. Stop, timeout, or closing kills WebCodecs.
export function encodeVideo(file,plan,signal,update,spawn=()=>new Worker('./worker-clip.js')) {
  return new Promise((resolve,reject)=>{
    if(signal.aborted) return reject(signal.reason)
    const worker=spawn()
    const fail=()=>finish(new Error('无法导出或读回核验未通过，请保存清单。'))
    const timer=setTimeout(fail,180000)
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
      if(data?.stage) update(data)
      else if(data?.bytes instanceof Uint8Array && data.summary) finish(null,data)
      else fail()
    }
    try {worker.postMessage({file,plan})} catch {fail()}
  })
}
