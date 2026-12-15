const {contextBridge,ipcRenderer,webUtils}=require('electron')
const channel='local-tool'
function on(key,fn){
  ipcRenderer.on(channel+':'+key,(_e,state)=>fn(state))
}
contextBridge.exposeInMainWorld('toolbox',{
  call:(op,value)=>op==='drop'?Promise.resolve({problem:'请直接拖入文件夹。'}):ipcRenderer.invoke(channel,op,value),
  onProgress:fn=>on('progress',fn),onConfirm:fn=>on('confirm',fn),onRefresh:fn=>on('refresh',fn),
  onDrop:fn=>{
    window.addEventListener('dragover',event=>{
      event.preventDefault()
      event.dataTransfer.dropEffect=event.target.closest?.('[data-drop]')?'copy':'none'
    })
    window.addEventListener('drop',async event=>{
      event.preventDefault()
      if(!event.isTrusted)return
      const target=event.target.closest?.('[data-drop]')?.dataset.drop
      const files=event.dataTransfer?.files
      if(!target||!files||files.length!==1)return fn({problem:'请将一个文件夹拖到对应区域。'})
      try{
        const file=webUtils.getPathForFile(files[0])
        fn(await ipcRenderer.invoke(channel,'drop',{target,file}))
      }catch{fn({problem:'拖入失败，可以点击选择文件夹。'})}
    })
  }
})
