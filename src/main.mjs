import {app, BrowserWindow, Menu, safeStorage, shell, ipcMain, net, dialog, nativeTheme,clipboard} from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import {Store,Vault} from './store.mjs'
import {profileDirectory,defaultProject,prepareProject,installData} from './profile.mjs'
import {Scheduler} from './jobs.mjs'
import {Catalog} from './catalog.mjs'
import {discover,selectExtensions,publicRows} from './extensions.mjs'
import {inside,listing,preview,safeProject,protectData} from './paths.mjs'
import {providers,modes,hasSecret,validateModel,redact,effortFor} from './providers.mjs'
import {gitBash} from './actions.mjs'
import {version,avatars,agentName,policyFor,taskOptions,teamKey,validateTeam} from './team.mjs'
import {Metrics} from './metrics.mjs'
import {Timers} from './timers.mjs'
import {AudioService} from './voice.mjs'
import {voiceOptions} from './audio.mjs'
import {Companion,from} from './companion.mjs'
import {WebPanel} from './browser.mjs'
import {editorFile,codeInfo,openCode} from './editor.mjs'
import {matches,scope} from './companion-state.mjs'

app.setName('TechCode')
app.setAppUserModelId('local.techcode.desktop')
app.commandLine.appendSwitch('lang','zh-CN')
app.commandLine.appendSwitch('disable-background-networking')
const root=app.isPackaged?path.dirname(process.execPath):path.resolve(app.getAppPath(),'..','..','..')
const isolated=process.env.TECHCODE_TEST==='1'
const enginePath=process.execPath
let dir,skillRoot,metrics,timers,audio
try{
  dir=isolated?profileDirectory(process.env.LOCALAPPDATA):installData(root,process.env.LOCALAPPDATA)
  protectData(dir)
  skillRoot=prepareProject(path.join(isolated?process.env.LOCALAPPDATA:root,'Skills'))
  app.setPath('userData',dir)
  app.setPath('sessionData',dir)
}catch{
  dialog.showErrorBox('无法打开 TechCode 的用户目录','请先退出旧版，确认安装位置可写，且 Data 和 Skills 未被占用。')
  app.exit(1)
}
const homePage=path.join(app.getAppPath(),'index.html')
const icon=path.join(app.isPackaged?path.dirname(process.execPath):app.getAppPath(),'techcode.ico')
let win,store,vault,jobs,engine='',catalog,lock=false,ctrl=false,pet,first
const web=new WebPanel(icon)
let dirty=0
const request=(url,opts)=>net.fetch(url,{...opts,bypassCustomProtocolHandlers:true})
const emit=obj=>{
  if(obj.type==='finished')timers?.done(obj.id,obj.status)
  if(obj.type==='reload'){obj={type:'resync',info:state()};pet?.sync()}
  if(win&&!win.isDestroyed())win.webContents.send('change',obj)
  pet?.update(obj)
}
function view(){
  const active=jobs.get(store.prefs.chat)
  return {...store.prefs,current:active?.chat||store.get(store.prefs.chat),
    engine,...catalog.view(),pending:active?.job?.requests||[],pool:jobs.summary(),used:jobs.slots.used}
}
function state(){
  return {...view(),history:[...store.history.values()].sort((a,b)=>b.updated-a.updated),pet:pet?.prefs,timers:timers?.rows||[],version:app.getVersion(),dir,skillRoot,enginePath,gitBash,defaultProject:first}
}
async function refresh(){
  engine=version
  emit({type:'status',engine})
}
const scan=()=>discover(store.prefs.project,store.prefs.extraRoots,undefined,skillRoot)
async function timed(row){
  const cfg=row.config,{project,provider,model,mode,effort}=cfg
  const s={...store.prefs,...catalog.view(),project,provider,models:{[provider]:model}}
  if(!effortFor(s).list.includes(effort)||['none','minimal','low','auto'].includes(effort))throw Error('任务的思考档位已不可用。')
  validateTeam(s,cfg.team)
  const key=await vault.key(provider)
  jobs.capacity(null)
  const chat=store.begin(row.prompt,[],{...cfg,timer:row.id,policy:{...cfg.policy,questions:'none'}},{project,provider,mode,models:s.models})
  chat.title=row.title
  store.save(chat);jobs.enqueue(chat,key,{})
  emit({type:'reload'})
  return chat.id
}
function checkKeyIdle(provider){
  if(jobs.summary().some(e=>e.provider===provider))throw Error('该服务商仍有任务，请完成或停止后再改密钥。')
}
async function guard(fn){
  if(lock||ctrl)throw Error('正在处理上一个操作，请稍后重试。')
  lock=true
  try{return await fn()}finally{lock=false}
}
async function action(op,a={}){
  const p=store.prefs
  switch(op){
    case 'init':return state()
    case 'browser':return web.show()
    case 'editDirty':dirty=+a.count||0;return true
    case 'codeInfo':return codeInfo(p.project)
    case 'openCode':
      if(p.project!==a.project)throw Error('当前项目已改变。')
      return openCode(p.project,a.id)
    case 'market':{
      if(typeof a.q!=='string'||hasSecret(a.q)||a.q.length>160)throw Error('请检查搜索内容。')
      web.show()
      return web.bar('open',{url:'https://marketplace.visualstudio.com/search?target=VSCode&term='+encodeURIComponent(a.q)})
    }
    case 'editOpen':case 'editSave':return editorFile(p.project,op,a)
    case 'discard':return dialog.showMessageBoxSync(win,{type:'warning',title:'文件未保存',message:'放弃当前文件的修改？',buttons:['继续编辑','放弃修改'],cancelId:0,defaultId:0})===1
    case 'metrics':return metrics.rows
    case 'stopWorker':jobs.get(a.chat)?.job?.controls.get(a.round)?.abort();return true
    case 'pet':return pet.configure(a)
    case 'quick':return pet.showQuick()
    case 'quit':app.quit();return true
    case 'stop':jobs.stop(a.id||p.chat);return true
    case 'permission':
      jobs.permission(a.chat,a.turn,a.id,a.yes,a.choice)
      return true
    case 'theme':
      if(!['dark','light','system'].includes(a.theme))throw Error()
      store.change({theme:a.theme});nativeTheme.themeSource=a.theme;applyTheme();return a.theme
    case 'refresh':await Promise.all([refresh(),catalog.refresh('local').catch(()=>{})]);return true
    case 'check':await catalog.refresh(a.id);return state()
    case 'scan':return publicRows(scan())
    case 'extDetail':{
      const row=scan().find(r=>r.id===a.id)
      if(!row)throw Error('扩展已更改，请刷新。')
      if(a.folder){shell.showItemInFolder(row.file);return true}
      return row.body||row.description
    }
    case 'skillFolder':{
      await shell.openPath(prepareProject(skillRoot));return true
    }
    case 'view':return redact(preview(p.project,a.name))
    case 'list':return listing(p.project,a.name||'.')
    case 'explore':
      if(!fs.statSync(p.project).isDirectory())throw Error('找不到项目目录。')
      if(await shell.openPath(p.project))throw Error('打开项目失败。')
      return true
    case 'console':
      if(!['openai','deepseek'].includes(a.id))throw Error()
      await shell.openExternal(providers[a.id].keys)
      return true
    case 'copy':
      if(typeof a.text!=='string'||a.text.length>3000000)throw Error()
      clipboard.writeText(a.text);return true
  }
  return guard(async()=>{
    switch(op){
      case 'parallel':
        if(!Number.isInteger(a.value)||a.value<1||a.value>100)throw Error('并发数范围为 1 至 100。')
        store.change({parallel:a.value,parallelCustom:true});jobs.slots.drain();jobs.drain();break
      case 'team':{
        if(a.key!==teamKey(p))throw Error('模型已切换，请重新打开设置。')
        const lead={name:agentName(a.lead.name),avatar:a.lead.avatar,automatic:!!a.lead.automatic}
        if(!Number.isInteger(lead.avatar)||!avatars[lead.avatar])throw Error('请重新选择头像。')
        const team=validateTeam(view(),a.team)
        if(a.effort&&!effortFor(view()).list.includes(a.effort))throw Error('主 Agent 档位不可用。')
        store.change({lead,...(a.effort?{effort:{...p.effort,[a.key]:a.effort}}:{}),teams:{...p.teams,[a.key]:team.enabled?team:{...p.teams?.[a.key],enabled:false}}})
        break
      }
      case 'policy':
        if(a.project!==p.project||!['wait','auto','none'].includes(a.questions))throw Error('请重新检查项目和权限。')
        store.change({policies:{...p.policies,[p.project]:{writes:!!a.writes,questions:a.questions}}});break
      case 'memory':{
        if(a.project!==p.project||typeof a.text!=='string'||a.text.length>4000||hasSecret(a.text))throw Error('请检查记忆内容，不能写入密钥。')
        store.change({compact:!!a.compact,memories:{...p.memories,[p.project]:a.text.trim()}})
        if(a.force&&p.chat&&!jobs.get(p.chat)){const c=store.get(p.chat);c.forceCompact=true;store.save(c)}
        break
      }
      case 'follow':jobs.follow(a.id,a.turn,a.kind,a.text,a.item);break
      case 'voice':
        store.change({voice:voiceOptions(a)});break
      case 'schedule':{
        const current=view()
        if(!matches(scope(current),a.scope))throw Error('当前项目或模型已更改。')
        const cfg={...taskOptions(current),project:p.project,provider:p.provider,model:p.models[p.provider],mode:p.mode,effort:a.effort}
        if(!effortFor(current).list.includes(a.effort)||!['enabled','medium','high','xhigh','max'].includes(a.effort))throw Error('定时任务需要开启思考。')
        if(p.provider!=='local'&&!vault.status()[p.provider])throw Error('请先配置模型密钥。')
        timers.create(a,cfg);break
      }
      case 'timer':
        if(a.op==='run')await timers.tick(Date.now(),false,a.id)
        else timers.change(a.id,a.op)
        break
      case 'auto':
        store.change({autoModels:!!a.value})
        if(a.value)catalog.auto()
        break
      case 'effort':{
        const {list}=effortFor({...p,...catalog.view()})
        if(!list.includes(a.value))throw Error('该模型不支持此思考档位。')
        store.change({effort:{...p.effort,[p.provider+'/'+p.models[p.provider]]:a.value}})
        break
      }
      case 'addRoot':{
        if(p.extraRoots.length>=12)throw Error('最多可添加 12 个自定义目录。')
        const selection=await dialog.showOpenDialog(win,{title:'添加本机技能或插件目录',properties:['openDirectory']})
        if(selection.canceled)return null
        const root=fs.realpathSync.native(selection.filePaths[0])
        if(!/^[a-z]:\\/i.test(root)||root.length<4||hasSecret(root))throw Error('请选择本机子目录。')
        store.change({extraRoots:[...new Set([...p.extraRoots,root])]});break
      }
      case 'dropRoot':store.change({extraRoots:p.extraRoots.filter(r=>r!==a.root)});break
      case 'new':store.change({chat:null});break
      case 'open':store.open(a.id);break
      case 'manage':{
        if(jobs.get(a.id))throw Error('请等本对话完成后再管理。')
        const c=store.get(a.id)
        if(!c)throw Error('找不到对话。')
        if(a.type==='rename'){
          if(!a.title?.trim()||hasSecret(a.title))throw Error('请输入有效的对话名称。')
          c.title=a.title.trim().slice(0,100);store.save(c)
        }else if(a.type==='pin'){
          c.pinned=!c.pinned;store.save(c)
        }else if(a.type==='delete'){
          const {response}=await dialog.showMessageBox(win,{type:'question',title:'删除对话',message:'将「'+c.title+'」和对应的框架记录移到回收站？',detail:'项目文件不会被删除。',buttons:['取消','移到回收站'],defaultId:0,cancelId:0})
          if(response===1){
            await shell.trashItem(store.dir(c.id));store.history.delete(c.id)
            if(p.chat===c.id)store.change({chat:null})
          }
        }
        break
      }
      case 'project':{
        let root=a.path
        if(!root){
          const res=await dialog.showOpenDialog(win,{title:'选择项目文件夹',buttonLabel:'打开项目',properties:['openDirectory','createDirectory']})
          if(res.canceled)return null
          root=res.filePaths[0]
        }else if(root===first)root=prepareProject(first)
        else if(!p.projects.includes(root))throw Error('请通过文件选择器打开项目。')
        store.project(root);break
      }
      case 'hideProject':{
        const projects=p.projects.filter(dir=>dir!==a.path)
        if(!projects.length)throw Error('请至少保留一个项目。')
        store.change(p.project===a.path?{projects,project:projects[0],chat:null}:{projects});break
      }
      case 'attach':{
        const picked=await dialog.showOpenDialog(win,{title:'引用当前项目中的文件',defaultPath:p.project,properties:['openFile','multiSelections']})
        return picked.filePaths.map(f=>path.relative(p.project,inside(p.project,f)))
      }
      case 'mode':
        if(!Object.hasOwn(modes,a.id))throw Error()
        store.change({mode:a.id});break
      case 'select':
        store.select(a.id,a.model)
        if(a.id==='local')catalog.refresh(a.id).catch(()=>{})
        break
      case 'removeKey':
        if(!['openai','deepseek'].includes(a.id))throw Error()
        checkKeyIdle(a.id);vault.remove(a.id);catalog.invalidate(a.id);break
      case 'save':{
        const model=validateModel(a.id,a.model?.trim())
        const saved=vault.status()[a.id]
        if(a.key?.trim()||saved&&typeof a.remember==='boolean'&&(saved==='stored')!==a.remember){
          checkKeyIdle(a.id)
          await vault.set(a.id,a.key?.trim()||await vault.key(a.id),a.remember!==false)
          catalog.invalidate(a.id)
        }
        store.change({models:{...store.prefs.models,[a.id]:model}})
        if(a.use){
          store.select(a.id,model)
          if(p.autoModels||a.id==='local')catalog.refresh(a.id).catch(()=>{})
        }
        break
      }
      case 'send':{
        if(!matches(scope(view()),a))throw Error('项目、模型、权限或对话已改变，请核对后重发。')
        jobs.capacity(p.chat)
        const attachments=selectExtensions(a.extensions?.length?scan():[],a.extensions||[],p.mode)
        for(const s of attachments.services){
          const result=await dialog.showMessageBox(win,{type:'warning',title:'启用 MCP 插件',message:'允许本轮连接「'+s.name+'」？',
            detail:'插件启动即可执行程序或访问网络，权限等同当前账户。请确认来源可信。每次工具调用还会单独询问。\n\n'+s.file+'\n\n'+s.startup+'\n\n工作目录\n'+p.project,
            buttons:['取消发送','信任并启用一次'],defaultId:0,cancelId:0})
          if(result.response!==1)return null
        }
        const {value:effort,meta}=effortFor({...p,...catalog.view()})
        if(a.effort!==effort)throw Error('思考档位已刷新，请核对后重发。')
        const key=await vault.key(p.provider)
        const chat=store.begin(a.prompt,a.files,{...taskOptions(view()),effort,modelName:meta?.name,extensions:attachments.extensions})
        jobs.enqueue(chat,key,attachments)
        break
      }
      default:throw Error()
    }
    return state()
  })
}
function overlay(){
  return {color:nativeTheme.shouldUseDarkColors?'#20201f':'#fbfbfa',symbolColor:nativeTheme.shouldUseDarkColors?'#ebeae5':'#2c2b28',height:40}
}
function applyTheme(){
  if(win&&!win.isDestroyed()){win.setTitleBarOverlay(overlay());win.setBackgroundColor(overlay().color)}
}
function start(){
  first=defaultProject(root)
  store=new Store(dir,first)
  safeProject(store.prefs.project)
  if(store.prefs.project===first){
    try{prepareProject(first)}
    catch{
      const picked=dialog.showOpenDialogSync({title:'默认项目目录不可用，请选择项目文件夹',properties:['openDirectory','createDirectory']})
      if(!picked?.length){app.quit();return}
      store.project(picked[0])
    }
  }
  vault=new Vault(dir,safeStorage)
  catalog=new Catalog(dir,store,vault,request,emit)
  jobs=new Scheduler(store,emit,request)
  metrics=new Metrics(dir)
  jobs.runtime={installRoot:root,skillRoot,web,record:u=>metrics.add(u)}
  timers=new Timers(dir,timed,emit,id=>!id?null:jobs.get(id)?'running':store.get(id)?.turns[0]?.status)
  const tick=startup=>{if(!lock&&!ctrl)guard(()=>timers.tick(Date.now(),startup)).catch(()=>emit({type:'queue-error'}))}
  tick(true)
  setInterval(()=>{if(timers.rows.some(r=>r.enabled&&r.next<=Date.now()))tick(false)},4000).unref()
  nativeTheme.themeSource=store.prefs.theme
  Menu.setApplicationMenu(null)
  win=new BrowserWindow({
    width:1320,height:861,minWidth:760,minHeight:570,show:false,
    title:'TechCode',titleBarStyle:'hidden',titleBarOverlay:overlay(),backgroundColor:overlay().color,
    icon,
    webPreferences:{preload:path.join(app.getAppPath(),'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webviewTag:false,spellcheck:false,devTools:!app.isPackaged}
  })
  pet=new Companion(win,{dir,view,action,jobs,icon})
  nativeTheme.on('updated',applyTheme)
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  audio=new AudioService(vault,request,url=>win.webContents.session.resolveProxy(url))
  const mic=wc=>wc&&[win.webContents,pet.quick?.webContents].includes(wc)&&audio.microphone(wc.id)
  win.webContents.session.setPermissionCheckHandler((wc,type,origin,d)=>type==='media'&&d.mediaType==='audio'&&mic(wc))
  win.webContents.session.setPermissionRequestHandler((wc,type,reply,d)=>reply(!!(type==='media'&&d.mediaTypes?.length===1&&d.mediaTypes[0]==='audio'&&mic(wc))))
  win.on('hide',()=>{audio.cancel(win.webContents.id);win.webContents.send('change',{type:'quiet'})})
  pet.cancelAudio=()=>{if(pet.quick)audio.cancel(pet.quick.webContents.id)}
  win.webContents.on('context-menu',(_e,info)=>{
    const items=info.isEditable?[{label:'撤销',role:'undo'},{type:'separator'},{label:'剪切',role:'cut'},{label:'复制',role:'copy'},{label:'粘贴',role:'paste'},{label:'全选',role:'selectAll'}]:
      info.selectionText?[{label:'复制',role:'copy'}]:[]
    if(items.length)Menu.buildFromTemplate(items).popup({window:win})
  })
  win.webContents.on('render-process-gone',()=>{jobs.stopAll().finally(()=>win.reload())})
  ipcMain.handle('local-app',async(event,op,args)=>{
    try{
      if(from(event,web.win,web.file)){
        if(op==='marketItem'&&args?.url&&args.url===web.state().extension)return {value:await openCode(store.prefs.project,args.url)}
        return {value:await web.bar(op,args)}
      }
      if(op==='audio'&&(from(event,win,homePage)||(pet.open&&from(event,pet.quick,path.join(app.getAppPath(),'quick.html')))))
        return {value:await audio.handle(event.sender.id,args.kind,args,store.prefs.voice)}
      if(!from(event,win,homePage))return {value:await pet.handle(event,op,args)}
      const value=await action(op,args)
      if(op==='theme'||(value?.history&&op!=='init'))pet.sync()
      return {value}
    }
    catch(e){
      let error=e.code==='ENOENT'?'找不到此文件或项目，请重新选择。':
        e.code==='EPERM'||e.code==='EACCES'?'权限不足，请检查文件夹权限。':
        /[\u4e00-\u9fa5]/.test(e.message)&&!hasSecret(e.message)?e.message:'操作未完成，请检查连接、权限或设置。'
      return {error}
    }
  })
  app.on('before-quit',e=>{
    if(!ctrl&&dirty){
      pet.main()
      if(dialog.showMessageBoxSync(win,{title:'代码尚未保存',message:'代码模式有 '+dirty+' 个未保存文件。退出后会丢失修改。',buttons:['返回编辑','放弃修改并退出'],cancelId:0,defaultId:0})!==1){e.preventDefault();return}
    }
    if(ctrl||!jobs.running){pet.quitting=true;return}
    e.preventDefault()
    pet.main()
    const response=dialog.showMessageBoxSync(win,{message:'停止全部 '+jobs.entries.size+' 个任务并退出？',detail:'排队的任务也会停止。已经写入的文件不会撤销。',title:'任务尚未结束',buttons:['继续任务','停止并退出'],cancelId:0,defaultId:0})
    if(response===1){ctrl=true;jobs.stopAll().finally(()=>app.quit())}
  })
  win.on('close',e=>{
    if(pet.quitting)return
    e.preventDefault()
    if(pet.stay)pet.background()
    else setImmediate(()=>app.quit())
  })
  win.on('closed',()=>pet.close())
  win.once('ready-to-show',()=>{
    if(process.argv.includes('--start-hidden'))return
    win.show()
    try{
      pet.start()
      if(process.argv.includes('--pet'))pet.showQuick()
    }catch{emit({type:'pet-error'})}
  })
  win.loadFile(homePage)
  refresh()
  catalog.auto()
  setInterval(()=>catalog.auto(),6*3600*1000).unref()
}
if(!app.requestSingleInstanceLock())app.quit()
else{
  app.on('second-instance',(_e,argv)=>{if(argv.includes('--pet'))pet?.showQuick();else pet?.main()})
  app.on('window-all-closed',()=>app.quit())
  app.whenReady().then(start).catch(()=>{dialog.showErrorBox('无法启动','请检查本地应用目录和历史文件是否可读。');app.quit()})
}
