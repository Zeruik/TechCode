import {petRequest,petDecision} from './pet-request.mjs'
import {providers} from './providers.mjs'
import {tr} from './i18n.mjs'
import {app, BrowserWindow, screen, Menu, Tray,nativeImage} from 'electron'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {put,read} from './store.mjs'
import {brief,briefTurn,quickPool,taskNotices,favorites,scope,matches,catBounds,quickBounds,petOptions,petLabels,petSizes} from './companion-state.mjs'

const file=id=>path.join(app.getAppPath(),id+'.html')
const live=w=>w&&!w.isDestroyed()
const post=(w,event)=>{if(live(w)&&!w.webContents.isDestroyed())w.webContents.send('change',event)}
const forwardMouse=['darwin','win32'].includes(process.platform)
const hidden=process.argv.includes('--start-hidden')
export function from(event,w,url){
  return live(w)&&event.sender===w.webContents&&event.senderFrame===w.webContents.mainFrame&&
    event.senderFrame?.url===(url.startsWith('techcode://')?url:pathToFileURL(url).href)
}
export class Companion{
  constructor(win,{dir,view,action,jobs,icon}){
    Object.assign(this,{win,view,action,jobs,icon})
    this.file=path.join(dir,'pet.json')
    try{this.prefs=petOptions(read(this.file,{}))}catch{this.prefs=petOptions()}
    this.open=false
    this.drag=null
    this.displays=()=>{if(live(this.cat)||this.open)this.position()}
    for(const e of ['display-removed','display-metrics-changed','display-added'])screen.on(e,this.displays)
  }
  create(id,bounds){
    const w=new BrowserWindow({...bounds,show:false,skipTaskbar:true,transparent:true,frame:false,hasShadow:false,
      backgroundColor:'#00000000',resizable:false,fullscreenable:false,maximizable:false,minimizable:false,
      focusable:id==='quick',alwaysOnTop:this.prefs.top,icon:this.icon,
      webPreferences:{preload:path.join(app.getAppPath(),'preload.cjs'),nodeIntegration:false,contextIsolation:true,
        sandbox:true,webviewTag:false,spellcheck:false,devTools:!app.isPackaged}})
    w.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    w.webContents.on('will-navigate',e=>e.preventDefault())
    if(id==='quick')w.webContents.on('context-menu',(_e,info)=>{
      const items=info.isEditable?[{label:'剪切',role:'cut'},{label:'复制',role:'copy'},{label:'粘贴',role:'paste'},{label:'全选',role:'selectAll'}]:
        info.selectionText?[{label:'复制',role:'copy'}]:[]
      if(items.length)Menu.buildFromTemplate(items).popup({window:w})
    })
    w.on('close',e=>{
      if(this.quitting)return
      e.preventDefault()
      if(id==='quick')this.hideQuick()
      else this.configure({enabled:false})
    })
    w.webContents.on('render-process-gone',()=>{if(!this.quitting)w.reload()})
    w.once('ready-to-show',()=>{
      if(id==='pet'&&this.prefs.enabled&&!hidden)w.showInactive()
      if(id==='quick'&&this.open)this.reveal()
    })
    w.loadFile(file(id))
    return w
  }
  bounds(point=this.prefs.position,display){
    const area=(display||(point?screen.getDisplayNearestPoint(point):screen.getDisplayMatching(this.win.getBounds()))).workArea
    const cat=catBounds(area,point,this.prefs.size,true)
    return {cat,quick:quickBounds(area,cat)}
  }
  position(point,display){
    const b=this.bounds(point,display)
    if(live(this.cat))this.cat.setBounds(b.cat)
    if(this.open&&live(this.quick))this.quick.setBounds(b.quick)
    this.prefs.position={x:b.cat.x,y:b.cat.y}
  }
  menu(){
    const p=this.prefs
    const apply=change=>()=>{
      try{this.configure(change)}catch{this.main();post(this.win,{type:'pet-error'})}
    }
    return Menu.buildFromTemplate([
      {label:tr('快捷对话'),click:()=>this.showQuick()},
      {label:'打开 TechCode',click:()=>this.main()},
      {type:'separator'},
      {label:'桌宠大小',submenu:Object.entries(petLabels).map(([size,label])=>({label:tr(label),type:'radio',checked:size===p.size,click:apply({size})}))},
      {label:'置顶显示',type:'checkbox',checked:p.top,click:apply({top:!p.top})},
      {label:'还原位置',click:apply({reset:true})},
      {label:p.enabled?'隐藏桌宠':'显示桌宠',click:apply({enabled:!p.enabled})},
      {type:'separator'},
      {label:'退出 TechCode',click:()=>app.quit()}
    ])
  }
  start(){
    if(!hidden&&!this.tray){
      const icon=process.platform==='win32'?this.icon:nativeImage.createFromPath(this.icon)
      if(process.platform!=='win32'&&icon.isEmpty())throw Error('找不到托盘图标。')
      this.tray=new Tray(process.platform==='win32'?icon:icon.resize({width:process.platform==='darwin'?20:24}))
      this.tray.setToolTip('TechCode')
      this.tray.on('click',()=>this.main())
    }
    this.tray?.setContextMenu(this.menu())
    if(!this.prefs.enabled)return
    if(!live(this.cat))this.cat=this.create('pet',this.bounds().cat)
    this.position()
    this.signal()
    if(!hidden)this.cat.showInactive()
  }
  configure(change){
    const p={...this.prefs}
    for(const k of ['enabled','top','stay','preview','bar'])if(typeof change[k]==='boolean')p[k]=change[k]
    if(Object.hasOwn(petLabels,change.size))p.size=change.size
    if(change.reset)p.position=null
    this.prefs=p
    this.start()
    if(!p.enabled){
      this.hideQuick()
      if(live(this.cat))this.cat.destroy()
      this.cat=null
      if(!this.tray&&!this.win.isVisible())this.main()
    }
    for(const w of [this.cat,this.quick])if(live(w))w.setAlwaysOnTop(p.top)
    put(this.file,p)
    post(this.win,{type:'pet-options',pet:p})
    this.signal()
    return true
  }
  main(target,id){
    this.hideQuick()
    if(!hidden){
      if(this.win.isMinimized())this.win.restore()
      this.win.show();this.win.focus()
    }
    if(target)post(this.win,{type:'route',target,id})
  }
  get stay(){return this.prefs.stay&&!!this.tray}
  background(){
    this.hideQuick()
    this.win.hide()
    if(live(this.cat))this.cat.showInactive()
  }
  reveal(){
    if(!hidden){this.quick.show();this.quick.focus()}
    this.sync(true)
  }
  showQuick(){
    clearTimeout(this.quickIdle);this.quickIdle=null
    if(this.prefs.enabled&&!live(this.cat))this.start()
    this.open=true
    if(!live(this.quick))this.quick=this.create('quick',this.bounds().quick)
    else{this.position();this.reveal()}
    this.signal()
    return true
  }
  hideQuick(){
    if(!this.open)return
    this.open=false
    this.record=false;this.cancelAudio?.()
    if(live(this.quick))this.quick.hide()
    post(this.quick,{type:'collapse'})
    const w=this.quick
    const check=this.quickIdle=setTimeout(async()=>{
      if(this.open||!live(w)||this.quick!==w||this.quitting)return
      // Read only a boolean from our own collapsed renderer. Fail closed:
      // drafts, a pending send, or a user's scroll position keep it alive.
      const idle=await w.webContents.executeJavaScript("document.documentElement.dataset.quickIdle==='1'").catch(()=>false)
      if(!idle||this.quickIdle!==check||this.open||!live(w)||this.quick!==w||this.quitting)return
      this.quick=null;w.destroy()
    },12000)
    this.signal()
  }
  sync(focus=false){
    if(this.open)post(this.quick,{type:'brief',data:brief(this.view()),focus})
  }
  counts(){
    const pool=this.jobs.summary().map(j=>({...j,turn:this.jobs.get(j.id)?.chat.turns.at(-1)?.id}))
    const prefs=this.jobs.store.prefs,last=this.last,record=last&&this.jobs.store.history.get(last.id)
    const notices=taskNotices(pool,record&&!record.archived?last:null,this.prefs.preview)
    return {look:prefs.petStyle,language:prefs.language,theme:prefs.theme,palette:prefs.palette,forward:forwardMouse,
      open:this.open,bar:this.prefs.bar,count:pool.length,confirm:pool.filter(j=>j.status==='approval').length,notices,notice:notices[0]||null}
  }
  signal(finished){
    if(!live(this.cat))return
    const data=this.counts(),side=petSizes[this.prefs.size],{width}=this.bounds().cat
    const rect=(w,y,h)=>({x:Math.floor((width-w)/2),y,width:w,height:h})
    const shape=[rect(side,70,side),rect(data.bar?150:66,70+side,data.bar?50:28)]
    if(data.notice)shape.push(rect(width,0,70))
    if(!forwardMouse&&typeof this.cat.setShape==='function'){
      try{this.cat.setShape(shape)}catch{} // A compositor can decline custom shapes.
    }
    post(this.cat,{type:'counts',data,finished})
  }
  update(e){
    if(this.quitting)return
    if(e.type==='language'){this.signal();this.sync();this.tray?.setContextMenu(this.menu())}
    if(e.type==='finished'){
      const t=this.jobs.store.get(e.id)?.turns.at(-1)
      this.last={...e,turn:t?.id,start:t?.start||t?.at,end:t?.end||Date.now(),reply:this.prefs.preview&&t?briefTurn(t).reply.replace(/\s+/g,' ').slice(0,90):''}
      clearTimeout(this.until)
      this.until=setTimeout(()=>{this.last=null;this.signal()},11000)
    }
    if(e.type==='pool'||e.type==='finished')this.signal(e.type==='finished'?e.status:undefined)
    if(!this.open)return
    if(e.type==='turn'&&e.chatId===this.jobs.store.prefs.chat)post(this.quick,{type:'brief-turn',chat:e.chatId,turn:briefTurn(e.turn),request:petRequest(e.pending?.[0])})
    if(e.type==='pool')post(this.quick,{type:'brief-pool',pool:quickPool(e.pool,this.jobs.store.prefs.chat)})
    if(e.type==='catalog'||e.type==='status')this.sync()
  }
  move({phase,x,y}){
    if(!['start','move','drop','cancel'].includes(phase)||![x,y].every(v=>Number.isFinite(v)&&Math.abs(v)<100000))throw Error()
    // Global desktop DIPs follow the pointer's monitor even at a mixed-DPI seam.
    if(process.platform==='win32')({x,y}=screen.getCursorScreenPoint())
    if(phase==='start'){
      this.drag={x,y,from:this.cat.getBounds(),moved:false}
      return
    }
    const d=this.drag
    if(!d)return
    if(phase!=='cancel'){
      if(Math.hypot(x-d.x,y-d.y)>=5)d.moved=true
      if(d.moved)this.position({x:Math.round(d.from.x+x-d.x),y:Math.round(d.from.y+y-d.y)},screen.getDisplayNearestPoint({x,y}))
    }
    if(phase==='move')return
    this.drag=null
    if(d.moved)put(this.file,this.prefs)
    else if(phase==='drop')this.open?this.hideQuick():this.showQuick()
  }
  // Strip caller-supplied extras. Neither view has an IPC route to credentials,
  // file access, extension loading, the full transcript, or permission decisions.
  async handle(event,op,a={}){
    if(this.prefs.enabled&&from(event,this.cat,file('pet'))){
      if(op==='counts')return this.counts()
      if(op==='passthrough'&&forwardMouse&&!this.drag){
        this.cat.setIgnoreMouseEvents(!!a.value,{forward:true});return true
      }
      if(op==='bar')return this.configure({bar:!this.prefs.bar})
      if(op==='notice'){
        const task=this.counts().notices.find(n=>n.id===a.id&&n.turn===a.turn)
        if(!task?.turn)throw Error('任务已变化，请重试。')
        if(this.jobs.store.prefs.chat!==task.id)post(this.win,{type:'sync',info:await this.action('open',{id:task.id})})
        if(scope(this.view()).last!==task.turn)throw Error('任务已变化，请重试。')
        return this.showQuick()
      }
      if(op==='dictate'){
        if(!this.jobs.store.prefs.voice?.asr){this.main('voice');return true}
        this.record=true
        this.showQuick()
        post(this.quick,{type:'dictate'})
        return true
      }
      if(op==='menu'){this.menu().popup({window:this.cat});return true}
      if(op==='drag'){this.move(a);return true}
      if(op==='toggle'){this.open?this.hideQuick():this.showQuick();return true}
    }
    if(this.open&&from(event,this.quick,file('quick'))){
      if(op==='brief')return brief(this.view())
      if(op==='voice'){this.main('voice');return true}
      if(op==='consumeMic'){const value=!!this.record;this.record=false;return value}
      if(op==='collapse'){this.hideQuick();return true}
      if(op==='expand'){
        if(a.models&&this.jobs.get(this.jobs.store.prefs.chat))throw Error('请先打开新对话，再切换模型。')
        this.main(a.models?'models':'chat',Object.hasOwn(providers,a.id)?a.id:undefined)
        return true
      }
      if(op==='copy')return this.action('copy',{text:a.text})
      if(op==='petDecision'){
        const s=this.view(),where=scope(s)
        if(!matches(where,a.scope))throw Error('对话或权限已改变，请重新确认。')
        const {question}=this.jobs.activeRequest(where.chat,where.last,a.call)
        petDecision(this.jobs,petRequest(question),where,a)
        this.sync();return true
      }
      if(op==='review'){
        if(!this.jobs.get(a.id)?.job?.pending.size)throw Error('这项确认已处理。')
        if(this.jobs.store.prefs.chat!==a.id){
          const s=await this.action('open',{id:a.id})
          post(this.win,{type:'sync',info:s})
        }
        this.main('review')
        return true
      }
      if(['submit','fresh','cancel','choose','think','quickFollow'].includes(op)){
        const view=this.view(),current=scope(view)
        if(!matches(current,a.scope))throw Error('对话或设置已更改，请核对后重试。')
        if(op==='cancel'){
          if(current.chat)this.jobs.stop(current.chat)
          return true
        }
        let s
        if(op==='quickFollow'){
          if(!['insert','queue'].includes(a.kind))throw Error('未知操作。')
          s=await this.action('follow',{id:current.chat,turn:current.last,kind:a.kind,text:a.prompt})
        }
        if(op==='choose'||op==='think'){
          if(this.jobs.get(current.chat))throw Error('请先打开新对话，再调整模型。')
          if(op==='think')s=await this.action('effort',{scope:a.scope,value:a.value})
          else{
            const pick=favorites(view).find(o=>o.id===a.id&&o.model===a.model&&o.ready)
            if(!pick)throw Error('请先在主窗口配置该模型。')
            s=await this.action('select',{id:pick.id,model:pick.model})
          }
        }
        if(op==='fresh')s=await this.action('new')
        if(op==='submit'){
          if(!view.engine)throw Error('TechCode 未就绪，请在主窗口检查运行环境。')
          s=await this.action('send',{...current,prompt:a.prompt,files:[],extensions:[]})
        }
        if(!s)return false
        post(this.win,{type:'sync',info:s})
        this.sync(op!=='think')
        return true
      }
    }
    throw Error('此窗口无权执行这项操作。')
  }
  close(){
    clearTimeout(this.quickIdle)
    clearTimeout(this.until)
    this.quitting=true
    this.tray?.destroy()
    for(const w of [this.quick,this.cat])if(live(w))w.destroy()
    for(const e of ['display-removed','display-metrics-changed','display-added'])screen.off(e,this.displays)
  }
}
