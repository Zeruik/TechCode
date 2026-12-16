// Extract exactly one explicitly opened page. This path does not attach the
// document, call a model, attempt OCR or search the surrounding pages.
export function pageWords({pdf,page,finish,timeout=18000}){
  let ended=false,reader,resource
  const stop=()=>{
    if(ended)return false
    ended=true
    clearTimeout(timer)
    try{reader?.cancel().catch(()=>{})}catch{}
    return true
  }
  const timer=setTimeout(()=>{if(stop())finish({error:'failed'})},timeout)
  ;(async()=>{
    if(!Number.isSafeInteger(page)||page<1||page>pdf.numPages)throw Error()
    resource=await pdf.getPage(page)
    if(ended)return
    reader=resource.streamTextContent({includeMarkedContent:false}).getReader()
    const pieces=[]
    let size=0,blocks=0
    while(!ended){
      const {done,value}=await reader.read()
      if(ended)return
      if(done)break
      if(!Array.isArray(value.items))throw Error()
      for(const item of value.items){
        if(typeof item?.str!=='string')throw Error()
        const length=item.str.length+(item.hasEOL?1:0)
        if((size+=length)>60000||++blocks>60000){
          if(stop())finish({error:'long'})
          return
        }
        pieces.push(item.str)
        if(item.hasEOL)pieces.push('\n')
      }
    }
    const text=pieces.join('').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim()
    if(stop())finish(text?{text}:{error:'empty'})
  })().catch(()=>{if(stop())finish({error:'failed'})}).finally(()=>{
    try{reader?.releaseLock()}catch{}
    try{resource?.cleanup()}catch{}
  })
  return ()=>{stop()}
}

// Reject selections that extend onto another surface in either direction.
export function selectedExcerpt(root,selection){
  if(!root||!selection||selection.rangeCount!==1||selection.isCollapsed)return ''
  const range=selection.getRangeAt(0)
  if(!root.contains(range.startContainer)||!root.contains(range.endContainer))return ''
  const value=selection.toString()
  return value.trim()?value:''
}
