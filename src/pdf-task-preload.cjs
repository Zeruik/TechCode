const {contextBridge,ipcRenderer}=require('electron')
let opened=false
contextBridge.exposeInMainWorld('documentReader',{
  once:handler=>{
    if(opened)return
    opened=true
    ipcRenderer.once('document-bytes',async(e,{data,page})=>{
      let result
      try{result=await handler(data,page)}catch{result={error:'invalid'}}
      ipcRenderer.send('document-text',result)
    })
  }
})
