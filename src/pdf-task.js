import {GlobalWorkerOptions,getDocument} from './pdf.js'
GlobalWorkerOptions.workerSrc='techcode://pdf/worker-pdf.js'
window.documentReader.once(async(data,number)=>{
  const task=getDocument({data:new Uint8Array(data),isEvalSupported:false,useSystemFonts:true,
    disableAutoFetch:true,useWasm:false,maxImageSize:25000000})
  try{
    const doc=await task.promise
    if(!number&&doc.numPages>50)return {error:'size'}
    const pages=Array.isArray(number)?number:number?[number]:Array.from({length:doc.numPages},(_,i)=>i+1)
    if(!pages.length||pages.length>50)return {error:'size'}
    if(pages.some(i=>!Number.isInteger(i)||i<1||i>doc.numPages))return {error:'page'}
    let text=''
    for(const i of pages){
      const page=await doc.getPage(i)
      const stream=page.streamTextContent().getReader()
      let body=''
      try{
        for(;;){
          const {value,done}=await stream.read()
          if(done)break
          for(const item of value.items){
            body+=(item.str||'')+(item.hasEOL?'\n':' ')
            if(text.length+body.length>120000)return {error:'size'}
          }
        }
      }finally{await stream.cancel().catch(()=>{});page.cleanup()}
      if(number&&!body.trim())return {error:'unreadable'}
      if(body.trim())text+='[PDF '+i+' / '+doc.numPages+']\n'+body.replace(/^\[PDF(?=\s)/gmu,'［PDF')+'\n'
    }
    return text?{text}:{error:'unreadable'}
  }catch(e){return {error:e?.name==='PasswordException'?'encrypted':'invalid'}}
  finally{await task.destroy().catch(()=>{})}
})
