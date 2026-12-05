const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('desktop',{
  call:(op,args)=>ipcRenderer.invoke('local-app',op,args),
  listen:cb=>{
    const fn=(_,change)=>cb(change)
    ipcRenderer.on('change',fn)
    return ()=>ipcRenderer.removeListener('change',fn)
  }
})
