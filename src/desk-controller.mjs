import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {BrowserWindow,app,dialog,ipcMain,shell} from 'electron'
import {inside} from './paths.mjs'
import {localIcon} from './desk-icon.mjs'
import {LocalTools,desktopShortcuts} from './desk-registry.mjs'
import {DeskBatch,isId,checkedFolder} from './desk-batch.mjs'
import {propose,tryTemplate,describe,requireOk} from './desk-templates.mjs'

const channel='local-tool'
const problem=e=>!e?.code&&/^[\u4e00-\u9fa5A-Z]/.test(e?.message)&&/[\u4e00-\u9fa5]/.test(e.message)&&
  !/[\\/]|:[0-9]/.test(e.message)?e.message:'操作未完成，请检查文件夹、可用空间和文件占用情况。'

export function createToolWindows(data,isolated,mainIcon){
  const root=app.getAppPath()
  const url=pathToFileURL(path.join(root,'local-tools.html')).href
  const files=new Set([url,...['js','css'].map(ext=>pathToFileURL(path.join(root,'local-tools.'+ext)).href)])
  const windows=new Map()
  const pages=new Map()
  const dir=inside(data,'local-tools',true)
  const shortcuts=desktopShortcuts({
    desktop:()=>{
      if(!isolated)return app.getPath('desktop')
      const d=inside(data,'测试 桌面',true)
      if(!fs.existsSync(d))fs.mkdirSync(d)
      return d
    },
    exe:process.execPath,read:p=>shell.readShortcutLink(p),create:(p,s)=>shell.writeShortcutLink(p,'create',s),
    icon:spec=>localIcon(dir,spec.icon)
  })
  const hidden=isolated&&process.argv.includes('--start-hidden')
  let quitting=false
  const store=new LocalTools({dir,shortcuts,busy:id=>windows.has(id)})
  const available=w=>w&&windows.get(w.key)===w&&!w.window.isDestroyed()&&!w.window.webContents.isDestroyed()
  function send(w,event,value){
    if(available(w))w.window.webContents.send(channel+':'+event,value)
  }
  function state(w){
    if(!w.spec)return {apps:store.list(),kinds:['photos','table','list'].map(describe)}
    return {spec:w.spec,input:w.input?.base||'',output:w.output?.base||'',batch:w.job?.packet()||null}
  }
  function open(id){
    requireOk(!quitting)
    const spec=id===null?null:store.open(id)
    const key=spec?.id||'manager'
    const prev=windows.get(key)
    if(available(prev)){
      if(prev.window.isMinimized())prev.window.restore()
      if(!hidden){prev.window.show();prev.window.focus()}
      return true
    }
    const win=new BrowserWindow({width:spec?720:784,height:spec?650:730,minWidth:390,minHeight:390,
      title:spec?.name||'快应用',icon:spec?localIcon(dir,spec.icon):mainIcon,
      autoHideMenuBar:true,show:false,backgroundColor:'#f8f7f6',
      webPreferences:{preload:path.join(root,'local-tools-preload.cjs'),contextIsolation:true,nodeIntegration:false,
        sandbox:true,webviewTag:false,partition:'tool-'+key,devTools:false,spellcheck:false}})
    const c=win.webContents
    const w={key,window:win,spec}
    windows.set(key,w);pages.set(c.id,w)
    const session=c.session
    session.setPermissionCheckHandler(()=>false)
    session.setPermissionRequestHandler((_w,_p,cb)=>cb(false))
    session.webRequest.onBeforeRequest((q,cb)=>cb({cancel:q.method!=='GET'||!files.has(q.url)}))
    c.setWindowOpenHandler(()=>({action:'deny'}))
    c.on('will-navigate',e=>e.preventDefault())
    c.on('will-attach-webview',e=>e.preventDefault())
    c.on('render-process-gone',()=>{w.job?.stop();if(!win.isDestroyed())win.destroy()})
    c.on('before-input-event',(e,k)=>{
      if(k.key==='F5'||(k.control||k.meta)&&k.key.toLowerCase()==='r')e.preventDefault()
    })
    win.setMenu(null)
    win.on('close',e=>{
      if(!w.job?.active||quitting)return
      e.preventDefault()
      if(!w.closing&&w.job.hold()){if(!hidden)win.show();send(w,'confirm')}
    })
    win.once('closed',()=>{
      w.job?.stop()
      windows.delete(key);pages.delete(w.webId)
      if(id)send(windows.get('manager'),'refresh')
    })
    w.webId=c.id
    if(!hidden)win.once('ready-to-show',()=>win.show())
    win.loadURL(url).catch(()=>{if(!win.isDestroyed())win.destroy()})
    return true
  }
  const authorized=(w)=>available(w)&&!quitting&&!w.closing
  async function handle(w,op,a={}){
    if(op==='state')return state(w)
    if(op==='close'){w.window.close();return}
    if(op==='resume'){w.job?.resume();return}
    if(op==='stop'||op==='stopClose'){
      requireOk(w.spec)
      w.job?.stop()
      if(op==='stopClose'){
        w.closing=true
        if(!w.job?.active)w.window.close()
      }
      return
    }
    requireOk(!w.busy,'正在处理，请稍候。')
    w.busy=true
    try{
      if(!w.spec){
        if(op==='suggest')return propose(a.idea)
        if(op==='try')return tryTemplate(a.kind)
        if(op==='open'&&isId(a.id))return open(a.id)
        if(op==='change'){
          requireOk(w.window.isFocused()||isolated,'请回到快应用窗口确认。')
          return store.update(a)
        }
      }else{
        if(op==='pick'||op==='drop'){
          const output=a.target==='output'
          requireOk(output||a.target==='input')
          let file
          if(op==='drop')file=a.file
          else{
            const result=await dialog.showOpenDialog(w.window,{title:output?'选择新文件的保存位置':'选择要处理的文件夹',properties:['openDirectory']})
            if(result.canceled)return state(w)
            file=result.filePaths[0]
          }
          requireOk(authorized(w))
          const selected=checkedFolder(file)
          w.job=null
          w[a.target]=selected
          return state(w)
        }
        if(op==='preview'){
          requireOk(w.input&&w.output,'请先选择来源和保存位置。')
          for(const folder of [w.input,w.output])requireOk(checkedFolder(folder.base).identity===folder.identity,'文件夹已改变，请重新选择。')
          w.job=null
          const job=new DeskBatch({spec:w.spec,dir,valid:()=>authorized(w),notify:packet=>send(w,'progress',packet)})
          await job.preview(w.input.base,w.output.base)
          requireOk(authorized(w))
          w.job=job
          return state(w)
        }
        if(op==='run'){
          requireOk(w.job&&a.confirmed===true&&(w.window.isFocused()||isolated),'请回到快应用窗口预览并确认。')
          w.pending=w.job.run(a.rev)
          await w.pending
          return state(w)
        }
      }
      throw Error('请重新打开对应的快应用。')
    }finally{
      w.busy=false
      if(w.closing&&available(w))w.window.close()
    }
  }
  ipcMain.handle(channel,async(event,op,value)=>{
    try{
      const w=pages.get(event.sender.id)
      requireOk(authorized(w)&&event.sender===w.window.webContents&&event.senderFrame===event.sender.mainFrame&&event.senderFrame.url===url)
      return {value:await handle(w,op,value)}
    }catch(e){return {problem:problem(e)}}
  })
  function tasks(){
    return [...windows.values()].filter(w=>w.job?.active).map(w=>({id:w.key,title:w.spec.name,model:'快应用',waiting:false,turn:w.spec.rev}))
  }
  async function stopAll(){
    quitting=true
    for(const w of windows.values())w.job?.stop()
    await Promise.allSettled([...windows.values()].map(w=>w.pending))
  }
  return {open,tasks,stopAll}
}
