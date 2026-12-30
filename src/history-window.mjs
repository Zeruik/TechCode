import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {openHistory} from './history-reader.mjs'

export function startHistory({app,BrowserWindow,dialog,ipcMain,Menu}){
  app.setName('TechCode')
  app.commandLine.appendSwitch('disable-background-networking')
  const root=process.platform!=='win32'?path.join(app.getPath('appData'),'TechCode'):
    app.isPackaged?path.dirname(process.execPath):path.resolve(app.getAppPath(),'..','..','..')
  const data=path.join(root,'Data')
  let win
  try{
    app.setPath('userData',data)
    if(!app.requestSingleInstanceLock())app.quit()
    else{
      app.on('window-all-closed',()=>app.quit())
      app.on('second-instance',()=>{if(win&&!win.isDestroyed()){win.restore();win.focus()}})
      return app.whenReady().then(async()=>{
        Menu.setApplicationMenu(null)
        const page=pathToFileURL(path.join(app.getAppPath(),'index.html')).href+'#offline-history'
        const read=openHistory(data)
        win=new BrowserWindow({width:1080,height:760,show:false,webPreferences:{
          partition:'offline-history',sandbox:true,contextIsolation:true,nodeIntegration:false,
          spellcheck:false,preload:path.join(app.getAppPath(),'preload.cjs')}})
        const wc=win.webContents
        wc.session.webRequest.onBeforeRequest((req,reply)=>reply({cancel:!req.url.startsWith('file:')}))
        wc.session.setPermissionRequestHandler((_wc,_permission,reply)=>reply(false))
        wc.setWindowOpenHandler(()=>({action:'deny'}))
        wc.on('will-navigate',e=>e.preventDefault())
        ipcMain.handle('local-app',(event,op,args)=>{
          if(event.sender!==wc||event.senderFrame!==wc.mainFrame||wc.getURL()!==page)return {error:'无法访问历史。'}
          try{return {value:read(op,args)}}catch{return {error:'离线审阅无法执行此操作或读取记录。'}}
        })
        await win.loadURL(page)
        win.show()
      }).catch(()=>{dialog.showErrorBox('离线历史审阅','无法打开审阅窗口。');app.quit()})
    }
  }catch{
    dialog.showErrorBox('离线历史审阅','请先确认已有 TechCode 数据目录。')
    app.quit()
  }
}
