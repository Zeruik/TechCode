// The preview owns the worker. Close it on every exit, including tab changes
// and decode errors that never produce a message.
export function officeParts(ext,bytes,signal,spawn=()=>new Worker('./worker-office.js')){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted()
    const worker=spawn()
    let settled=false
    function finish(error,result){
      if(settled)return
      settled=true
      clearTimeout(timer)
      signal?.removeEventListener('abort',cancel)
      worker.onmessage=worker.onmessageerror=worker.onerror=null
      worker.terminate()
      if(error)reject(error)
      else resolve(result)
    }
    const cancel=()=>finish(signal.reason||new DOMException('Aborted','AbortError'))
    const timer=setTimeout(()=>finish(Error('预览超时。')),12000)
    worker.onmessage=e=>finish(null,e.data)
    worker.onmessageerror=worker.onerror=event=>{
      event.preventDefault?.()
      finish(Error('无法读取文件。'))
    }
    signal?.addEventListener('abort',cancel,{once:true})
    // A side pane owns these bytes. The attachment path (no signal) keeps
    // its copy intact for hashing, saving and retries.
    const buffer=bytes?.buffer
    const movable=signal&&buffer instanceof ArrayBuffer&&bytes.byteLength===buffer.byteLength
    try{worker.postMessage({ext,bytes},movable?[buffer]:[])}
    catch(e){finish(e)}
  })
}
