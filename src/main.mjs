import {historyOnly} from './history-mode.mjs'
import {destinationMatches} from './phone-route.mjs'
import {chooseVideoCopy} from './video-io.mjs'
import {expressionChange} from './expression.mjs'
import {importPickedFiles} from './picked-files.mjs'
import {proposeApi} from './logic-api.mjs'
import {startGoal} from './goals.mjs'
import {completedRun,disputedCompletion,reviewMessage} from './run-projection.mjs'
import {needsHighlights} from './release-info.mjs'
import {acceptGoal} from './goal-receipts.mjs'
import {LogicRepairs} from './logic-repairs.mjs'
import {logicModels,offline as logicOffline} from './logic-local.mjs'
import {RepairDesk} from './repair.mjs'
import {suggest,localName,unavailable} from './repair-local.mjs'
import {suggestRemote,noModel} from './repair-model.mjs'
import {Accounts,IdentityVault} from './accounts.mjs'
import {app, BrowserWindow, Menu, safeStorage, shell, ipcMain, net, dialog, nativeTheme,clipboard,protocol} from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import {Store,Vault,preferenceError} from './store.mjs'
import {profileDirectory,defaultProject,prepareProject,installData} from './profile.mjs'
import {readPdf} from './pdf-reader.mjs'
import {renderMovie} from './studio-renderer.mjs'
import {narrateStory} from './studio-audio.mjs'
import {prepareStudioPhoto} from './studio-photos.mjs'
import {studioBrief,localStudioTask} from './studio-brief.mjs'
import {MobileModels} from './mobile-models.mjs'
import {CompanionPool} from './companion-pool.mjs'
import {confirmedRelay} from './mobile-preference.mjs'
let companion
import {Scheduler} from './jobs.mjs'
import {Catalog} from './catalog.mjs'
import {discover,selectExtensions,publicRows,bundledSkills} from './extensions.mjs'
import {ExtensionReview,reviewItems,keyFor,trustKey,onDemand} from './extension-review.mjs'
import {inside,listing,preview,safeProject,protectData} from './paths.mjs'
import {ReviewDesk} from './review-desk.mjs'
import {inspectWrites} from './write-evidence.mjs'
import {slideThumbnail} from './preview-image.mjs'
import {providers,modes,hasSecret,relayURL,validateModel,redact,effortFor} from './providers.mjs'
import {historyFor,occupancy,windowFor} from './context.mjs'
import {wallAssets,validWall,wallLevel,surfaces,surfaceLevel,privateID} from './wallpapers.mjs'
import {privatePicture,changePicture} from './private-wall.mjs'
import {editorAssets} from './editor-locales.mjs'
import {localStamp,localProfile} from './local-profile.mjs'
import {discoverLocal,inspectModel,localItems} from './local-transport.mjs'
import {environment,gitBash} from './actions.mjs'
import {reconcilePlugin,stopPluginWait} from './mcp-host.mjs'
import {verifiedPluginCopy} from './mcp-host.mjs'
import {comparePluginCopy} from './plugin-copy.mjs'
import {version,avatars,agentName,policyFor,taskOptions,teamKey,validateTeam} from './team.mjs'
import {Metrics} from './metrics.mjs'
import {config,propose,accept,newProject,shareRows} from './workflows.mjs'
import {Timers} from './timers.mjs'
import {forecastCity,scheduleLevels} from './weather-plan.mjs'
import {TalkService} from './voice-room.mjs'
import {VoiceKit} from './voice-kit.mjs'
import {localTranscript} from './speech-window.mjs'
import {dictation} from './live-dictation.mjs'
import {AudioService} from './voice.mjs'
import {voiceOptions} from './audio.mjs'
import {Companion,from} from './companion.mjs'
import {Timeline,Shells,presets,findIn} from './workbench.mjs'
import {runSetup,runtimes,executable,sourceWorkspace} from './run-profile.mjs'
import {modelStep} from './gateway.mjs'
import {assistedRuns,runChoices,chosenEntry} from './run-assist.mjs'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {Titles,manualTitle,projectTitle,reserve} from './titles.mjs'
import {SkillVersions} from './skill-versions.mjs'
import {Evolution} from './evolve.mjs'
import {byTime,reorder} from './sidebar-state.mjs'
import {languages,setLocale,tr} from './i18n.mjs'
import {Updates} from './update.mjs'
import {installedTarget,installNative} from './native-update.mjs'
import {WebPanel} from './browser.mjs'
import {Computer} from './desktop.mjs'
import {namedButtons} from './window-request.mjs'
import {quickScreenRequest,resolveScreenIntent} from './screen-intent.mjs'
import {ordinaryWrite} from './ordinary-write.mjs'
import {verifyPresentation} from './presentation-check.mjs'
import {desktopLaunchApps,launchDesktopApp} from './desktop-launch.mjs'
let openingWindow
import {fullConsent,timerRights} from './full-consent.mjs'
import {indexedTimerOptions} from './scope-version.mjs'
import {installBlocked,installReasons,installMessage,inspectInstall} from './install-gate.mjs'
import {secure as secureDrafts,verifiedInstallDraft} from './companion-scope.mjs'
import {globalShortcut,powerMonitor,nativeImage} from 'electron'
import {visionFor} from './providers.mjs'
import {officialDocs} from './official-models.mjs'
import {sites,checkMedia,noVision,scopePdfs} from './attachments.mjs'
import {boardOutline} from './board-outline.mjs'
import {editorFile,editorContext,codeInfo,openCode} from './editor.mjs'
import {EditorPacks,registry,marketQuery} from './editor-packs.mjs'
import {matches,scope} from './companion-state.mjs'
import {launchId} from './desk-registry.mjs'
import {createToolWindows} from './desk-controller.mjs'

app.setName('TechCode')
const windows=process.platform==='win32'
if(windows)app.setAppUserModelId('local.techcode.desktop')
app.commandLine.appendSwitch('lang','zh-CN')
app.commandLine.appendSwitch('disable-background-networking')
const root=!windows?path.join(app.getPath('appData'),'TechCode'):app.isPackaged?path.dirname(process.execPath):path.resolve(app.getAppPath(),'..','..','..')
const isolated=process.env.TECHCODE_TEST==='1'
const enginePath=process.execPath
let dir,skillRoot,metrics,timers,audio,talk,editorPacks
try{
  if(!windows&&!isolated)fs.mkdirSync(root,{recursive:true,mode:0o700})
  dir=isolated?profileDirectory(process.env.LOCALAPPDATA):installData(root,process.env.LOCALAPPDATA)
  protectData(dir)
  skillRoot=prepareProject(path.join(isolated?process.env.LOCALAPPDATA:root,'Skills'))
  app.setPath('userData',dir)
  app.setPath('sessionData',dir)
}catch{
  dialog.showErrorBox('无法打开 TechCode 的用户目录','请先退出旧版，确认安装位置可写，且 Data 和 Skills 未被占用。')
  app.exit(1)
}
protocol.registerSchemesAsPrivileged([{scheme:'techcode',privileges:{standard:true,secure:true,supportFetchAPI:true}}])
const homePage='techcode://desktop/index.html'
let skin=process.argv.includes('--ide')?'dark':''
const icon=!windows?path.join(app.getAppPath(),'techcode.png'):path.join(app.isPackaged?path.dirname(process.execPath):app.getAppPath(),'techcode.ico')
let win,store,vault,jobs,engine='',catalog,lock=false,ctrl=false,pet,first
let toolWindows
function localTools(){
  if(!windows||ctrl||updates.installing)throw Error('当前不能打开快应用。')
  return toolWindows??=createToolWindows(dir,isolated,icon)
}
const web=new WebPanel(dir,safeStorage)
function windowPeer(s=companion?.session){
  if(!s||s!==companion?.session||!s.confirmed||!s.control||!s.trustedPhone||!companion.active(s)||
      s.state!=='online'||s.socket?.readyState!==1)return
  const age=Date.now()-s.seen
  if(!Number.isFinite(age)||age<0||age>15000)return
  return s.windowPeer??=randomUUID()
}
function phoneOffer(d){
  const peer=windowPeer()
  if(!peer||!d?.scope)return
  const chat=d.chat||d.scope.chat
  return [...companion.session.ports.values()].some(port=>port.root===d.scope.project&&port.valid()&&
    (!chat||port.allowed(chat)&&!store.history.get(chat)?.archived))?peer:undefined
}
const computer=new Computer(globalShortcut,message=>{
  if(!computer.link&&win&&!win.isDestroyed()){
    const id=win.webContents.id
    if(audio?.pending.get(id)?.provider==='local-screen')audio.cancel(id)
  }
  if(win&&!win.isDestroyed())win.webContents.send('change',{type:'computer',info:computer.state(),message})
},chat=>jobs.stop(chat))
computer.phoneOffer=phoneOffer
let trashPreview,transferPreview,emptyPreview,projectPreview,emptying=false
// Terminals can change their working directory at any time. Keep folders if
// one is open or an editor has unsaved changes. Include paused schedules.
const recycleRefs=()=>shells.sessions.size||dirty?null:[
  ...timers.rows.map(t=>t.config.project),
  ...Array.from(jobs.entries.values()).flatMap(t=>t.roots)
]
let dirty=0,titles
let dirtyFiles=new Map()
let exitRequest
function exitScope(){
  const terms=[...shells.sessions].map(([id,p])=>({id,project:p.project,pid:p.pid}))
  const tasks=jobs.summary().map(({id,title,model,waiting})=>({id,title,model,waiting,turn:jobs.get(id)?.chat.turns.at(-1)?.id}))
  if(toolWindows)tasks.push(...toolWindows.tasks())
  return {terms,tasks,files:[...dirtyFiles.values()],dirty,tray:!!pet.tray}
}
function showExit(){
  pet.main()
  const scope=exitScope(),token=randomUUID()
  exitRequest={token,signature:JSON.stringify(scope)}
  emit({type:'exit-dialog',scope,token})
}
const dirtyKey=f=>process.platform==='linux'?f:f.toLowerCase()
const accounts=new Accounts({vault:new IdentityVault(dir,safeStorage),isolated,open:url=>shell.openExternal(url)})
const patchDesk=new LogicRepairs({dir,version:app.getVersion(),protect:safeStorage,disabled:process.argv.includes('--no-local-repairs')})
const repairInference=!isolated||process.env.TECHCODE_TEST_LOCAL_REPAIR==='1'
const logicApiModels=(p)=>{
  if(isolated&&process.env.TECHCODE_TEST_LOGIC_API!=='1')return []
  const enabled=vault?.status(p.relay?relayURL(p.relay):undefined)||{}
  return Object.keys(providers).filter(id=>id!=='local'&&enabled[id]&&p.models?.[id]).map(id=>({id,name:providers[id].brand,model:p.models[id]}))
}
const repairs=new RepairDesk({version:app.getVersion(),isolated,settings:()=>store.prefs,save:value=>store.change({displayRepairs:value}),open:url=>shell.openExternal(url),
  // The advisor may run on any connected model. The guardrails stay the same:
  // the model only sees the problem type and layout flags, and may only pick a
  // built-in display adjustment; secrets never cross this boundary.
  advisorInfo:()=>{
    if(isolated)return null
    const p=store.prefs
    if(p.provider==='local'){const name=localName(p);return name?{id:'local:'+name,name:'Ollama · '+name,provider:'local'}:null}
    const model=p.models?.[p.provider]
    if(!model||!vault?.status(p.provider==='relay'?relayURL(p.relay):undefined)?.[p.provider])return null
    return {id:p.provider+':'+model,name:providers[p.provider].brand+' · '+model,provider:p.provider}
  },
  advisor:async(config,plan,signal)=>{
    const provider=config.provider
    if(provider==='local')return suggest(config,plan,signal)
    if(isolated)throw Error(unavailable)
    const model=config.models?.[provider]
    validateModel(provider,model)
    if(!vault?.status(provider==='relay'?relayURL(config.relay):undefined)?.[provider])throw Error(noModel)
    const key=await vault.key(provider,config.relay)
    const {list}=effortFor(config)
    const effort=['medium','high','enabled','auto'].find(e=>list.includes(e))||list.at(-1)
    return suggestRemote(config,plan,signal,{key,request,effort})
  }})
const updates=new Updates(dir,app.getVersion(),event=>emit(event),net,{target:installedTarget()})
const timeline=new Timeline(dir,e=>emit(e))
const shells=new Shells(app.isPackaged,e=>{if(win&&!win.isDestroyed())win.webContents.send('change',e)},file=>dirtyFiles.has(dirtyKey(file)))
const request=(url,opts)=>net.fetch(url,{...opts,bypassCustomProtocolHandlers:true})
let runChoice
async function planRun(p,a){
  if(a.cancel){
    if(runChoice?.id===a.cancel)runChoice.controller.abort()
    return
  }
  const {project,provider,relay,localService}=p
  const model=p.models[provider],profile=provider==='local'?localStamp(p):provider==='relay'?relay:null
  const data=assistedRuns(project,a.name,{selected:p.runtimes?.[project]})
  if(!a.choose)return {...data,provider,model,profile}
  const same=()=>{
    const c=store.prefs
    if(c.project!==project||c.provider!==provider||c.models[provider]!==model||
      provider==='local'&&localStamp(c)!==profile||provider==='relay'&&c.relay!==profile||
      provider!==a.provider||model!==a.model||profile!==a.profile)throw Error('项目或模型已切换，请重新审核。')
  }
  same()
  if(data.entries.length<2||data.entries.map(r=>r.version).join()!==a.versions)throw Error('文件或运行环境已变化，请重新检查后确认。')
  if(provider==='local'&&!catalog.view().local.includes(model))throw Error('没有可用的本机模型。')
  if(runChoice)throw Error('请稍候再试。')
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(45000)])
  runChoice={id:a.choose,controller}
  try{
    const key=await vault.key(provider,relay)
    same();signal.throwIfAborted()
    const {value:effort}=effortFor({...p,...catalog.view()})
    const parts=await modelStep({model,system:'Pick the best runnable application entry from the local inventory. Prefer a standard main entry with available runtime and no unresolved dependencies. Return just its numeric index, or 0 if ambiguous.',tools:[],max_tokens:192,
      messages:[{role:'user',content:[{type:'text',text:JSON.stringify(runChoices(data.entries))}]}]},
      {provider,model,relay,localService,effort,key,request,reasoning:new Map(),signal},()=>{})
    signal.throwIfAborted();same()
    return {index:chosenEntry(parts,data.entries)}
  }finally{runChoice=null}
}
let taskSeq=0,snapshotSeq=0
const emit=obj=>{
  if(obj.type==='finished'){
    for(const {work} of companion?.sessions||[])
      if(work?.row?.state==='running'&&work.row.thread===obj.id)work.end('finished')
  }
  if(obj.type==='turn')obj={...obj,taskSeq:++taskSeq}
  if(obj.type==='finished')web.revoke(obj.id)
  if(obj.type==='finished'&&computer.link?.chat===obj.id)computer.stop()
  if(obj.type==='finished'&&timers?.rows.some(r=>r.history[0]?.chat===obj.id&&r.history[0]?.status==='running'))
    timers.done(obj.id,obj.status,store.get(obj.id)?.turns.at(-1))
  if(obj.type==='reload'){obj={type:'resync',info:state()};pet?.sync()}
  if(win&&!win.isDestroyed())win.webContents.send('change',obj)
  pet?.update(obj)
}
import {decisionAction} from './branch-decisions.mjs'
import {noteSources,discardNotes} from './note-control.mjs'
import {LocalLookup} from './local-lookup.mjs'
let lookup
import {effectiveNotes} from './rolling-memory.mjs'
function view(){
  const active=jobs.get(store.prefs.chat)
  return {...store.prefs,current:active?.chat||store.get(store.prefs.chat),phoneWork:companion?.pendingWork?.panel()||null,
    engine,...catalog.view(),unavailableChats:store.unavailable.size,pending:active?.job?.requests||[],pool:jobs.summary(),used:jobs.slots.used}
}
function state(){
  if(talk?.room&&!talk.verify()&&win&&!win.isDestroyed())win.webContents.send('change',{type:'quiet'})
  const link=computer.link
  if(link?.scope&&(link.turn?store.prefs.chat!==link.chat:!matches(scope(view()),link.scope)))computer.stop(true)
  if(web.grant&&(web.grant.chat!==store.prefs.chat||store.prefs.access!=='full'))web.revoke()
  const rows=[...store.history.values()]
  const connection=computer.state()
  const currentView=view()
  // Only return the effective flags, never the full consent string.
  const timerTargets=Object.fromEntries(rows.filter(r=>!r.archived).map(r=>{
    const cfg={project:r.project,provider:r.provider,chat:r.id,mode:'review',relay:store.prefs.relay,localService:store.prefs.localService}
    const {read,source}=timerRights(store.prefs,cfg,{...r,options:indexedTimerOptions(r)})
    return [r.id,{read,source,paired:!indexedTimerOptions(r)}]
  }))
  return {...currentView,copyPreview:isolated,timerTargets,taskSeq,lookupEpoch:store.lookupEpoch,snapshotSeq:++snapshotSeq,mobileDrafts:companion?.draftsList()||[],notesView:effectiveNotes(store,currentView.current),logicView:patchDesk.state(),repairView:repairs.state(),os:({darwin:"macOS",win32:"Windows",linux:"Linux"})[process.platform],arch:process.arch,update:updates.view(),history:rows.filter(c=>!c.archived).sort(byTime),
    ...connection,archive:rows.filter(c=>c.archived).sort((a,b)=>b.archived-a.archived||byTime(a,b)),
    pet:pet?.prefs,timers:timers?.rows||[],version:app.getVersion(),dir,skillRoot,enginePath,gitBash,defaultProject:first}
}
async function refresh(){
  engine=version
  emit({type:'status',engine})
}
const scan=(project=store.prefs.project)=>discover(project,store.prefs.extraRoots,isolated?dir:undefined,skillRoot)
const versions=new SkillVersions(skillRoot,dir),evolution=new Evolution()
function localSkills(){
  const counts=new Map()
  for(const entries of store.skillUses.values())for(const [name,id,accepted] of entries){
    if(!counts.has(name))counts.set(name,new Map())
    const turns=counts.get(name)
    turns.set(id,accepted||turns.get(id))
  }
  return versions.list().map(row=>{
    const turns=counts.get(row.name)
    return {...row,uses:turns?.size||0,accepted:turns?[...turns.values()].filter(Boolean).length:0}
  })
}
const reviews=new ExtensionReview(undefined,()=>{if(win&&!win.isDestroyed())win.webContents.send('change',{type:'extCheck'})})
const extensionScope=c=>({...store.prefs,project:c.project,provider:c.provider,models:{[c.provider]:c.model},relay:c.relay,localService:c.localService})
async function review(a,read){
  const s=view()
  function same(){
    const p=store.prefs
    if(p.project!==a.project||p.provider!==a.provider||p.models[p.provider]!==a.model||p.provider==='relay'&&p.relay!==a.relay||p.provider==='local'&&localStamp(p)!==a.localStamp)
      throw Error('项目或模型已切换，请重新审核。')
  }
  same()
  const rows=read()
  return reviews.run(s,rows,{request,slots:jobs.slots,vault,metrics,draft:a.draft===true,check(){
    same()
    if(rows.map(x=>x.id).join()!==read().map(x=>x.id).join())throw Error('扩展已变化，请重新审核。')
  }})
}
async function timed(row){
  const cfg=row.config,{project,provider,model,effort}=cfg
  if(cfg.weatherCity&&cfg.weatherCity!==forecastCity(row.prompt))throw Error('天气城市已改变，请重新确认。')
  if(!cfg.weatherCity&&forecastCity(row.prompt))throw Error('此计划尚未授权天气查询。请编辑并确认城市和数据来源。')
  if(cfg.chat&&!store.history.has(cfg.chat))throw Error('目标对话已移除，请编辑任务重新绑定。')
  const s={...store.prefs,...catalog.view(),project,provider,models:{...store.prefs.models,[provider]:model}}
  if(provider==='local'){
    s.localService=localProfile(cfg.localService,model)
    s.catalog.local={items:await catalog.localData(s.localService,model)}
  }
  const levels=scheduleLevels(effortFor(s),provider,s.localService,cfg.weatherCity)
  if(cfg.weatherCity&&provider==='local'&&!levels.length)throw Error('本机模型不支持工具调用。')
  if(!levels.includes(effort))throw Error('任务的思考档位已不可用。')
  if(provider==='relay'&&cfg.relay!==s.relay)throw Error('接口已更改，请新建对话。')
  validateTeam(s,cfg.team)
  const key=await vault.key(provider,cfg.relay)
  if(cfg.chat){
    const c=store.get(cfg.chat)
    if(!c||c.project!==project||!destinationMatches(c,cfg))throw Error('绑定对话已移除或更换项目。请编辑计划重新绑定。')
    if(jobs.get(cfg.chat)||c.followups?.length)throw Error('对话正在运行或有待发消息，本次已跳过。')
  }
  jobs.capacity(cfg.chat)
  if(cfg.phonePlan&&!companion.permitsSchedule(cfg,store.get(cfg.chat)))throw Error('手机配对、项目或模型授权已变化，请在电脑重新确认计划。')
  const rights=timerRights(store.prefs,cfg,cfg.chat?store.get(cfg.chat):null)
  if(rights.unavailable)throw Error('目标对话已移除，请编辑任务重新绑定。')
  const mode=rights.read?'read':'review'
  const chat=store.begin(row.prompt,[],{...cfg,mode,timer:row.id,policy:{...cfg.policy,writes:rights.writes,questions:'none'}},{project,provider,mode,models:s.models,chat:cfg.chat})
  if(!cfg.chat)chat.title=row.title
  store.save(chat);jobs.enqueue(chat,key,{workerKey:workerKey(chat)})
  emit({type:'reload'})
  return {chat:chat.id,turn:chat.turns.at(-1).id,permission:rights.effective}
}
function workerKey(chat){
  const team=chat.turns.at(-1)?.team
  if(!team?.enabled||team.cross!==true||team.provider===chat.provider)return
  const {provider,relay}=team
  return (id,url)=>{
    if(id!==provider||url!==relay)throw Error('未知服务商。')
    return vault.key(id,url)
  }
}
function checkKeyIdle(provider){
  if(jobs.summary().some(e=>e.provider===provider||jobs.get(e.id)?.chat.turns.at(-1)?.team?.provider===provider))throw Error('该服务商仍有任务，请完成或停止后再改密钥。')
}
async function guard(fn){
  if(lock||ctrl)throw Error('正在处理上一个操作，请稍后重试。')
  lock=true
  try{return await fn()}finally{lock=false}
}
let presentationCheck=null
let deferredVersion='',installChecking=false,activityAt=Date.now()
function blocking(){
  const now=Date.now(),info=updates.info
  return {dirty:dirty||dirtyFiles.size,jobs:jobs.entries.size+(toolWindows?.tasks().length||0),terminals:shells.sessions.size,control:ctrl,lock:lock||!!presentationCheck,review:reviews.pending.size,
    audio:audio?.pending.size||!!talk?.room,evolving:evolution.pending,repairs:patchDesk.busy||repairs.pending||repairs.sending,account:accounts.pending,
    naming:titles?.pending?.size,computer:computer.link,scheduling:timers?.busy,
    volatileDraft:!!companion?.drafts?.size&&!secureDrafts(safeStorage)&&companion.draftsList().length>0,
    tabs:web.tabs?.some(t=>t.wc.getURL()!=='about:blank'),soon:timers?.rows.some(r=>r.enabled&&r.next<=now+120000),
    seconds:Math.min(powerMonitor.getSystemIdleTime(),(now-activityAt)/1000),enabled:info.auto,download:info.autoDownload,idle:info.idleInstall,
    deferred:deferredVersion===info.v}
}
async function installVerified(idle,expected){
  if(!app.isPackaged||isolated)throw Error('请在已安装的应用中升级。')
  const stop=message=>{if(!idle)throw Error(message);return false}
  const ready=()=>{
    if(updates.busy||updates.installing)return stop('更新正在检查、下载或安装中，请稍后重试。')
    if(!updates.ready)return stop('安装包尚未就绪，请重新检查更新并下载。')
    if(updates.ready.v!==expected)return stop('可安装的版本已改变，请重新确认版本。')
    return true
  }
  if(!ready())return false
  if(!windows&&idle)return false
  if(installChecking)return stop('正在确认安装条件，请稍候。')
  installChecking=true
  try{
    let checked
    const verify=revision=>{
      if(!verifiedInstallDraft(companion,revision))return false
      checked=revision
      return true
    }
    const reasons=await inspectInstall(blocking,win,pet?.quick,idle,verify,()=>pet?.quick)
    if(reasons.length)return stop(installMessage(reasons,!!updates.installedExecutable))
    if(!ready())return false
    if(!windows){
      if(!updates.installedExecutable){
        const file=updates.preflight()
        updates.installing=true;updates.info.error=null;updates.info.errorKind=null;updates.emit()
        try{updates.installedExecutable=await installNative(file,expected)}
        catch{
          updates.info.error='系统安装未完成，请检查授权或软件包管理器后重试。';updates.info.errorKind=null
          throw Error(updates.info.error)
        }finally{updates.installing=false;updates.emit()}
      }
      // A system installer can remain open while the user starts more work.
      checked=undefined
      const restart=await inspectInstall(blocking,win,pet?.quick,false,verify,()=>pet?.quick)
      if(checked&&!verifiedInstallDraft(companion,checked))restart.push('draft')
      if(restart.length)return stop(installMessage(restart,true))
      if(!ready())return false
      ctrl=true
      companion.prepareUpgrade(expected)
      app.relaunch({execPath:updates.installedExecutable,args:[]});app.quit()
      return true
    }
    const file=updates.preflight()
    if(!ready())return false
    const held=installReasons(blocking(),idle)
    if(checked&&!verifiedInstallDraft(companion,checked))held.push('draft')
    if(held.length)return stop(installMessage(held))
    ctrl=true
    const child=spawn(file,['/DIR='+root,'/SILENT','/SP-','/NORESTART','/NOCLOSEAPPLICATIONS','/TECHCODEUPDATE=1'],{cwd:path.dirname(file),detached:true,shell:false,stdio:'ignore'})
    child.once('error',()=>{ctrl=false;deferredVersion=expected;emit({type:'install-error'})})
    child.once('spawn',()=>{child.unref();companion.prepareUpgrade(expected);app.quit()});return true
  }finally{installChecking=false}
}
// Drop the lease and any unconsumed browser observations before settling
// prompts. Stopping window sharing here must not abort unrelated chat work.
function revokeLiveAccess(id,readOnly=false){
  if(!id)return
  // Revoke every matching execution lease before closing its preview.
  // Include a standalone host while a pairing is being restored.
  const peers=companion?.sessions??(companion?.session?[companion.session]:[])
  for(const {work} of peers)if(work?.row?.thread===id)work.end()
  companion?.reviews?.forget(id)
  for(const {ports} of peers)for(const port of ports?.values()||[]){
    if(port.allowed(id))port.retire(id,jobs.get(id)?.chat||store.get(id))
  }
  const link=computer.link
  if(link&&(link.turn?link.chat:link.scope?.chat)===id)computer.stop()
  web.revoke(id)
  for(const {question,answer} of jobs.get(id)?.job?.pending.values()||[]){
    if(question.tool!=='AskUser'&&(readOnly||question.tool==='Computer'||question.tool==='Browser'))answer(false)
  }
}
// Re-evaluate only operations the same live grant would cover if requested
// now. In particular a pending prompt is not evidence of eligibility.
function applyLiveFullAccess(id){
  const entry=jobs.get(id),p=store.prefs
  if(!entry?.job||p.chat!==id||p.access!=='full'||p.mode!=='review')return
  const {chat,job,roots}=entry,t=chat.turns.at(-1)
  if(t.companion||t.timer||t.plan||t.mode!=='review'||t.access!=='full'||chat.options?.access!=='full'||
    chat.project!==p.project||chat.provider!==p.provider||t.model!==p.models[p.provider])return
  const expanded=chat.options.fullGrant===fullConsent(p,chat.project,chat.provider,t.relay,t.localService)&&
    JSON.stringify(roots.slice(1).sort())===JSON.stringify([...(p.folders?.[chat.project]||[])].sort())
  for(const {question:q,answer} of job.pending.values()){
    if(q.patch?.wordSections)continue
    const write=(q.tool==='Write'||q.tool==='Edit')&&typeof q.patch?.after==='string'
    if(q.worker||q.requestedBy||q.round){
      // Delegated writes have already passed the worker's exact write set.
      if(write&&expanded&&q.requestedBy&&q.round&&!q.linked&&ordinaryWrite(q.summary,q.patch))answer(true)
      continue
    }
    if(q.linked&&q.tool!=='Bash'){
      const root=q.roots?.[0]
      if(write&&expanded&&q.roots?.length===1&&roots.slice(1).includes(root)&&path.isAbsolute(q.summary)&&
        ordinaryWrite(path.relative(root,q.summary),q.patch))answer(true)
      continue
    }
    switch(q.tool){
      case 'Computer':
        if(computer.link?.chat===id&&computer.link.turn===t.id&&computer.mayAuto(q))answer(true)
        break
      case 'Browser':
        if(q.browserAuto===true)answer(true)
        break
      case 'Bash':
        if(roots.length===1||expanded)answer(true)
        break
      case 'Write':case 'Edit':
        if(write)answer(true)
        break
      case 'CreateOffice':
        if(q.patch?.digest)answer(true)
        break
    }
  }
}
async function action(op,a={}){
  const p=store.prefs
  switch(op){
    case 'mobileIdentity':return companion.identity().publicId
    case 'mobileStatus':return companion.status()
    case 'mobileWorkDecision':{
      const s=companion.sessions.find(peer=>peer.work?.row?.id===a.id)
      if(!s?.work||!companion.active(s)||!s.confirmed||!s.control)throw Error('请重新核对手机连接。')
      if(a.revoke===true)s.work.revoke(a.id)
      else s.work.decide(a.id,a.allow)
      return state()
    }
    case 'mobileRefresh':{
      if(companion.status().state!=='off')throw Error('请先断开连接，再刷新模型列表。')
      const services=['local',...Object.entries(catalog.view().saved).filter(([,saved])=>saved).map(([id])=>id)]
      await Promise.allSettled(services.map(id=>catalog.refresh(id)))
      return companion.status()
    }
    case 'mobileNewProject':return guard(()=>{
      if(companion.status().state!=='off')throw Error('请先断开手机接力。')
      const created=newProject(prepareProject(first),'手机接力-'+randomUUID().slice(0,6))
      store.change({projects:[...store.prefs.projects,created]})
      emit({type:'reload'})
      return created
    })
    case 'mobileForget':return guard(()=>{store.change({mobileRelay:'',mobileAutomatic:true});return true})
    case 'mobileRevoke':
      if(a?.key)return companion.pick(a.key,true)
      companion.stop();return companion.status()
    case 'mobileFocus':
      if(!isolated&&(!win.isVisible()||!win.isFocused()))throw Error('请回到桌面确认。')
      return companion.pick(a.key)
    case 'decision':{
      if(['commit','remove'].includes(a.action)&&!isolated&&(!win.isVisible()||!win.isFocused()))throw Error('请回到桌面确认。')
      const result=decisionAction(store,a,id=>jobs.get(id))
      if(a.action==='remove'||a.action==='commit')emit({type:'reload'})
      return result
    }
    case 'noteSources':return noteSources(store,a)
    case 'lookupOpen':return lookup.open(a)
    case 'lookupQuery':return lookup.search(a)
    case 'lookupCheck':return lookup.check(a)
    case 'lookupInvalidate':return lookup.invalidate(a)
    case 'lookupClose':lookup.close(a.id);return true
    case 'mobileDraft':return companion.desktopDraft(a)
    case 'mobileAllowName':case 'mobileRejectName':case 'mobilePair':case 'mobileConfirm':{
      if(!isolated&&(!win.isVisible()||!win.isFocused()))throw Error('请回到桌面确认。')
      return guard(async()=>{
        if(op==='mobilePair')return companion.pair(a)
        if(op!=='mobileConfirm')return companion.nameAction(a.requestId,op==='mobileAllowName')
        return companion.confirm(a.code,result=>{
          const preference=confirmedRelay(result,a.remember)
          if(!isolated&&preference){
            try{store.change(preference)}catch{/* A connection does not require saved preferences. */}
          }
        },a.key)
      })
    }
    case 'pasteText':{
      const text=await clipboard.readText()
      if(!text||text.length>64000||hasSecret(text))throw Error('请先复制不含密钥的文字。')
      return text
    }
    case 'notices':
      if(await shell.openPath(path.join(app.isPackaged?(windows?root:process.resourcesPath):app.getAppPath(),'NOTICE.txt')))throw Error('无法打开安装目录下的 NOTICE.txt。')
      return true
    case 'helpLink':{
      if(a.id==='feedback'){await shell.openExternal('mailto:zeruik@qq.com');return true}
      if(a.id==='website'){await shell.openExternal('https://zeruik.top/');return true}
      const url={profile:'',source:'/TechCode',privacy:'/TechCode/blob/v'+version+'/assets/agreement.txt',accounts:'/TechCode/blob/v'+version+'/docs/accounts.md',issues:'/TechCode/issues',releases:'/TechCode/releases'}
      if(typeof a.id!=='string'||!Object.hasOwn(url,a.id))throw Error()
      await shell.openExternal('https://github.com/Zeruik'+url[a.id]);return true
    }
    case 'accountStatus':return accounts.status()
    case 'accountPage':return accounts.page(a.id,a.settings===true)
    case 'accountCancel':accounts.cancel();return true
    case 'accountStart':case 'accountFinish':case 'accountUnlink':
      if(!win.isVisible()||!win.isFocused())throw Error('请重新预览并确认。')
      if(op==='accountStart')return accounts.start(a.id,a.method,a.client,a.secret)
      if(op==='accountFinish')return accounts.finish(a.nonce)
      return accounts.disconnect(a.id,a.confirmed)
    case 'logicModels':return repairInference?logicModels().catch(()=>[]):[]
    case 'logicApiModels':return logicApiModels(p)
    case 'logicCancel':patchDesk.cancel();return true
    case 'logicInspect':return patchDesk.inspect(a.id)
    case 'logicPreview':{
      if(!repairInference)throw Error(logicOffline)
      if(!a.apiProvider)return patchDesk.preview(a)
      const target=logicApiModels(p).find(x=>x.id===a.apiProvider&&x.model===a.model)
      if(!target||a.confirmed!==true||!win.isVisible()||!win.isFocused())throw Error(noModel)
      const config={provider:target.id,models:{[target.id]:target.model},relay:target.id==='relay'?p.relay:undefined}
      return patchDesk.preview(a,async(_model,problem,signal)=>{
        const key=await vault.key(target.id,config.relay)
        return proposeApi(config,problem,signal,{key,request})
      })
    }
    case 'logicApply':
    case 'logicRollback':
      if(!win.isVisible()||!win.isFocused())throw Error('请重新预览并确认。')
      if(op==='logicApply')await patchDesk.apply(a)
      else await patchDesk.rollback(a)
      return state()
    case 'repairCaps':return {cli:repairs.reporter.available()}
    case 'repairCancel':repairs.cancel();return true
    case 'repairPreview':return repairs.preview(a)
    case 'repairApply':repairs.apply(a);return state()
    case 'repairRevoke':repairs.revoke(a);return state()
    case 'issuePreview':return repairs.issue(a)
    case 'issueSubmit':if(!win.isVisible()||!win.isFocused())throw Error('请重新预览并确认。');return repairs.submit(a)
    case 'updateConfigure':updates.configure(a);deferredVersion='';return true
    case 'updateDefer':deferredVersion=updates.info.v;return true
    case 'highlightsRead':
      if(a.version!==app.getVersion()||a.version!==version)throw Error('请重新打开应用后再试。')
      if(needsHighlights(store.prefs.seenHighlights,version))store.change({seenHighlights:version})
      return true
    case 'updateAuto':updates.setting(a.value);return true
    // Both channels are user-initiated; background checks go through auto().
    case 'updateCheck':case 'updateDownload':return updates.check(op==='updateDownload',{manual:true})
    case 'updateInstall':if(!a.confirmed&&!isolated)throw Error('请先确认安装。');return installVerified(false,a.version)
    case 'shared':return shareRows(store.get(a.id))
    case 'init':{
      const info={...state(),ide:!!skin,web:!!web.wc}
      jobs.resync()
      return info
    }
    case 'skin':skin=['dark','light'].includes(a.theme)?a.theme:'';applyTheme();return true
    case 'web':
      if(a.kind==='marketItem'&&a.url&&a.url===web.state()?.extension)return openCode(store.prefs.project,a.url)
      return web.bar(a.kind,a)
    case 'browser':return web.show()
    case 'computer':{
      if(!windows)throw Error()
      if(a.kind==='stop'){openingWindow?.abort();computer.stop(true);return state()}
      if(a.kind==='sharePhone'){computer.shareWithPhone(a.shareId);return state()}
      if(a.kind==='abandon'){if(a.token&&computer.link?.token===a.token&&!computer.link.turn)computer.stop();return true}
      if(a.kind==='leave'){openingWindow?.abort();if(!computer.link?.registered)computer.stop();return true}
      if(openingWindow)throw Error('正在等待应用窗口。')
      if(a.kind==='list')return computer.list()
      if(a.kind==='desktop'||a.kind==='picker'||a.kind==='openApp'||a.kind==='named'){
        if(jobs.get(p.chat)||!win.isVisible()||computer.link?.registered)throw Error('请先结束当前任务或连接。')
        const context=scope(view()), controller=new AbortController()
        openingWindow=controller
        const check=()=>{
          controller.signal.throwIfAborted()
          if(!win?.isVisible()||!matches(context,scope(view()))||jobs.get(p.chat))throw Error('当前对话已变化，请刷新窗口。')
        }
        try{
          const listWindows=async()=>{check();const rows=await computer.list(true,a.kind==='openApp');check();return rows}
          if(a.kind==='desktop'){
            if(!matches(context,a.scope)||context.mode!=='review')throw Error('请先切到工作模式。')
            await computer.prepareDesktop(context,()=>{check();return true})
            return state()
          }
          if(a.kind==='named'){
            const request=quickScreenRequest(a.prompt),buttons=namedButtons(request)
            if(!buttons||!matches(context,a.scope)||context.mode!=='review'||!['auto','full'].includes(context.access))throw Error()
            if(request.launch){
              // Arm the normal stop controls before waiting for a cold start.
              await computer.prepareDesktop(context,()=>{check();return true})
              check()
              computer.link.expectedPrompt=a.prompt
              return {token:computer.link.token}
            }
            const rows=await listWindows(),screens=await computer.monitors()
            check()
            const {unique,hits,missing}=resolveScreenIntent(rows,request,screens)
            if(!unique||hits.some(w=>!w.fitsScreen||!screens.some(m=>m.id===w.monitor)||/^NVIDIA Overlay$/i.test(w.app))){
              computer.stop()
              return {pick:true,reason:!unique?(missing?'没找到指定窗口。请先打开应用，或补充准确的窗口名和屏幕。':'窗口有重名或指向同一窗口，请补充不同的窗口名或屏幕。'):'窗口不在可操作范围内，请将它完整放在一块屏幕内。'}
            }
            const ids=hits.map(w=>w.id)
            await computer.select({id:ids[0],ids,guide:false,auto:true,named:{buttons,prompt:a.prompt,request}},context,()=>{check();return true},false,win.getNativeWindowHandle().readUInt32LE(0).toString())
            return {token:computer.link.token}
          }
          const result=a.kind==='picker'?{rows:await listWindows(),ids:[]}:await launchDesktopApp(a.id,{listWindows,signal:controller.signal})
          check()
          const screens=result.rows.length?await computer.monitors():[]
          check()
          return {...result,rows:result.rows.map(({windowKey,...row})=>row),screens,apps:desktopLaunchApps,windowPeer:phoneOffer({scope:context})}
        }catch(error){
          if(a.kind==='desktop'||a.kind==='named'){if(openingWindow===controller&&!computer.link?.turn)computer.stop();throw error}
          if(error?.code==='ELEVATED_DESKTOP')return {status:'elevated',ids:[],rows:[],apps:[],screens:[]}
          throw error
        }finally{if(openingWindow===controller)openingWindow=null}
      }
      if(a.kind!=='select'||jobs.get(p.chat)||!win.isVisible())throw Error()
      const expected=scope(view())
      const vision=visionFor(expected.provider,expected.model,effortFor(view()).meta)
      const peer=a.windowPeer
      const validPeer=()=>peer===undefined||!!peer&&peer===phoneOffer({scope:expected})
      if(!validPeer())throw Error('手机连接已变化，请刷新后重新选择。')
      await computer.select({...a,armed:false,catalogue:false,named:undefined,guide:a.guide!==false},expected,()=>validPeer()&&matches(scope(view()),a.scope)&&matches(expected,a.scope),vision,win.getNativeWindowHandle().readUInt32LE(0).toString())
      return state()
    }
    case 'editDirty':
      dirtyFiles=new Map((a.files||[]).map(([root,name])=>{const f=path.resolve(root,name);return [dirtyKey(f),f]}))
      dirty=+a.count||0;return true
    case 'tty':case 'runSetup':case 'presets':case 'timeline':case 'searchFiles':
      if(a.project!==p.project)throw Error('项目已改变，请重新打开。')
      if(op==='runSetup')return a.assist?planRun(p,a):runSetup(p.project,a.name,{selected:p.runtimes?.[p.project]})
      if(op==='tty')return shells.handle(p.project,a,p.runtimes?.[p.project])
      if(op==='presets')return presets(p.project,a.name)
      if(op==='searchFiles')return findIn(p.project,a)
      return a.id?timeline.get(p.project,a.id):timeline.rows(p.project)
    case 'codeInfo':return {...codeInfo(p.project),packs:editorPacks.view()}
    case 'packSearch':return editorPacks.search(a.q)
    case 'packReview':return editorPacks.review(a)
    case 'packChange':return editorPacks.change(a)
    case 'openCode':
      if(p.project!==a.project)throw Error('当前项目已改变。')
      return openCode(p.project,a.id)
    case 'market':{
      marketQuery(a.q)
      web.show()
      return web.bar('open',{url:'https://marketplace.visualstudio.com/search?target=VSCode&term='+encodeURIComponent(a.q)})
    }
    case 'editOpen':case 'editSave':return editorFile(p.project,op,a,timeline)
    case 'discard':return dialog.showMessageBoxSync(win,{type:'warning',title:'文件未保存',message:'放弃当前文件的修改？',buttons:['继续编辑','放弃修改'],cancelId:0,defaultId:0})===1
    case 'metrics':return metrics.rows
    case 'stopWorker':jobs.get(a.chat)?.job?.controls.get(a.round)?.abort();return true
    case 'pet':return pet.configure(a)
    case 'quick':return pet.showQuick()
    case 'localTools':return localTools().open(null)
    case 'quit':app.quit();return true
    case 'exitDecision':{
      if(!exitRequest||a.token!==exitRequest.token)return false
      const expected=exitRequest.signature
      exitRequest=null
      if(a.decision==='background'&&pet.tray)pet.background()
      if(a.decision==='exit'){
        if(JSON.stringify(exitScope())!==expected){showExit();return false}
        ctrl=true
        Promise.allSettled([jobs.stopAll(),toolWindows?.stopAll()]).finally(()=>app.quit())
      }
      return true
    }
    case 'stop':jobs.stop(a.id||p.chat);return true
    case 'replyQuestion':
      jobs.replyQuestion(a.chat,a.turn,a.id,a.kind,a.text)
      return true
    case 'approveWeb':{
      const {question,answer}=jobs.activeRequest(a.chat,a.turn,a.id)
      if(question.tool!=='Browser'||!question.webOrigin||store.prefs.access!=='full')throw Error()
      answer({web:true});return true
    }
    case 'permission':
      if(a.text!=null)throw Error('该操作需要明确授权。')
      if(a.grant!=null&&(!matches(scope(view()),a.scope)||a.grant==='full'&&a.trust!==true))throw Error('对话或权限已改变，请重新确认。')
      jobs.permission(a.chat,a.turn,a.id,a.yes,a.choice,a.grant)
      if(a.grant==='full')applyLiveFullAccess(a.chat)
      return a.grant?state():true
    case 'theme':
      if(!['dark','light','system'].includes(a.theme))throw Error()
      store.change({theme:a.theme});nativeTheme.themeSource=a.theme;applyTheme();return a.theme
    case 'refresh':await Promise.all([refresh(),catalog.refresh('local').catch(()=>{})]);return true
    case 'localDiscover':return discoverLocal(p.localService)
    case 'localModelInfo':return inspectModel(validateModel('local',a.model),localProfile(a.service,a.model))
    case 'localProbe':return localItems(localProfile(a.service))
    case 'check':await catalog.refresh(a.id);return state()
    case 'scan':return publicRows(scan()).map(row=>({...row,...reviews.status(p,row)}))
    case 'extFlags':return Object.fromEntries(a.rows.slice(0,1200).map(row=>[row.id,reviews.status(p,row)]))
      case 'addRoot':{
        if(p.extraRoots.length>=12)throw Error('最多可添加 12 个自定义目录。')
        const selection=await dialog.showOpenDialog(win,{title:'添加本机技能或插件目录',properties:['openDirectory']})
        if(selection.canceled)return null
        const root=fs.realpathSync.native(selection.filePaths[0])
        if(!path.isAbsolute(root)||root===path.parse(root).root||root.startsWith('\\\\')||hasSecret(root))throw Error('请选择本机子目录。')
        safeProject(root)
        if(p.autoExtReview||a.review){
          const verdict=await review(a,()=>reviewItems(discover(p.project,[root],null)))
          if(!verdict.ok)throw Error('未关联目录。'+verdict.message+'。')
        }
        if(store.prefs.project!==p.project||store.prefs.extraRoots.length>=12)throw Error('项目或模型已切换，请重新审核。')
        store.change({extraRoots:[...new Set([...store.prefs.extraRoots,root])]});return state()
      }
    case 'reviewExt':
      if(!a.id)throw Error('请选择要审核的扩展。')
      return review(a,()=>reviewItems(scan(),a.id))
    case 'skillList':return localSkills()
    case 'skillVersions':return versions.detail(a.name)
    case 'skillRestore':return versions.rollback(a)
    case 'evolvePreview':{
      if(!p.chat||p.chat!==a.chat||jobs.get(a.chat))throw Error('请先完成当前对话。')
      const base=a.name?versions.detail(a.name):null
      if(base&&base.digest!==a.base)throw Error('原技能已更新，请重新选择。')
      return evolution.preview(store.get(a.chat),a.turn,base,a.feedback)
    }
    case 'evolveDraft':return evolution.run(a.token,{request,slots:jobs.slots,metrics,vault,view})
    case 'evolveCancel':evolution.cancel();return true
    case 'cancelReview':reviews.cancel(p,a.id);return true
    case 'extDetail':{
      const row=scan().find(r=>r.id===a.id)
      if(!row)throw Error('扩展已更改，请刷新。')
      if(a.folder&&!row.builtin){shell.showItemInFolder(row.file);return true}
      return row.body||row.description
    }
    case 'skillFolder':{
      await shell.openPath(prepareProject(skillRoot));return true
    }
    case 'softwareSite':
      if(!Object.hasOwn(sites,a.id))throw Error()
      await shell.openExternal(sites[a.id]);return true
    case 'mediaThumb':{
      if(!p.chat||a.chat!==p.chat)throw Error()
      const chat=store.get(p.chat),m=chat?.turns.find(t=>t.id===a.turn)?.media?.find(x=>x.id===a.id&&x.kind==='image')
      if(!m)throw Error()
      const picture=nativeImage.createFromBuffer(fs.readFileSync(store.mediaFile(chat.id,m)))
      if(picture.isEmpty())throw Error()
      const {width,height}=picture.getSize(),scale=Math.min(1,400/width,280/height)
      return 'data:image/jpeg;base64,'+picture.resize({width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))}).toJPEG(77).toString('base64')
    }
    case 'boardOutline':return boardOutline(a)
    case 'exportBinary':
      if(!p.chat||a.chat!==p.chat||a.project!==p.project)throw Error('项目已改变，请重新打开。')
      return store.exportBinary(a.chat,a.turn,a.id,a.project)
    case 'showUnavailable':{
      if(store.unavailable.size&&win.isFocused())shell.showItemInFolder(store.dir([...store.unavailable][0]))
      return true
    }
    case 'comparePluginCopy':{
      const epoch=store.pluginEpoch,viewId=store.pluginView
      const current=()=>isolated&&p.chat&&!jobs.closing&&!jobs.get(a.chat)&&viewId===store.pluginView&&
        epoch===store.pluginEpoch&&p.mode==='review'&&matches(scope(view()),a)
      if(!current())throw Error('请回到原对话。')
      const t=store.get(p.chat)?.turns.find(t=>t.id===a.turn)
      const item=t?.items.find(i=>i.id===a.call)
      if(!item?.mcpTask?.checked||!verifiedPluginCopy(store,p.chat,item)||item.mcpTask.status!=='completed'||!item.done||item.failed||
        t.companion||t.timer||t.borrowed||t.transferred||t.originProject||t.model!==p.models[p.provider])
        throw Error('请核对原任务。')
      return comparePluginCopy({project:p.project,receipt:item.text,restore:a.restore===true,current,
        dirty:file=>dirtyFiles.has(dirtyKey(file)),
        choose:async title=>{
          const r=await dialog.showOpenDialog(win,{title,defaultPath:p.project,properties:['openFile'],filters:[{name:'Word',extensions:['docx']}]})
          return !r.canceled&&r.filePaths.length===1?r.filePaths[0]:null
        },
        confirm:async({edited,backup,output})=>(await dialog.showMessageBox(win,{type:'question',
          message:'将修改前的内容另存为恢复副本？',detail:[edited,backup,output,'保留现有文件。'].join('\n'),
          buttons:['取消','确认另存'],cancelId:0,defaultId:0})).response===1})
    }
    case 'checkPluginTask':{
      if(a.action==='stopWaiting')return stopPluginWait(store,a)
      const current=()=>!!win&&!win.isDestroyed()&&!jobs.closing&&!jobs.get(a.chat)&&matches(scope(view()),a)
      if(!p.chat||!current())throw Error('请回到原项目和模型，等当前任务结束再核对。')
      const confirm=async({action,name,file,startup,tool})=>{
        const label=action==='cancel'?tr('请求取消'):action==='answer'?tr('查看问题'):action==='watch'?tr('等待结果'):tr('核对进度')
        const {response}=await dialog.showMessageBox(win,{type:'question',title:tr('插件任务'),
          message:label+' · '+name,detail:[tool,file,startup,p.project,
            tr('这会重新连接原插件。启动插件可能运行本机程序，不会重发原工具操作。'),
            action==='watch'?tr('只查询这项任务，最多等待 5 分钟。切换对话后停止等待。'):''].filter(Boolean).join('\n\n'),
          buttons:[tr('返回'),label],cancelId:0,defaultId:0})
        return response===1
      }
      const answer=async({message,field})=>{
        const {response}=await dialog.showMessageBox(win,{type:'question',title:tr('来自插件的问题'),
          message,detail:field||tr('此表单暂不支持填写。可以不提供信息或稍后处理。'),
          buttons:[tr('稍后处理'),tr('拒绝提供'),...(field?[tr('是'),tr('否')]:[])],defaultId:0,cancelId:0})
        return ['skip','decline',true,false][response]
      }
      try{
        const changed=await reconcilePlugin({store,a,scan,permitted:row=>reviews.permitted(store.prefs,row),
          current,confirm,answer,env:environment(),signal:AbortSignal.timeout(a.action==='watch'?420000:120000)})
        return changed?state():null
      }catch(error){
        // Even a lost update/cancel reply can advance the durable intent.
        // Don't strand the user behind buttons bound to an older revision.
        if(current())emit({type:'reload'})
        throw error
      }
    }
    case 'inspectWrites':{
      if(!matches(scope(view()),a)||!p.chat||jobs.get(p.chat))throw Error('项目、模型、权限或对话已改变，请核对后重发。')
      const current=store.get(p.chat)
      if(!current||current.archived||current.project!==p.project)throw Error('请回到原项目的执行记录。')
      return inspectWrites(p.project,current.turns.find(t=>t.id===a.turn),file=>dirtyFiles.has(dirtyKey(file)))
    }
    case 'reviewDesk':{
      if(a.action==='cancelPresentation'){
        if(presentationCheck?.id===a.request)presentationCheck.controller.abort()
        return true
      }
      if((a.thread||null)!==(p.chat||null)||a.project!==p.project)throw Error('请回到指定对话并重新选择文件。')
      if(a.action==='readPresentation'){
        const project=p.project,thread=p.chat,id=a.request
        const present=()=>!win.isDestroyed()&&!win.webContents.isDestroyed()&&
          (isolated||win.isVisible()&&win.isFocused())&&project===store.prefs.project&&thread===store.prefs.chat
        if(!windows||!present()||a.confirmed!==true||typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))
          throw Error('请回到桌面确认。')
        if(presentationCheck||ctrl||lock)return {status:'busy'}
        const probe=companion.reviews.presentation(project,thread,a)
        if(!probe)return {status:'unsupported'}
        const controller=new AbortController()
        presentationCheck={controller,id}
        const cancel=()=>controller.abort()
        win.once('hide',cancel)
        win.webContents.once('render-process-gone',cancel)
        try{
          return await verifyPresentation({target:probe.target,signal:controller.signal,
            valid:()=>present()&&probe.same(),
            onPhase:phase=>win.webContents.send('change',{type:'readPresentation',id,phase})})
        }finally{
          if(!win.isDestroyed()){
            win.removeListener('hide',cancel)
            win.webContents.removeListener('render-process-gone',cancel)
          }
          presentationCheck=null
        }
      }
      if(a.action==='chooseCellBook')return guard(async()=>{
        const picked=await dialog.showOpenDialog(win,{defaultPath:p.project,properties:['openFile'],filters:[{name:'Excel',extensions:['xlsx']}]})
        if(picked.canceled||!picked.filePaths.length)return null
        if(p.project!==store.prefs.project||p.chat!==store.prefs.chat)throw Error('项目已改变，请重新打开。')
        const relative=path.relative(p.project,picked.filePaths[0])
        if(path.isAbsolute(relative)||relative.split(path.sep)[0]==='..'||!/[.]xlsx$/i.test(relative))throw Error('请核对当前项目和文件名。')
        inside(p.project,relative)
        return relative
      })
      if(['fromTurn','hold','renew','share','accept','saveLayout','removeLayout','layoutPreview','bindCell','unlinkCell'].includes(a.action)&&!isolated&&(!win.isVisible()||!win.isFocused()))throw Error('请回到桌面确认。')
      const s=companion.session
      const port=s?.confirmed&&companion.active(s)&&s.state==='online'?[...s.ports.values()].find(v=>v.root===p.project&&v.allowed(p.chat)):null
      const run=()=>companion.reviews.local({root:p.project,thread:p.chat,port},a)
      return ['open','slide','status','revoke','cancel'].includes(a.action)?run():guard(run)
    }
    case 'videoCopy':{
      const root=p.project, chat=p.chat
      return guard(()=>chooseVideoCopy(a,options=>dialog.showOpenDialog(win,{
        title:tr(a.op==='read'?'打开剪辑清单':'选择新副本的保存目录'),...options
      }),()=>!win.isDestroyed() && root===store.prefs.project && chat===store.prefs.chat))
    }
    case 'phoneClip':{
      const s=companion.session
      if(!p.chat||p.chat!==a.chat||a.project!==p.project||!s?.confirmed||!companion.active(s))throw Error('请先连接手机并共享当前项目。')
      const port=[...s.ports.values()].find(port=>port.root===p.project&&port.allowed(a.chat))
      if(!port)throw Error('当前项目未向手机开放。')
      return port.clips.share(port,a)
    }
    case 'mediaPreview':
      if(!p.chat||a.chat!==p.chat)throw Error()
      return store.mediaPreview(p.chat,a.turn,a.id)
    case 'doc':case 'reveal':{
      if(p.project!==a.project||!/\.(docx?|xlsx|pptx|md|csv|tsv|pdf|png|jpe?g|webp|gif|svg|mp4|webm|ogv|mov)$/i.test(a.name))throw Error('项目已切换或格式不支持。')
      const path=inside(p.project,a.name)
      if(op==='reveal'){shell.showItemInFolder(path);return true}
      const st=fs.statSync(path)
      if(!st.isFile()||st.size>28000000)throw Error('仅支持 28 MB 以内的本机文件。')
      return new Uint8Array(fs.readFileSync(path))
    }
    case 'view':return redact(preview(p.project,a.name))
    case 'list':
      if(a.project&&a.project!==p.project)throw Error('项目已改变，请重新打开。')
      return listing(p.project,a.name||'.')
    case 'explore':
      if(!fs.statSync(p.project).isDirectory())throw Error('找不到项目目录。')
      if(await shell.openPath(p.project))throw Error('打开项目失败。')
      return true
    case 'console':
      if(!Object.hasOwn(providers,a.id)||!providers[a.id].keys)throw Error()
      if(a.docs===true){
        if(!Object.hasOwn(officialDocs,a.id))throw Error()
        await shell.openExternal(officialDocs[a.id])
        return true
      }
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
      case 'lead':{
        const name=agentName(a.name),avatar=Number(a.avatar)
        if(!Number.isInteger(avatar)||!avatars[avatar])throw Error('请重新选择头像。')
        store.change({lead:{name,avatar,automatic:p.lead?.automatic===true}})
        if(p.chat)store.rememberOptions(p.chat)
        break
      }
      case 'window':{
        if(!win||win.isDestroyed())throw Error('窗口不可用。')
        if(a.action==='minimize')win.minimize()
        else if(a.action==='maximize')win.isMaximized()?win.unmaximize():win.maximize()
        else if(a.action==='close')win.close()
        else throw Error('未知窗口操作。')
        return true
      }
      case 'team':{
        if(a.key!==teamKey(p))throw Error('模型已切换，请重新打开设置。')
        const lead={name:agentName(a.lead.name),avatar:a.lead.avatar,automatic:!!a.lead.automatic}
        if(!Number.isInteger(lead.avatar)||!avatars[lead.avatar])throw Error('请重新选择头像。')
        const agentLimit=a.team.limit===undefined?p.agentLimit:a.team.limit
        if(!Number.isInteger(agentLimit)||agentLimit<1||agentLimit>10)throw Error('子 Agent 上限须为 1 至 10。')
        const team=validateTeam(view(),{...a.team,limit:agentLimit})
        if(a.effort&&!effortFor(view()).list.includes(a.effort))throw Error('主 Agent 档位不可用。')
        store.change({lead,agentLimit,...(a.effort?{effort:{...p.effort,[a.key]:a.effort}}:{}),teams:{...p.teams,[a.key]:team.enabled?team:{...p.teams?.[a.key],...team}}})
        jobs.workerSlots.drain()
        break
      }
      case 'revokeGrant':{
        const c=jobs.get(p.chat)?.chat||store.get(p.chat)
        if(!c||c.id!==a.id||c.project!==a.project)throw Error('对话或权限已改变，请重新确认。')
        if(a.hash)c.grants=c.grants?.filter(g=>g.hash!==a.hash)
        else{
          c.grants=[]
          jobs.clearPhoneGrants(undefined,c.id)
          store.change({access:'ask'})
          if(c.options){c.options.access='ask';delete c.options.fullGrant}
          if(jobs.get(c.id))c.turns.at(-1).access='ask'
          revokeLiveAccess(c.id)
        }
        store.save(c);break
      }
      case 'policy':
        if(a.project!==p.project||!['wait','auto','none'].includes(a.questions))throw Error('请重新检查项目和权限。')
        store.change({...(!!a.writes!==policyFor(p).writes&&!['full','assist'].includes(p.access)?{access:'default'}:{}),policies:{...p.policies,[p.project]:{writes:!!a.writes,questions:a.questions}}});break
      case 'chatMemory':{
        const c=jobs.get(p.chat)?.chat||store.get(p.chat)
        if(!c||c.id!==a.id||typeof a.text!=='string'||a.text.length>4000||hasSecret(a.text))throw Error('请检查对话与记忆内容，不能写入密钥。')
        if(a.previous!==(c.memory||''))throw Error('记忆已更新，请重新打开后再保存。')
        c.memory=a.text.trim();store.save(c);break
      }
      case 'compactHistory':{
        const c=store.get(p.chat),model=p.models[p.provider]
        if(!c||c.id!==a.id||model!==a.model||c.turns.at(-1)?.id!==a.turn||jobs.get(c.id))throw Error('请等待对话结束，确认模型和对话后重试。')
        if(a.reset===true)c.compression=null
        else{
          const limit=windowFor(p.provider,model,effortFor({...p,...catalog.view()}).meta)
          const notes=effectiveNotes(store,c)
          const {fixed,compression}=occupancy({...c,memory:notes.chatMemory},model,notes.memory,'',p.persona)
          const result=historyFor([...c.turns,null],limit,fixed,true,true,compression)
          if(result.compression===compression)throw Error('历史已经很简短，继续压缩不会节省空间。')
          c.compression=result.compression
        }
        c.forceCompact=false
        store.save(c)
        break
      }
      case 'discardNotes':discardNotes(store,jobs,a);break
      case 'autoNotes':store.change({autoNotes:a.enabled===true});break
      case 'memory':{
        if(p.standalone&&a.text)throw Error('独立对话没有项目记忆。')
        if(a.text===undefined)a.text=p.memories?.[p.project]||''
        if(a.project!==p.project||typeof a.text!=='string'||a.text.length>4000||hasSecret(a.text))throw Error('请检查记忆内容，不能写入密钥。')
        if(typeof a.previous==='string'&&a.previous!==(p.memories?.[p.project]||''))throw Error('记忆刚刚被更新，请重新打开后再保存。')
        store.change({compact:!!a.compact,memories:{...p.memories,[p.project]:a.text.trim()}})
        if(a.force&&p.chat&&!jobs.get(p.chat)){const c=store.get(p.chat);c.forceCompact=true;store.save(c)}
        break
      }
      case 'follow':
        if(['remove','edit','promote'].includes(a.kind)&&typeof a.expected!=='string')throw Error('任务已变化，请重试。')
        jobs.follow(a.id,a.turn,a.kind,a.text,a.item,editorContext(p.project,a.editor),a.omitMemory===true,a.expected);break
      case 'voice':
        audio.quiet()
        store.change({voice:voiceOptions({...store.prefs.voice,...a})});break
      case 'schedule':{
        const current=view()
        if(!matches(scope(current),a.scope))throw Error('当前项目或模型已更改。')
        const cfg=config(current,a,store)
        if(!a.collab)cfg.team={enabled:false}
        if(!a.writes)cfg.policy={...cfg.policy,writes:false}
        timers.create(a,cfg);break
      }
      case 'wallOpacity':
        if(wallLevel(a.value)!==a.value)throw Error()
        store.change({wallOpacity:a.value});break
      case 'wallpaper':
        if(!validWall(a.value)||a.value==='private'&&!privateID(p.privateWall))throw Error()
        store.change({wallpaper:a.value});break
      case 'wallImage':changePicture(dir,store,a.bytes);break
      case 'wallSurface':
        if(!Object.hasOwn(surfaces,a.key)||surfaceLevel(a.key,a.value)!==a.value)throw Error()
        store.change({wallSurface:{...p.wallSurface,[a.key]:a.value}});break
      case 'wallDefaults':store.change({wallSurface:{},wallOpacity:wallLevel()});break
      case 'glass':store.change({glass:a.value===true,liquidGlass:a.value===true&&a.liquid===true});break
      case 'glassSurface':{
        if(!['left','right','cards','blur'].includes(a.key))throw Error('未知的外观选项。')
        const limit=a.key==='blur'?[0,60]:[20,100]
        if(!Number.isInteger(a.value)||a.value<limit[0]||a.value>limit[1])throw Error('请选择有效的不透明度。')
        store.change({glassSurface:{...p.glassSurface,[a.key]:a.value}});break
      }
      case 'persona':{
        const {name,bio}=a
        if(typeof name!=='string'||name.length>32||typeof bio!=='string'||bio.length>1800||hasSecret(name+' '+bio))throw Error('请检查记忆内容，不能写入密钥。')
        store.change({persona:{name:name.trim(),bio:bio.trim()}});break
      }
      case 'petStyle':
        if(!Number.isInteger(a.avatar)||!avatars[a.avatar])throw Error('请重新选择头像。')
        store.change({petStyle:{name:a.name?.trim()?agentName(a.name):'',avatar:a.avatar}})
        pet.signal();break
      case 'palette':
        if(!['red','gold'].includes(a.value))throw Error()
        store.change({palette:a.value});break
      case 'branch':
        if(a.id!==p.chat)throw Error('当前对话已变化。')
        store.branch(a.id,a.turn);break
      case 'sideLabels':store.change({railLabels:!!a.value});break
      case 'sideFold':
        if(!['pin','loose','projects','drafts'].includes(a.group))throw Error()
        store.change({sideFold:{...p.sideFold,[a.group]:!!a.closed}});break
      case 'sideSort':store.change({sideManual:a.manual===true});break
      case 'sideMove':store.change(reorder(p,store.history.values(),a));break
      case 'pinProject':
        if(!p.projects.includes(a.path))throw Error()
        store.change({pins:{...p.pins,[a.path]:!p.pins?.[a.path]}});break
      case 'skillTips':store.change({skillTips:!!a.value});break
      case 'language':
        if(!languages.some(([id])=>id===a.id))throw Error()
        store.change({language:a.id});setLocale(a.id);pet.update({type:'language'});break
      case 'expression':
        store.change(expressionChange(p,a));break
      case 'autoTitles':
        store.change({autoTitles:!!a.value})
        if(!a.value)titles.cancel()
        break
      case 'renameProject':
        if(!p.projects.includes(a.path))throw Error('找不到项目。')
        projectTitle(store,a.path,{source:'manual',title:manualTitle(a.title)});break
      case 'workspaceRoot':case 'group':{
        const choosing=op==='workspaceRoot',id=choosing?p.chat:a.id
        if(choosing&&a.project!==p.project)throw Error('当前目录已改变，请重新选择。')
        const c=id&&store.get(id)
        const available=()=>{
          if(!id)return true
          const live=store.get(id)
          return !!live&&live.project===c?.project&&!live.archived&&!jobs.get(id)&&!live.followups?.length&&!timers.rows.some(t=>t.config.chat===id&&t.enabled)
        }
        if(c?.archived)throw Error('请先恢复已归档的对话。')
        if(!available())throw Error('先完成对话和排队消息，并暂停关联的定时任务，再调整项目。')
        let target=a.path
        if(choosing){
          const picked=await dialog.showOpenDialog(win,{title:tr('更换主目录'),defaultPath:p.project,properties:['openDirectory']})
          if(picked.canceled)return null
          if(store.prefs.project!==p.project||store.prefs.chat!==p.chat||!available())throw Error('对话或任务已改变，请重新选择。')
          target=fs.realpathSync.native(picked.filePaths[0])
          if(target===path.parse(target).root||target.startsWith('\\\\')||store.isLoose(target))throw Error('请选择独立的本机项目文件夹。')
        }else if(a.detach){
          if(!c||c.standalone)throw Error('请选择项目中的对话。')
          target=store.workspace()
        }else if(!target){
          const name=a.name?.trim()
          target=newProject(prepareProject(first),name||'项目-'+randomUUID().slice(0,8))
          projectTitle(store,target,name?{source:'manual',title:name}:{source:'pending',title:path.basename(target)})
        }
        else if(!p.projects.includes(target))throw Error('请先打开目标项目。')
        inside(target,'.');safeProject(target)
        if(c){
          if(target.toLowerCase()===c.project.toLowerCase())throw Error('此对话已在该项目内。')
          for(const note of c.notes||[]){note.shared='';note.root=null}
          c.standalone=!choosing&&!!a.detach
          c.pinned=false
          if(c.options)c.options.access='ask'
          delete c.grants
          for(const t of c.turns)t.originProject??=c.project
          c.project=target;store.save(c);store.open(c.id)
          const row=store.prefs.projectTitles?.[target]
          if(row?.source==='pending'&&!row.chat&&p.autoTitles!==false){
            if(c.titleSource==='auto')projectTitle(store,target,{title:c.title,source:'auto'})
            else if(c.turns[0]?.status==='done'&&!c.turns[0].timer){
              reserve(store,c)
              titles.pending.get(c.id)?.abort()
              vault.key(c.provider,c.turns[0]?.relay).then(k=>jobs.nameChat(c.id,k)).catch(()=>{})
            }
          }
        }else store.project(target)
        break
      }
      case 'accept':case 'learn':{
        if(a.chat!==p.chat||!p.chat||jobs.get(a.chat))throw Error('请等待当前任务完成。')
        const c=store.get(a.chat)
        if(op==='accept')accept(c,a.turn)
        else{
          const t=c.turns.find(t=>t.id===a.turn)
          if(t?.omitMemory||!t?.accepted||!completedRun(t))throw Error('请先验收任务。')
          t.workflowVersion=versions.commit(a).version
          t.workflow=a.name
        }
        store.save(c);break
      }
      case 'timer':{
        const row=timers.rows.find(r=>r.id===a.id)
        if(!a.id||!row)throw Error('定时任务已移除。')
        if(row.config.chat&&(a.op==='run'||a.op==='toggle'&&!row.enabled)){
          const target=store.get(row.config.chat)
          if(!target||target.archived||target.project!==row.config.project||!destinationMatches(target,row.config))
            throw Error('目标对话已不可用，请编辑定时任务重新绑定。')
        }
        if(a.op==='run')await timers.tick(Date.now(),false,a.id)
        else timers.change(a.id,a.op)
        break
      }
      case 'auto':
        store.change({autoModels:!!a.value})
        if(a.value)catalog.auto()
        break
      case 'effort':{
        if(a.scope&&!matches(scope(view()),a.scope))throw Error('对话或设置已更改，请核对后重试。')
        const {list}=effortFor({...p,...catalog.view()})
        if(!list.includes(a.value))throw Error('该模型不支持此思考档位。')
        store.change({effort:{...p.effort,[teamKey(p)]:a.value}})
        break
      }
      case 'reviewAuto':store.change({autoExtReview:a.value===true});break
      case 'freshAccess':{
        if(!['ask','assist','auto'].includes(a.value))throw Error()
        store.change({freshAccess:a.value});break
      }
      case 'skillSetting':{
        if(!matches(scope(view()),a.scope))throw Error('项目或模型已切换，请重新审核。')
        const row=scan().find(r=>r.id===a.id)
        if(!row||row.reason||row.kind==='plugin')throw Error('扩展已更改，请刷新。')
        if(a.kind==='copy'&&row.kind==='skill'){
          versions.commit({name:a.name,body:a.body,description:a.description})
          break
        }
        if(!['enable','trust'].includes(a.kind)||typeof a.value!=='boolean'||a.kind==='enable'&&row.kind!=='skill')throw Error()
        const key=a.kind==='trust'?'extTrust':row.builtin?'hiddenBuiltins':'enabledSkills'
        const id=key==='extTrust'?trustKey(p,row.id):key==='hiddenBuiltins'?row.name:row.id
        const set=new Set(p[key]||[])
        if(a.value===(key!=='hiddenBuiltins'))set.add(id)
        else{
          set.delete(id)
          // Clear the legacy model-scoped key too when revoking trust.
          if(key==='extTrust')set.delete(keyFor(p,row.id))
        }
        store.change({[key]:[...set].slice(-1200)})
        break
      }
      case 'dropRoot':store.change({extraRoots:p.extraRoots.filter(r=>r!==a.root)});break
      case 'openMobileDraft':companion.openDraft(a.id);jobs.resync();break
      case 'new':store.newChat();jobs.resync();break
      case 'workspaceChat':store.newInWorkspace(a.project);jobs.resync();break
      case 'open':store.open(a.id,a.workspace);jobs.resync();break
      case 'manage':{
        if(a.type==='binList')return store.bin.rows().map(({ticket,title,at,project,standalone,broken})=>({ticket,title,at,project,standalone,broken}))
        if(emptying&&a.type.startsWith('bin'))throw Error('正在清空回收站，请稍候。')
        if(a.type==='binEmptyPreview'){
          const snapshot=store.bin.batch(recycleRefs()),token=randomUUID()
          emptyPreview={snapshot,token,expires:Date.now()+300000}
          return {token,count:snapshot.entries.length,skipped:snapshot.skipped,cleanup:snapshot.entries.filter(c=>c.claim).length}
        }
        if(a.type==='binEmpty'){
          const preview=emptyPreview
          emptyPreview=null
          if(!preview||preview.token!==a.token||preview.expires<Date.now())throw Error('请重新确认清空范围。')
          emptying=true
          try{return await store.bin.empty(preview.snapshot,p=>shell.trashItem(p),recycleRefs)}
          finally{emptying=false}
        }
        if(a.type==='binRestore'){
          const restored=store.bin.restore(a.ticket)
          if(!restored.standalone&&!p.projects.includes(restored.project))
            store.change({projects:[...p.projects,restored.project]})
          break
        }
        if(a.type==='binPreview'){
          const r=store.bin.row(a.ticket),token=randomUUID(),claim=store.bin.eligible(r,recycleRefs(),a.ticket)
          transferPreview={ticket:a.ticket,token,claim,expires:Date.now()+300000}
          return {ticket:a.ticket,title:r.title,token,cleanup:!!claim,project:r.project}
        }
        if(a.type==='binTransfer'){
          const preview=transferPreview
          transferPreview=null
          if(!preview||preview.token!==a.token||preview.ticket!==a.ticket||preview.expires<Date.now())
            throw Error('对话已变化或确认已过期，请重新核对后再操作。')
          await store.bin.discard(a.ticket,p=>shell.trashItem(p),recycleRefs,preview.claim)
          break
        }
        const entry=jobs.get(a.id)
        if(entry&&a.type!=='rename')throw Error('请等本对话完成后再管理。')
        const c=entry?.chat||store.get(a.id)
        if(!c)throw Error('找不到对话。')
        if(a.type==='rename'){
          c.title=manualTitle(a.title);c.titleSource='manual';store.save(c)
        }else if(a.type==='pin'){
          if(!c.standalone||c.archived)throw Error('请在所属项目上置顶。')
          c.pinned=!c.pinned;store.save(c)
        }else if(a.type==='unread'){
          c.unread=a.value===true;store.save(c)
        }else if(a.type==='fork'){
          const t=c.turns.findLast(i=>i.status==='done')
          if(!t)throw Error('请从已完成的回复创建分支。')
          store.branch(c.id,t.id)
        }else if(a.type==='archive'){
          if(c.followups?.length)throw Error('请先处理待发消息。')
          if(timers.rows.some(r=>r.enabled&&r.config.chat===a.id))throw Error('请先暂停或解绑关联的定时任务。')
          revokeLiveAccess(c.id,true)
          c.archived=Date.now();store.save(c)
          if(p.chat===a.id)store.newChat()
        }else if(a.type==='restore'){
          c.archived=null;store.save(c)
          store.open(c.id)
        }else if(a.type==='trashPreview'||a.type==='delete'){
          if(c.followups?.length)throw Error('请先处理待发消息。')
          const row=store.history.get(a.id),folder=store.dir(a.id)
          if(!row||c.id!==a.id)throw Error('对话记录不一致，请重新打开。')
          const file=fs.statSync(path.join(folder,'chat.json'),{bigint:true})
          const linked=timers.rows.filter(r=>r.config.chat===c.id).length
          const revision=JSON.stringify([p.chat,p.project,linked,String(file.ino),String(file.mtimeNs),String(file.size)])
          if(a.type==='trashPreview'){
            const token=randomUUID()
            const claim=store.bin.eligible(c,recycleRefs())
            trashPreview={token,row,revision,claim,expires:Date.now()+300000}
            return {token,id:c.id,title:c.title,project:c.project,standalone:c.standalone,cleanup:!!claim,linked}
          }
          const preview=trashPreview
          trashPreview=null
          if(!preview||preview.token!==a.token||preview.row!==row||preview.revision!==revision||preview.expires<Date.now())
            throw Error('对话已变化或确认已过期，请重新核对后再操作。')
          titles.pending.get(a.id)?.abort()
          revokeLiveAccess(c.id,true)
          store.bin.move(c.id,recycleRefs(),preview.claim)
          timers.detach(c.id)
          const name=store.prefs.projectTitles?.[c.project]
          if(name?.source==='pending'&&name.chat===a.id)projectTitle(store,c.project,{...name,chat:null})
        }
        break
      }
      case 'runtime':{
        if(p.project!==a.project||a.tool!=='shell'&&!runtimes.includes(a.tool))throw Error('项目已改变，请重新打开。')
        let file=a.file
        if(a.pick){
          if(a.tool==='shell')throw Error('请重新选择运行环境。')
          const r=await dialog.showOpenDialog(win,{title:tr('选择可执行文件'),properties:['openFile']})
          if(r.canceled)return
          file=r.filePaths[0]
        }else if(file){
          const info=runSetup(p.project,a.name,{selected:p.runtimes?.[p.project]})
          if(!(a.tool==='shell'?info.terminals:info.tools[a.tool])?.some(o=>o.file===file))throw Error('请重新选择运行环境。')
        }
        if(file&&!executable(file))throw Error('请重新选择运行环境。')
        const selected={...p.runtimes?.[p.project],[a.tool]:file||undefined}
        store.change({runtimes:{...p.runtimes,[p.project]:selected}})
        return runSetup(p.project,a.name,{selected})
      }
      case 'workspaceFile':{
        if(p.project!==a.project)throw Error('项目已改变，请重新打开。')
        const r=await dialog.showOpenDialog(win,{title:tr('打开文件'),defaultPath:p.project,properties:['openFile']})
        if(r.canceled)return
        const f=r.filePaths[0]
        if(!path.isAbsolute(f)||/^[/\\]{2}/.test(f)||hasSecret(f))throw Error('请核对当前项目和文件名。')
        let folder=p.project
        const rel=path.relative(folder,f)
        if(path.isAbsolute(rel)||rel.split(path.sep)[0]==='..'){
          folder=sourceWorkspace(f,p.projects)
          safeProject(folder)
          const direct=path.dirname(f),options=[tr('取消'),tr('打开项目')]
          if(direct!==folder)options.push(tr('仅打开文件所在目录'))
          const result=await dialog.showMessageBox(win,{type:'question',title:tr('打开项目'),message:tr('选择此文件的项目目录'),detail:folder,
            buttons:options,defaultId:0,cancelId:0})
          if(result.response===2&&options.length===3){folder=direct;safeProject(folder)}else if(result.response!==1)return
        }
        if(!fs.statSync(inside(folder,f)).isFile())throw Error('文件已移动。')
        if(folder!==p.project)store.project(folder,true)
        return {...state(),openFile:path.relative(folder,f)}
      }
      case 'project':{
        let root=a.path
        if(!root){
          const res=await dialog.showOpenDialog(win,{title:'选择项目文件夹',buttonLabel:'打开项目',properties:['openDirectory','createDirectory']})
          if(res.canceled)return null
          root=res.filePaths[0]
        }else if(root===first)root=prepareProject(first)
        else if(!p.projects.includes(root))throw Error('请通过文件选择器打开项目。')
        store.project(root,a.keepCurrent===true);break
      }
      case 'projectDeletePreview':case 'projectDelete':{
        const busy=ids=>dirty&&p.project===a.path||ids.some(id=>jobs.get(id))||
          timers.rows.some(t=>t.enabled&&(t.config.project===a.path||ids.includes(t.config.chat)))
        if(op==='projectDeletePreview'){
          const snapshot=store.bin.projectSnapshot(a.path,busy),token=randomUUID()
          projectPreview={snapshot,token,expires:Date.now()+300000}
          return {path:a.path,token,count:snapshot.ids.length,archived:snapshot.archived,hasMemory:snapshot.hasMemory}
        }
        const preview=projectPreview
        projectPreview=null
        if(!preview||preview.token!==a.token||preview.snapshot.root!==a.path||preview.expires<Date.now())throw Error('请重新确认项目。')
        store.bin.removeProject(preview.snapshot,busy,a.clearMemory===true)
        if(companion.includes(a.path))companion.stop()
        for(const id of preview.snapshot.ids)titles.pending.get(id)?.abort()
        jobs.resync()
        break
      }
      case 'hideProject':{
        if(companion.includes(a.path))companion.stop()
        const projects=p.projects.filter(dir=>dir!==a.path)
        if(!projects.length&&p.project===a.path){store.newChat();store.change({projects});break}
        store.change(p.project===a.path?{projects,project:projects[0],chat:null,access:'default',standalone:false}:{projects});break
      }
      case 'attach':{
        const picked=await dialog.showOpenDialog(win,{title:'引用文件（外部文件将复制到当前项目）',defaultPath:p.project,properties:['openFile','multiSelections']})
        return importPickedFiles(p.project,picked.filePaths,()=>store.prefs.project===p.project&&store.prefs.chat===p.chat)
      }
      case 'mode':
        if(!Object.hasOwn(modes,a.id))throw Error()
        if(a.access&&!['ask','assist','auto','full','default'].includes(a.access))throw Error()
        if(a.access==='full'&&(a.trust!==true||a.id!=='review'||!matches(scope(view()),a.scope)))throw Error('对话或权限已改变，请重新确认。')
        if(p.chat)jobs.clearPhoneGrants(undefined,p.chat)
        if(p.chat&&(!a.access||a.access==='ask'||a.id==='read')){
          const c=jobs.get(p.chat)?.chat||store.get(p.chat)
          if(c?.grants?.length){delete c.grants;store.save(c)}
        }
        store.change({mode:a.id,access:a.access||'ask',fullGrant:a.id==='review'&&a.access==='full'&&a.extended===true?fullConsent(p):null})
        if(p.chat&&jobs.get(p.chat)){
          const {chat}=jobs.get(p.chat),t=chat.turns.at(-1)
          if(!t.plan&&!t.timer){
            if(!t.companion)t.access=a.access||'ask'
            else if(a.id==='read'||a.access==='ask'||!a.access)t.phoneTrusted=false
            store.rememberOptions(chat)
            if(a.access==='full')applyLiveFullAccess(p.chat)
          }
        }
        if(a.id==='read'||p.access==='full'&&a.access!=='full'||p.access!=='ask'&&(!a.access||a.access==='ask'))
          revokeLiveAccess(p.chat,a.id==='read')
        break
      case 'localSelect':
        await catalog.activate(a.service,validateModel('local',a.model))
        break
      case 'select':
        if(a.scope&&!matches(scope(view()),a.scope))throw Error('对话或设置已更改，请核对后重试。')
        store.select(a.id,a.model)
        if(a.id==='local')catalog.refresh(a.id).catch(()=>{})
        jobs.resync()
        break
      case 'handoffPreview':case 'handoff':{
        if(!matches(scope(view()),a.scope))throw Error('对话或设置已更改，请核对后重试。')
        if(!Object.hasOwn(providers,a.id))throw Error('未知平台。')
        if(p.chat&&jobs.get(p.chat))throw Error('请先等待当前任务结束或停止任务。')
        if(op==='handoffPreview')return store.prepareHandoff(a.id,a.model).card
        if(!a.stamp)throw Error('对话或设置已更改，请核对后重试。')
        store.handoff(a.id,a.model,undefined,a.stamp)
        return state()
      }
      case 'removeKey':
        if(!Object.hasOwn(providers,a.id)||a.id==='local')throw Error()
        checkKeyIdle(a.id);audio.forget(a.id);vault.remove(a.id,a.relay||p.relay);catalog.invalidate(a.id);break
      case 'save':{
        const relay=a.id==='relay'?relayURL(a.relay):undefined
        const model=!a.use&&!a.model?.trim()&&relay?'':validateModel(a.id,a.model?.trim())
        const saved=vault.status(relay)[a.id]
        if(relay&&!saved&&!a.key?.trim())throw Error('请填写此平台的 API 密钥。')
        if(a.key?.trim()||saved&&typeof a.remember==='boolean'&&(saved==='stored')!==a.remember){
          checkKeyIdle(a.id)
          audio.forget(a.id)
          await vault.set(a.id,a.key?.trim()||await vault.key(a.id,relay),a.remember!==false,relay)
          catalog.invalidate(a.id)
        }
        if(relay){
          if(p.relay!==relay){
            if(p.provider==='relay'){if(p.standalone)store.newChat();else store.newInWorkspace(p.project)}
            store.change({relay});catalog.invalidate('relay')
          }
          if(model)store.change({vision:{...p.vision,['relay/'+relay+'#'+model]:a.vision===true}})
        }
        if(!a.use)store.change({...(a.id===p.provider&&p.access==='full'&&p.models[a.id]!==model?{access:'ask'}:{}),models:{...store.prefs.models,[a.id]:model}})
        if(a.use){
          store.select(a.id,model)
          if(p.autoModels||a.id==='local')catalog.refresh(a.id).catch(()=>{})
        }
        break
      }
      case 'folders':{
        const project=a.project
        const canManage=()=> (store.prefs.projects.includes(project)||store.prefs.standalone&&project===store.prefs.project&&store.isLoose(project))&&
          !jobs.summary().some(j=>jobs.get(j.id)?.chat.project===project)
        if(!canManage())throw Error('请先结束该目录的任务。')
        const folders=(p.folders?.[project]||[]).slice()
        if(a.remove){const i=folders.indexOf(a.remove);if(i<0)throw Error();folders.splice(i,1)}
        else{
          if(folders.length>=8)throw Error('最多关联 8 个目录。')
          const picked=await dialog.showOpenDialog(win,{properties:['openDirectory']})
          if(picked.canceled)return
          if(store.prefs!==p||!canManage())throw Error('项目或任务已改变，请重新添加目录。')
          const folder=fs.realpathSync.native(picked.filePaths[0])
          safeProject(folder);inside(folder,'.')
          const contains=(x,y)=>{const r=path.relative(x,y);return !path.isAbsolute(r)&&!r.split(path.sep).includes('..')}
          if(hasSecret(folder)||folder===path.parse(folder).root||folder.startsWith('\\\\')||
            [project,...folders,dir].some(x=>contains(x,folder)||contains(folder,x)))throw Error('请选择独立的本机子目录。')
          folders.push(folder)
        }
        store.change({folders:{...p.folders,[project]:folders}})
        break
      }
      case 'goalState':{
        const chat=store.get(p.chat),source=chat?.turns.findLast(t=>t.goal),g=source?.goal
        if(!g||a.chat!==p.chat||g.id!==a.id||jobs.get(p.chat)||!['done','cancelled'].includes(a.state)||
           a.state==='done'&&!['paused','review'].includes(g.state))throw Error()
        if(a.state==='done'&&disputedCompletion(source))throw Error(reviewMessage)
        if(a.state==='done')acceptGoal(chat.project,g)
        else g.state=a.state
        store.save(chat);break
      }
      case 'retryTurn':case 'send':{
        if(!matches(scope(view()),a))throw Error('项目、模型、权限或对话已改变，请核对后重发。')
        jobs.capacity(p.chat)
        const retryId=op==='retryTurn'?a.turn:null
        if(op==='retryTurn'){
          const input=store.retryInput(p.chat,retryId,a.prompt)
          a={...scope(view()),...input}
        }
        const available=a.extensions?.length?scan():[]
        const attachments=selectExtensions(available,a.extensions||[],/^\/(?:plan|规划)(?:\s|$)/i.test(a.prompt?.trim())?'read':p.mode)
        if(attachments.extensions.some(r=>!reviews.permitted(p,available.find(e=>e.id===r.id))))
          throw Error('所选扩展尚未通过当前项目和模型的审核。请在「插件与技能」中重新审核。')
        for(const s of attachments.services){
          const result=await dialog.showMessageBox(win,{type:'warning',title:'启用 MCP 插件',message:tr('允许本轮连接「{name}」？').replace('{name}',()=>s.name),
            detail:'插件启动即可执行程序或访问网络，权限等同当前账户。请确认来源可信。每次工具调用还会单独询问。\n\n'+s.file+'\n\n'+s.startup+'\n\n工作目录\n'+p.project,
            buttons:['取消发送','信任并启用一次'],defaultId:0,cancelId:0})
          if(result.response!==1)return null
        }
        const {value:effort,meta}=effortFor({...p,...catalog.view()})
        if(a.effort!==effort)throw Error('思考档位已刷新，请核对后重发。')
        const studioLocal=a.studioLocal===true,localControl=a.localControl===true
        if(localControl&&(studioLocal||!a.computer||retryId||a.goal||a.editor||a.media?.length||
          a.files.length||a.extensions?.length||p.mode!=='review'||!['auto','full'].includes(p.access)||
          !quickScreenRequest(a.prompt)))throw Error('窗口指令已变化，请重新发送。')
        const localOnly=studioLocal||localControl
        if(!localOnly&&p.provider==='local'&&!catalog.view().local.includes(p.models.local))throw Error('没有可用的本机模型。')
        const key=localOnly?undefined:await vault.key(p.provider,p.relay)
        if(!localOnly&&!p.standalone&&p.autoTitles!==false&&!p.projectTitles?.[p.project]&&![...store.history.values()].some(c=>c.project===p.project))
          projectTitle(store,p.project,{title:path.basename(p.project),source:'pending'})
        const goal=a.goal?startGoal(a.goal,store.get(p.chat)):undefined
        const editor=editorContext(p.project,a.editor)
        const link=computer.verify(a.computer,scope(view()),/^\/(?:plan|规划)(?:\s|$)/i.test(a.prompt?.trim()))
        if(link?.pending){
          if(retryId||a.goal||a.media?.length||a.files.length||a.extensions?.length)throw Error('跨屏操作请单独发送文字指令。')
          await computer.bindDesktop(link,a.prompt,()=>win?.isVisible()&&matches(scope(view()),link.scope)&&!jobs.get(p.chat),
            visionFor(p.provider,p.models[p.provider],meta),win.getNativeWindowHandle().readUInt32LE(0).toString())
          if(computer.verify(a.computer,scope(view()),false)!==link)throw Error()
        }
        if(localControl&&(!link?.named||!link.auto||link.guide||!link.windows?.length))
          throw Error('窗口步骤已变化。请重新发送本轮操作。')
        if(link?.named&&(link.named.prompt!==a.prompt||retryId||a.goal||a.media?.length||a.files.length||a.extensions?.length))throw Error('窗口指令已变化，请重新发送。')
        const mediaInput=scopePdfs(checkMedia(a.media||[],a.files.length),a.prompt)
        const pictures=mediaInput.some(m=>m.image)
        if(studioLocal&&(link||goal||editor||attachments.extensions.length||!localStudioTask(studioBrief({
          mode:p.mode,prompt:a.prompt,files:a.files,mediaInput,turns:[store.get(p.chat)?.turns.at(-1),{prompt:a.prompt}]
        }))))throw Error('本机制作条件已改变，请核对后重发。未调用模型。')
        const localArtwork=!!(pictures&&!link&&!goal&&studioBrief({mode:p.mode,prompt:a.prompt,files:a.files,mediaInput,
          skills:attachments.extensions,editor})?.photos)
        if(a.localArtwork&&!localArtwork)throw Error('配图任务已变化，图片未发送。请重新选择本机排版。')
        if(pictures&&!localArtwork&&!visionFor(p.provider,p.models[p.provider],meta))throw Error(noVision)
        attachments.mediaInput=mediaInput
        const draftRoot=p.project,draftChat=p.chat
        const chat=store.begin(a.prompt,a.files,{...taskOptions(view()),editor,goal,...(studioLocal?{studioLocal:true}:{}),...(localControl?{localControl:true}:{}),...(localArtwork?{localArtwork:true}:{}),...(a.omitMemory===true?{omitMemory:true}:{}),access:p.access,effort,modelName:meta?.name,extensions:attachments.extensions,mediaInput},null,retryId)
        if(!localOnly&&p.autoTitles!==false&&chat.turns.length===1)reserve(store,chat)
        if(link){computer.attach(link,chat);attachments.computer=computer}
        jobs.enqueue(chat,key,{...attachments,workerKey:workerKey(chat)})
        if(!retryId&&!a.goal?.previous)companion.clearSent(draftRoot,draftChat,a.prompt)
        break
      }
      default:throw Error()
    }
    if(['mode','effort','team','select','localSelect','save','policy'].includes(op))store.rememberOptions(jobs.get(store.prefs.chat)?.chat)
    if(localStamp(store.prefs)!==catalog.localStamp)catalog.refresh('local').catch(()=>{})
    return state()
  })
}
function overlay(){
  if(skin)return {color:nativeTheme.shouldUseDarkColors?'#181818':'#f1f1f1',symbolColor:nativeTheme.shouldUseDarkColors?'#cccccc':'#333333',height:34}
  return {color:nativeTheme.shouldUseDarkColors?'#20201f':'#fbfbfa',symbolColor:nativeTheme.shouldUseDarkColors?'#ebeae5':'#2c2b28',height:40}
}
function applyTheme(){
  if(win&&!win.isDestroyed())win.setBackgroundColor(overlay().color)
}
async function start(){
  first=defaultProject(isolated&&process.env.TECHCODE_TEST_PROJECTS?process.env.LOCALAPPDATA:root)
  store=new Store(dir,first);setLocale(store.prefs.language)
  lookup=new LocalLookup(store)
  await patchDesk.restore()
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
  editorPacks=new EditorPacks(dir,registry(net))
  jobs=new Scheduler(store,emit,request)
  const mobileModels=new MobileModels(store,catalog,vault)
  const reviewDesk=new ReviewDesk(store,{
    signal:()=>setImmediate(()=>{if(win&&!win.isDestroyed())emit({type:'reload'})}),
    busy:(ctx,r)=>!!jobs.get(ctx.thread)||[r.name,r.output].some(name=>dirtyFiles.has(dirtyKey(path.resolve(ctx.root,name)))),
    thumbnail:(bytes,detail)=>slideThumbnail(bytes,nativeImage,detail)
  })
  companion=new CompanionPool({computer,windowPeer,appVersion:app.getVersion(),store,jobs,reviews:reviewDesk,storage:safeStorage,data:dir,testing:isolated,guard,models:mobileModels,
    draftsChanged:()=>setImmediate(()=>{if(win&&!win.isDestroyed())emit({type:'reload'})}),
    notify:()=>{if(win&&!win.isDestroyed()&&!win.isFocused())win.flashFrame(true)},
    start:(grants,c,prompt,device,prior,choice,unlocked,extras)=>{
      const receipt=mobileModels.start(jobs,grants,c,prompt,device,prior,choice,unlocked,extras)
      emit({type:'reload'})
      return receipt
    }})
  jobs.mobileAllowed=chat=>companion.accepts(chat)
  jobs.planAllowed=(cfg,chat)=>companion.permitsSchedule(cfg,chat)
  app.once('will-quit',()=>companion.close())
  metrics=new Metrics(dir)
  if(store.fresh)store.newChat()
  titles=new Titles(store,jobs,request,metrics,emit)
  jobs.nameChat=(id,key)=>titles.run(id,key).catch(()=>{})

  jobs.runtime={discover:scan,readPdf,renderMovie,narrateStory,preparePhoto:image=>prepareStudioPhoto(image,nativeImage),
    accountMCP:{tools:()=>accounts.tools(),run:(...args)=>accounts.run(...args)},
    skillOptions:(c,row)=>({permitted:reviews.permitted(extensionScope(c),row),enabled:onDemand(store.prefs,row)}),
    skillCatalog:c=>store.prefs.enabledSkills?.length?scan(c.project):bundledSkills(),
    installRoot:windows?root:path.dirname(process.execPath),skillRoot,web,timeline,
    isDirty:full=>dirtyFiles.has(dirtyKey(full)),
    remember:(project,text,chatId)=>{
      if(chatId){
        const c=jobs.get(chatId)?.chat
        if(!c||c.project!==project)throw Error('记忆目标已变更。')
        if((c.memory||'').split('\n').includes(text))return
        const note=[c.memory,text].filter(Boolean).join('\n')
        if(note.length>4000||hasSecret(note))throw Error('请先整理对话记忆，限 4,000 字。')
        c.memory=note;store.save(c);emit({type:'reload'});return
      }
      const memories={...store.prefs.memories},value=memories[project]||''
      if(value.split('\n').includes(text))return
      const next=[value,text].filter(Boolean).join('\n')
      if(next.length>4000||hasSecret(next))throw Error('请先在设置中整理记忆，最多 4,000 字。')
      store.change({memories:{...memories,[project]:next}});emit({type:'reload'})
    },
    schedule:(c,args,ask)=>propose(c,args,ask,store,timers,view),record:u=>metrics.add(u)}
  timers=new Timers(dir,timed,emit,(id,h,row)=>{
    // An unrelated later message in the same chat is not this scheduled run.
    const turns=jobs.get(id)?.chat.turns||store.get(id)?.turns
    const turn=turns?.findLast(t=>t.timer===row.id&&(h.turn?t.id===h.turn:t.at>=h.time))
    return turn?.status==='queued'?'running':turn?.status
  })
  timers.onStartFailure=(thread,run)=>{
    if(store.history.has(thread))store.ledger.recordEvent(thread,run,'schedule-failed')
  }
  companion.timers=timers
  const tick=startup=>{if(!lock&&!ctrl)guard(()=>timers.tick(Date.now(),startup)).catch(()=>emit({type:'queue-error'}))}
  tick(true)
  setInterval(()=>{if(timers.rows.some(r=>r.enabled&&r.next<=Date.now()))tick(false)},4000).unref()
  nativeTheme.themeSource=store.prefs.theme
  Menu.setApplicationMenu(null)
  win=new BrowserWindow({
    width:1320,height:861,minWidth:760,minHeight:570,show:false,
    title:'TechCode',...(process.platform==='darwin'?{}:{frame:false}),backgroundColor:overlay().color,
    icon,
    webPreferences:{preload:path.join(app.getAppPath(),'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webviewTag:false,spellcheck:false,devTools:!app.isPackaged}
  })
  web.bind(win)
  if(windows){
    const badge=nativeImage.createFromPath(path.join(app.getAppPath(),'techcode.png'))
    if(!badge.isEmpty())computer.badge=badge.resize({width:32,height:32}).toPNG().toString('base64')
  }
  for(const event of ['suspend','lock-screen'])powerMonitor.on(event,()=>{presentationCheck?.controller.abort();openingWindow?.abort();computer.stop(true);web.revoke()})
  for(const event of ['suspend','lock-screen'])powerMonitor.on(event,()=>companion.pause(event))
  for(const event of ['resume','unlock-screen'])powerMonitor.on(event,()=>companion.resume(event))
  if(!isolated&&app.isPackaged)companion.restoreUpgrade(app.getVersion())
  // Stop before a local modal or editor consumes Escape.
  win.webContents.on('before-input-event',(event,input)=>{
    if(input.type==='keyDown'&&input.key==='Escape'&&(computer.link?.escape||openingWindow)){
      openingWindow?.abort()
      event.preventDefault()
      computer.stop(true)
    }
  })
  win.on('hide',()=>{openingWindow?.abort();computer.stop(true)})
  win.webContents.on('render-process-gone',()=>computer.stop(true))
  win.on('closed',()=>computer.stop(true))
  pet=new Companion(win,{dir,view,action,jobs,icon})
  nativeTheme.on('updated',applyTheme)
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  audio=new AudioService(vault,request,url=>win.webContents.session.resolveProxy(url))
  win.webContents.on('render-process-gone',()=>talk?.close())
  win.on('closed',()=>talk?.close())
  talk=new TalkService({audio,state:()=>store.prefs,kit:windows?new VoiceKit(dir):null,
    active:id=>id?jobs.get(id):jobs.summary().some(item=>item.provider==='local'),stopTask:id=>jobs.stop(id)})
  const unwatch=audio.watchPower(powerMonitor,()=>{
    talk.close()
    pet.record=false
    for(const target of [win,pet.quick]){
      if(target&&!target.isDestroyed()&&!target.webContents.isDestroyed())target.webContents.send('change',{type:'quiet'})
    }
  })
  win.once('closed',unwatch)
  const mic=wc=>wc&&[win.webContents,pet.quick?.webContents].includes(wc)&&audio.microphone(wc.id)
  win.webContents.session.setPermissionCheckHandler((wc,type,origin,d)=>type==='media'&&d.mediaType==='audio'&&mic(wc))
  win.webContents.session.setPermissionRequestHandler((wc,type,reply,d)=>reply(!!(type==='media'&&d.mediaTypes?.length===1&&d.mediaTypes[0]==='audio'&&mic(wc))))
  win.webContents.on('render-process-gone',()=>{talk.close();audio.cancel(win.webContents.id)})
  win.on('blur',()=>{
    if(win.isDestroyed()||win.webContents.isDestroyed())return
    const event=talk.blur(win.webContents.id)
    if(event)win.webContents.send('change',event)
  })
  win.on('hide',()=>{talk.close();audio.cancel(win.webContents.id);win.webContents.send('change',{type:'quiet'})})
  pet.cancelAudio=()=>{if(pet.quick)audio.cancel(pet.quick.webContents.id)}
  win.webContents.on('context-menu',(_e,info)=>{
    const items=info.isEditable?[{label:'撤销',role:'undo'},{type:'separator'},{label:'剪切',role:'cut'},{label:'复制',role:'copy'},{label:'粘贴',role:'paste'},{label:'全选',role:'selectAll'}]:
      info.selectionText?[{label:'复制',role:'copy'}]:[]
    if(items.length)Menu.buildFromTemplate(items).popup({window:win})
  })
  win.webContents.on('did-start-navigation',()=>patchDesk.cancel())
  win.webContents.on('render-process-gone',()=>{runChoice?.controller.abort();companion.stop();patchDesk.cancel();shells.close();jobs.stopAll().finally(()=>win.reload())})
  // Reloading replaces the xterm buffers. Never leave unreachable PTYs running.
  win.webContents.on('did-navigate',()=>shells.close())
  ipcMain.handle('local-app',async(event,op,args)=>{
    try{
      if(op==='audio'&&(from(event,win,homePage)||(pet.open&&from(event,pet.quick,path.join(app.getAppPath(),'quick.html')))))
        return {value:await audio.handle(event.sender.id,args.kind,args,store.prefs.voice)}
      if(!from(event,win,homePage))return {value:await pet.handle(event,op,args)}
      if(op==='dictation'){
        const id=event.sender.id,link=computer.link,screen=args.screen===true,roomKey=args.roomKey
        const {project,chat,provider}=store.prefs,model=store.prefs.models[provider]
        const focused=()=>!!win&&!win.isDestroyed()&&win.isVisible()&&win.isFocused()
        const same=()=>win&&!win.isDestroyed()&&win.isVisible()&&win.webContents.id===id&&
          (!args.conversation||focused())&&
          (roomKey===undefined?!talk.room:!screen&&talk.mayDictate(id,roomKey,args.conversation))&&
          (!screen||link?.registered&&link.app&&computer.link===link)&&
          project===store.prefs.project&&chat===store.prefs.chat&&provider===store.prefs.provider&&model===store.prefs.models[provider]
        const verifier=args.conversation&&args.kind==='start'?talk.kit?.verifier:undefined
        const prepare=entry=>talk.prepare(id,entry)
        return {value:await dictation(audio,id,args,{same,focused,screen,roomKey,verifier,prepare,language:store.prefs.language||'zh-CN'})}
      }
      if(op==='screenMic'){
        const id=event.sender.id,d=computer.link
        const valid=()=>d?.app&&d.registered&&computer.link===d&&win.isVisible()&&!audio.holds.size
        const {token,kind,data}=args
        try{
          if(!valid()||typeof token!=='string'||token.length!==36)throw Error('跨屏会话已结束。')
          const entry=audio.pending.get(id)
          if(kind==='start'&&!entry){
            audio.pending.set(id,{kind,token,provider:'local-screen',time:Date.now(),ctl:new AbortController()})
            return {value:true}
          }
          if(kind!=='asr'||entry?.provider!=='local-screen'||entry.token!==token||!audio.microphone(id))throw Error('请重新开启麦克风。')
          entry.kind='caption'
          try{
            const result=await localTranscript(data,store.prefs.language||'zh-CN',entry.ctl.signal)
            if(!valid()||audio.pending.get(id)!==entry)throw Error('录音已停止。')
            return {value:result.text}
          }finally{audio.cancel(id,token)}
        }finally{if(data instanceof Uint8Array)data.fill(0)}
      }
      if(op==='voiceRoom')return {value:await talk.handle(event.sender.id,args)}
      const value=await action(op,args)
      if(['theme','palette','manage'].includes(op))pet.signal()
      if(op==='theme'||(value?.history&&op!=='init'))pet.sync()
      return {value}
    }
    catch(e){
      let error=e.code==='ENOENT'?'找不到此文件或项目，请重新选择。':
        e.code==='EPERM'||e.code==='EACCES'?'权限不足，请检查文件夹权限。':
        /[\u4e00-\u9fa5]/.test(e.message)&&!hasSecret(e.message)?e.message:'操作未完成，请检查连接、权限或设置。'
      return {error:tr(error)}
    }
  })
  let savingBrowser=false,browserSaved=false
  app.on('before-quit',e=>{
    audio.quiet()
    if(updates.installing){e.preventDefault();win.show();return}
    if(ctrl||!dirty&&!jobs.running&&!shells.sessions.size&&!toolWindows?.tasks().length){
      if(web.personalSession&&!browserSaved){
        e.preventDefault()
        if(!savingBrowser){
          savingBrowser=true
          // Keep Chromium alive long enough to commit a just-completed login.
          // Do not leave the application stuck if the storage service is down.
          Promise.race([web.persistPersonal(),new Promise(resolve=>setTimeout(resolve,2000))]).finally(()=>{
            browserSaved=true;savingBrowser=false;app.quit()
          })
        }
        return
      }
      pet.quitting=true;return
    }
    browserSaved=false
    e.preventDefault()
    showExit()
  })
  win.on('close',e=>{
    if(pet.quitting)return
    e.preventDefault()
    if(pet.stay)pet.background()
    else setImmediate(()=>app.quit())
  })
  win.on('closed',()=>{presentationCheck?.controller.abort();runChoice?.controller.abort();companion.stop();accounts.close();repairs.cancel();patchDesk.cancel();evolution.cancel();reviews.cancel();titles.cancel();shells.close();web.close();pet.close()})
  win.once('ready-to-show',()=>{
    if(process.argv.includes('--start-hidden'))return
    win.show()
    try{
      pet.start()
      if(process.argv.includes('--pet'))pet.showQuick()
    }catch{emit({type:'pet-error'})}
  })
  protocol.handle('techcode',req=>{
    const u=new URL(req.url),f=u.pathname.slice(1)
    if(req.method==='GET'&&u.host==='desktop'&&f.startsWith('local-wall-'))return privatePicture(dir,store.prefs.privateWall,f)
    if(req.method!=='GET'||u.host!=='desktop'||!(wallAssets.has(f)||editorAssets.has(f)||/^(index\.html|pdf-(?:cmaps|basefonts)\.js|(ui|monaco|pdf|worker-(ts|css|html|json|editor|office|clip|pdf|voice))\.(js|css)|(openai|deepseek|local)\.svg|(xiaohong|xiaoju(-work|-sleep)?|agent-\d{1,2})\.webp|techcode\.ico)$/.test(f)))return new Response(null,{status:404})
    const type={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',webp:'image/webp',ico:'image/x-icon'}[path.extname(f).slice(1)]
    return new Response(fs.readFileSync(path.join(app.getAppPath(),f)),{headers:{'content-type':type,'x-content-type-options':'nosniff',...(f.startsWith('worker')?{'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'none'"}:{})}})
  })
  win.loadURL(homePage)
  refresh()
  catalog.auto();if(!isolated)updates.auto(true)
  setInterval(()=>catalog.auto(),6*3600*1000).unref()
  const idleTick=async()=>{if(windows&&!isolated&&updates.ready&&updates.info.idleInstall&&!installBlocked(blocking(),true))
    try{await installVerified(true,updates.ready.v)}catch{deferredVersion=updates.info.v}}
  setInterval(idleTick,30000).unref()
  powerMonitor.on('resume',()=>{activityAt=Date.now()})
}
if(!app.requestSingleInstanceLock())app.quit()
else{
  let opening
  const launch=async(argv)=>{
    if(historyOnly(argv)){dialog.showErrorBox('未进入离线审阅','TechCode 仍在正常运行。请完全退出后再使用 --offline-history 启动。');return}
    const id=windows?launchId(argv):null
    if(id!==null){
      try{
        if(!id||ctrl)throw Error()
        localTools().open(id)
      }catch{
        dialog.showErrorBox('无法打开快应用','请从 TechCode 侧栏的快应用检查此工具是否已移除或更换。')
        if(!opening&&BrowserWindow.getAllWindows().length===0)app.quit()
      }
      return
    }
    if(!opening){opening=start();return opening}
    await opening
    if(argv.includes('--pet'))pet?.showQuick()
    else{pet?.main();if(argv.includes('--ide'))emit({type:'ide'})}
  }
  app.on('activate',()=>{if(win&&!win.isDestroyed()&&!pet?.quitting)pet?.main()})
  app.on('second-instance',(_e,argv)=>{launch(argv).catch(()=>{})})
  app.on('window-all-closed',()=>app.quit())
  app.whenReady().then(()=>launch(process.argv)).catch(e=>{dialog.showErrorBox('无法启动',e?.code==='PREFERENCES_FORMAT'?preferenceError:'请检查本地应用目录和历史文件是否可读。');app.quit()})
}
