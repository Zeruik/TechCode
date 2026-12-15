// A page owns exactly one canvas. A new page, retry or resize replaces the
// canvas before painting, so an old frame can never carry the new page number.
export function paintPage({pdf,page,width,zoom,ratio,canvas,finish,timeout=30000}){
  let stopped=false,task,resource,done=false
  const clear=()=>{
    canvas.width=0
    canvas.height=0
  }
  const release=()=>{
    try{resource?.cleanup()}catch{}
    resource=null
  }
  const cancel=()=>{
    if(stopped)return
    stopped=true
    clearTimeout(timer)
    if(!done)task?.cancel()
    clear()
  }
  const timer=setTimeout(()=>{
    cancel()
    finish(false)
  },timeout)
  ;(async()=>{
    resource=await pdf.getPage(page)
    if(stopped)return
    const size=resource.getViewport({scale:1})
    const edge=Math.max(size.width,size.height)
    if(!Number.isFinite(edge)||!(size.width>0&&size.height>0))throw Error('Invalid PDF viewport')
    const scale=zoom||Math.min(Math.max(width-28,1)/size.width,1.6)
    const view=resource.getViewport({scale:Math.min(scale*ratio,3400/edge)})
    if(![view.width,view.height].every(x=>Number.isFinite(x)&&x>0&&x<=3401))throw Error('Invalid PDF raster')
    canvas.width=Math.max(1,Math.round(view.width))
    canvas.height=Math.max(1,Math.round(view.height))
    canvas.style.width=size.width*scale+'px'
    task=resource.render({canvas,viewport:view})
    await task.promise
  })().then(()=>settle(true),()=>settle(false)).finally(release)
  function settle(ok){
    if(stopped)return
    clearTimeout(timer)
    done=true
    if(!ok)clear()
    finish(ok)
  }
  return cancel
}
