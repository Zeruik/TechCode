const {contextBridge,ipcRenderer}=require('electron')
let active=false
contextBridge.exposeInMainWorld('storyFrames',{
  once:fn=>{
    if(active)return
    active=true
    ipcRenderer.once('studio-start',async(_event,plan)=>{
      let output
      try{
        output=await fn(plan,scene=>ipcRenderer.send('studio-progress',scene))
      }catch{output={error:'render'}}
      ipcRenderer.send('studio-result',output)
    })
  }
})
