import {automaticPhoneTurn,homeProfile,destinationMatches} from './phone-continuity.mjs'
import {readDecisions} from './branch-decisions.mjs'
import {resolveFork,storeFork,borrowedFile,cut,invalidateForks,epoch} from './fork-lineage.mjs'
import {applyNoteBlocks} from './note-control.mjs'
import {NoteRecords} from './note-records.mjs'
import {replaceFile} from './replace-file.mjs'
import {createRun,recoverRun,markStorageFailure} from './run-state.mjs'
import {expirePluginTickets} from './mcp-journal.mjs'
import {hasPluginReceipt,presentedTurn,completedRun} from './run-projection.mjs'
import fs from 'node:fs'
import {indexWork} from './work-map.mjs'
import {indexScope} from './scope-version.mjs'
import {indexNotes} from './rolling-memory.mjs'
import {omitNotes,availableNotes,requestsPrivacy,inheritedPrivacy} from './turn-privacy.mjs'
import {transferPlan,materialize,continuationTitle} from './model-transfer.mjs'
import {holdInserts} from './phone-policy.mjs'
import {chatLookup} from './chat-lookup.mjs'
import {localProfile,savedLocalProfile,localContextKey,endpointKey,chatLocal,modelKey} from './local-profile.mjs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {providers,relayURL,validateModel,validateKey,hasSecret} from './providers.mjs'
import {bindGoal,recordGoalFiles} from './goal-receipts.mjs'
import {finishGoal} from './goals.mjs'
import {highlightsVersion} from './release-info.mjs'
import {Recycle} from './recycle.mjs'
import {inside,safeProject} from './paths.mjs'
import {migratedWall} from './wallpapers.mjs'
import {checkMedia,invalid,scopePdfs,clipName,clipBytes} from './attachments.mjs'

export function read(file,def){
  if(!fs.existsSync(file))return def
  return JSON.parse(fs.readFileSync(file,'utf8'))
}
// Check the fields consumed by the first migration before it can write a
// wallpaper or agent-limit change. Unknown settings stay with their owner.
export const preferenceError='本地配置无法读取或格式不兼容。请检查 preferences.json 或恢复兼容的备份。'
export function readPreferences(file,initial=false){
  let raw
  const invalid=()=>Object.assign(Error(preferenceError),{code:'PREFERENCES_FORMAT'})
  try{raw=fs.readFileSync(file,'utf8')}catch(e){
    if(initial&&e.code==='ENOENT')return
    throw invalid()
  }
  let prefs
  try{prefs=JSON.parse(raw)}catch{throw invalid()}
  const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
  const location=v=>typeof v==='string'&&v.trim()&&!v.includes('\0')
  if(!record(prefs)||!record(prefs.models)||!location(prefs.project)||
    (prefs.projects!==undefined&&(!Array.isArray(prefs.projects)||!prefs.projects.every(location))))
    throw invalid()
  return prefs
}

export function put(file,obj){
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const tmp=file+'.'+randomUUID()+'.tmp'
  const data=JSON.stringify(obj)
  const fd=fs.openSync(tmp,'wx',0o600)
  try{
    try{
      fs.writeFileSync(fd,data)
      fs.fsyncSync(fd)
    }finally{fs.closeSync(fd)}
    replaceFile(tmp,file)
  }catch(e){
    try{fs.unlinkSync(tmp)}catch{}
    throw e
  }
}
const slot=(id,relay)=>id==='relay'?id+'#'+relayURL(relay):id
export class Vault{
  constructor(data,protect){
    this.file=path.join(data,'vault.json')
    this.protect=protect
    this.once=new Map()
  }
  // Changes when the OS-encrypted credential is replaced. No plaintext
  // and no session-only credentials may take part in update handoff.
  binding(id,relay){
    const bind=slot(id,relay)
    if(this.once.has(bind))return
    const ciphertext=read(this.file,{})[bind]
    if(typeof ciphertext==='string')return createHash('sha256').update(ciphertext).digest('hex')
  }
  async key(id,relay){
    const bind=slot(id,relay)
    if(id==='local')return ''
    if(this.once.has(bind))return this.once.get(bind)
    const ciphertext=read(this.file,{})[bind]
    if(!ciphertext)throw Error('请在「模型连接」中填写此服务的 API 密钥。')
    try{
      const {result}=await this.protect.decryptStringAsync(Buffer.from(ciphertext,'base64'))
      const data=JSON.parse(result)
      if(data.id!==bind)throw Error()
      validateKey(id,data.key)
      return data.key
    }catch{throw Error('当前 Windows 账户无法解密密钥，请重新填写。')}
  }
  async set(id,key,remember=true,relay){
    const bind=slot(id,relay)
    validateKey(id,key)
    if(!remember){this.remove(id,relay);this.once.set(bind,key);return}
    if(!await this.protect.isAsyncEncryptionAvailable()||process.platform==='linux'&&!/^(gnome_libsecret|kwallet[56]?|gnome_keyring)$/.test(this.protect.getSelectedStorageBackend?.()||''))throw Error('Windows 密钥保护暂时不可用，未保存密钥。')
    const bytes=await this.protect.encryptStringAsync(JSON.stringify({id:bind,key}))
    put(this.file,{...read(this.file,{}),[bind]:bytes.toString('base64')})
    this.once.delete(bind)
  }
  remove(id,relay){
    const bind=slot(id,relay),data=read(this.file,{})
    delete data[bind]
    put(this.file,data)
    this.once.delete(bind)
  }
  relays(){
    return [...new Set([...this.once.keys(),...Object.keys(read(this.file,{}))])].filter(k=>k.startsWith('relay#')).map(k=>k.slice(6))
  }
  relayStates(){return Object.fromEntries(this.relays().map(u=>[u,this.once.has('relay#'+u)?'session':'stored']))}
  status(relay){
    const data=read(this.file,{})
    return Object.fromEntries(Object.keys(providers).filter(id=>id!=='local').map(id=>{
      if(id==='relay'&&!relay)return [id,false]
      const bind=slot(id,relay)
      return [id,this.once.has(bind)?'session':data[bind]?'stored':false]
    }))
  }
}

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
// Snapshot foreground choices independently of turns (including /plan and scheduled turns).
function choices(p){
  const model=p.models[p.provider],k=modelKey(p)
  return {model,...(p.provider==='relay'?{relay:p.relay}:{}),...(p.provider==='local'?{localService:localProfile(p.localService,model)}:{}),
    mode:p.mode,access:p.access,...(p.access==='full'&&p.fullGrant?{fullGrant:p.fullGrant}:{}),effort:p.effort?.[k],team:p.teams?.[k],lead:p.lead}
}
const initialAccess=p=>['auto','assist'].includes(p.freshAccess)?p.freshAccess:'ask'
function interruptChat(c,at){
  const t=c.turns.at(-1)
  holdInserts(c,t,t.status==='running')
  if(c.followups?.length)c.paused=true
  t.end=at
  recoverRun(t)
  if(t.goal){
    recordGoalFiles(c.project,t)
    finishGoal(t)
    if(t.goal.reason==='stopped')t.goal.reason='restart'
  }
  for(const child of t.workers||[])if(['queued','running','approval'].includes(child.status)){child.status='stopped';child.end=t.end}
  for(const i of t.items||[])if(i.kind==='tool')i.end??=t.end
}

export class Store{
  // Search handles are local to this process. A restored value does not
  // restore the grant from a panel that was opened before the change.
  lookupEpoch=0
  pluginEpoch=0
  pluginView=0
  constructor(dir,firstProject){
    this.file=path.join(dir,'preferences.json')
    this.loose=firstProject
    this.legacyLoose=path.join(path.dirname(firstProject),'Chats')
    const saved=readPreferences(this.file,true)
    this.fresh=saved===undefined
    this.base=path.join(dir,'chats')
    this.bin=new Recycle(this)
    const pristine=this.fresh&&!['chats','vault.json','usage.json','schedules.json','catalog.json','editor-packs.json','pet.json','web-logins.json'].some(f=>fs.existsSync(path.join(dir,f)))
    fs.mkdirSync(this.base,{recursive:true})
    this.prefs=saved??{
      theme:'light',project:firstProject,projects:[firstProject],chat:null,...(pristine?{freshAccess:'auto',access:'auto'}:{access:'ask'}),
      provider:'local',models:Object.fromEntries(Object.entries(providers).map(([k,v])=>[k,v.models[0]])),mode:'review'
    }
    this.prefs={parallel:50,effort:{},autoModels:true,extraRoots:[],projects:[],...this.prefs}
    this.unavailable=new Set()
    this.uncommitted=new Map()
    this.noteRecords=new NoteRecords(dir,put)
    this.noteRecords.restore(this.prefs,this.unavailable)
    if(this.fresh)this.prefs.seenHighlights=highlightsVersion
    if(this.prefs.wallpaper&&migratedWall(this.prefs.wallpaper)!==this.prefs.wallpaper)
      this.change({wallpaper:migratedWall(this.prefs.wallpaper)})
    for(const [id,p] of Object.entries(providers))this.prefs.models[id]??=p.models[0]||''
    if(!Number.isInteger(this.prefs.agentLimit)||this.prefs.agentLimit<1||this.prefs.agentLimit>10){
      const previous=this.prefs.teams?.[modelKey(this.prefs)]?.limit
      this.change({agentLimit:Number.isInteger(previous)&&previous>=1&&previous<=10?previous:10})
    }
    if(!this.prefs.parallelCustom)this.prefs.parallel=50
    this.notes=new Map();this.history=new Map();this.skillUses=new Map()
    for(const f of fs.readdirSync(this.base,{withFileTypes:true})){
      if(!f.isDirectory()||!uuid.test(f.name))continue
      let c
      try{c=this.get(f.name)}catch{
        // Never recover a misplaced transcript into a different directory.
        // Keep the original bytes untouched and load independent threads.
        this.unavailable.add(f.name)
        continue
      }
      if(!c)continue
      // Isolate a failed recovery write just like a malformed transcript.
      // A full disk must not prevent other readable threads from opening.
      try{
        if(['running','queued'].includes(c.turns.at(-1)?.status)){
          interruptChat(c,Date.now())
          this.save(c)
        }
        if(c.pinned&&!c.standalone){
          if(!Object.hasOwn(this.prefs.pins||{},c.project))this.change({pins:{...this.prefs.pins,[c.project]:true}})
          c.pinned=false;this.save(c)
        }
        this.index(c)
        expirePluginTickets(this,c)
      }catch{
        this.unavailable.add(f.name)
        this.history.delete(f.name)
        this.notes.delete(f.name)
        this.skillUses.delete(f.name)
      }
    }
    if(this.prefs.chat&&(!this.history.has(this.prefs.chat)||this.history.get(this.prefs.chat).archived))this.prefs.chat=null
  }
  dir(id){
    if(!uuid.test(id))throw Error('对话编号无效。')
    return inside(this.base,id,true)
  }
  get(id,depth=0,skipDecisions=false){
    if(!id)return null
    if(this.unavailable.has(id))throw Error('这份对话暂时不可用，请先检查本地记录。')
    const file=path.join(this.dir(id),'chat.json')
    const c=read(file,undefined)
    if(c===undefined)return null
    if(!c||c.id!==id||typeof c.project!=='string'||!Array.isArray(c.turns)||
      !c.turns.every(t=>t&&typeof t==='object'&&(!t.items||Array.isArray(t.items))&&
        (!t.workers||Array.isArray(t.workers))&&(!t.extensions||Array.isArray(t.extensions))&&
        (!t.usedSkills||Array.isArray(t.usedSkills))))throw Error('对话结构或目录不匹配，已保留原始记录。')
    resolveFork(this,c,depth)
    const pending=this.uncommitted.get(id)
    if(pending&&pending.turn===c.turns.at(-1)?.id&&['running','queued'].includes(c.turns.at(-1).status)){
      interruptChat(c,pending.end)
      markStorageFailure(c)
    }
    // Older opt-out requests may predate the flag. Don't reuse their snapshots.
    if(c.turns.some(t=>!t.omitMemory&&omitNotes(t))){
      delete c.workers
      c.notes=availableNotes(c)
      c.compression=null
      for(const t of c.turns)if(omitNotes(t))t.omitMemory=true
      if(c.turns[0]?.omitMemory&&c.titleSource!=='manual')c.title='不计入记忆'
    }
    applyNoteBlocks(c,this.prefs)
    if(c.decisions?.length&&!skipDecisions)c.citations=readDecisions(this,c)
    return c
  }
  index(c){
    applyNoteBlocks(c,this.prefs)
    this.notes.set(c.id,indexNotes(c))
    const tail=presentedTurn(c.turns.at(-1))
    if(tail?.status!=='running'||!this.skillUses.has(c.id))this.skillUses.set(c.id,c.turns.filter(t=>!omitNotes(t)).flatMap(t=>[...t.extensions||[],...t.usedSkills||[]].filter(s=>s.personal).map(s=>[s.name,t.id,!!t.accepted])))
    const {id,title,provider,project,pinned,updated,standalone,archived,unread}=c
    const row={id,title,provider,project,pinned,updated,standalone,archived,unread,
      parent:c.fork?.schema===1?c.fork.chat:null,phoneHome:c.phoneHome,lastPrompt:tail?.borrowed?undefined:tail?.prompt?.slice(0,200),lastState:tail?.status,lastModel:tail?.model,lastEffort:tail?.effort,lastChatOnly:!!tail?.chatOnly,
      goalState:tail?.goal?.state,accepted:!!tail?.accepted}
    indexScope(this.history.get(id),row,c)
    this.history.set(id,row)
    indexWork(row,tail)
  }
  isLoose(root){
    const parent=path.dirname(root).toLowerCase(),name=path.basename(root)
    return parent===this.loose.toLowerCase()&&/^\d{8}-chat-[0-9a-f]{8}$/.test(name)||
      parent===this.legacyLoose.toLowerCase()&&uuid.test(name)
  }
  workspace(){
    const dir=this.loose
    if(!fs.existsSync(dir))fs.mkdirSync(dir)
    const day=new Date().toLocaleDateString('sv-SE').replaceAll('-','')
    const root=inside(dir,day+'-chat-'+randomUUID().slice(0,8),true)
    return this.bin.create(root)
  }
  newChat(){
    const p=this.prefs
    const reuse=path.dirname(p.project)===this.loose&&path.basename(p.project).startsWith(new Date().toLocaleDateString('sv-SE').replaceAll('-','')+'-chat-')&&!p.chat&&p.standalone&&fs.existsSync(p.project)&&!fs.readdirSync(inside(p.project,'.')).length&&![...this.history.values()].some(c=>c.project===p.project)
    this.change({chat:null,project:reuse?p.project:this.workspace(),standalone:true,access:initialAccess(p),mode:'review'})
  }
  rememberOptions(c=this.get(this.prefs.chat)){
    if(c&&c.id===this.prefs.chat){c.options=choices(this.prefs);this.save(c)}
  }
  save(c){
    if(this.unavailable.has(c.id))throw Error('这份对话暂时不可用，请先检查本地记录。')
    applyNoteBlocks(c,this.prefs)
    const before=this.history.get(c.id)
    if(before&&(before.project!==c.project||!!before.standalone!==!!c.standalone||!!before.archived!==!!c.archived))this.lookupEpoch++
    if(before&&(before.project!==c.project||!!before.standalone!==!!c.standalone||c.archived&&!before.archived))
      invalidateForks(this,c.id)
    const {citations,...record}=storeFork(c)
    put(path.join(this.dir(c.id),'chat.json'),record);this.index(record)
    this.uncommitted.delete(c.id)
    // Journal failures must never make a committed file operation look retryable.
    try{this.ledger?.record(record)}catch{this.ledgerFailed=true}
    if(this.prefs.forkKeys?.[c.id])this.onSourceChange?.(c.id)
  }
  change(data){
    if(['project','chat','mode','access','provider','models','relay','localService'].some(name=>Object.hasOwn(data,name)&&
      JSON.stringify(data[name])!==JSON.stringify(this.prefs[name])))this.pluginView++
    if(['extTrust','extraRoots','autoExtReview'].some(name=>Object.hasOwn(data,name)&&
      JSON.stringify(data[name])!==JSON.stringify(this.prefs[name])))this.pluginEpoch++
    if(['project','chat','standalone','folders','projects','autoNotes','memories','noteBlocks'].some(
      name=>Object.hasOwn(data,name)&&data[name]!==this.prefs[name]
    ))this.lookupEpoch++
    const prefs={...this.prefs,...data}
    if(data.projects&&prefs.replyStyles){
      prefs.replyStyles=Object.fromEntries(Object.entries(prefs.replyStyles).filter(([root])=>data.projects.includes(root)))
    }
    if(prefs.sourceIds&&(data.projects||data.folders)){
      prefs.sourceIds=Object.fromEntries(Object.entries(prefs.sourceIds).filter(([root])=>prefs.projects.includes(root))
        .map(([root,record])=>[root,JSON.stringify(prefs.folders?.[root]||[])===JSON.stringify(this.prefs.folders?.[root]||[])
          ?record:{...record,roots:{},epoch:randomUUID()}]))
    }
    if(prefs.access!=='full')delete prefs.fullGrant
    if(data.autoNotes===false){
      this.noteRecords.setPaused(true)
      this.prefs.autoNotes=false
    }
    if(data.noteBlocks){
      // Record each decision before mirroring it. Even on partial disk
      // failure, already committed decisions also apply in this process.
      const blocks=prefs.noteBlocks={...this.prefs.noteBlocks}
      try{
        for(const [id,row] of Object.entries(data.noteBlocks)){
          if(this.unavailable.has(id))continue
          if(blocks[id]===row)continue
          blocks[id]=this.noteRecords.save(id,row,blocks[id])
          if(this.notes.has(id))this.notes.set(id,applyNoteBlocks({id,turns:[],notes:this.notes.get(id)},prefs).notes)
        }
      }finally{
        this.prefs.noteBlocks=blocks
        this.onSourceChange?.()
      }
    }
    put(this.file,prefs)
    if(data.autoNotes===true)this.noteRecords.setPaused(false)
    this.prefs=prefs
    if(data.forkKeys)this.onSourceChange?.()
  }
  newInWorkspace(root){
    if(root!==this.prefs.project)throw Error('项目已改变，请重新打开。')
    safeProject(root)
    inside(root,'.')
    this.change({chat:null,access:this.prefs.policies?.[root]?'ask':initialAccess(this.prefs)})
  }
  project(root,keepCurrent=false){
    root=fs.realpathSync.native(root)
    safeProject(root)
    if(keepCurrent&&root===this.prefs.project)return
    if(!path.isAbsolute(root)||root===path.parse(root).root||root.startsWith('\\\\')||!fs.statSync(root).isDirectory())throw Error('请选择本机磁盘上的项目文件夹。')
    const projects=[root,...this.prefs.projects.filter(p=>p!==root)]
    if(this.isLoose(root))throw Error('此目录属于独立对话，请从对话菜单选择加入项目。')
    this.change({project:root,projects,chat:null,standalone:false,access:this.prefs.policies?.[root]||!this.prefs.freshAccess?'default':initialAccess(this.prefs)})
  }
  select(id,model,service=this.prefs.localService){
    validateModel(id,model)
    const profile=id==='local'?savedLocalProfile(service,model,this.prefs.localContexts):null
    const local=profile?{localService:profile,localContexts:{...this.prefs.localContexts,[localContextKey(service,model)]:profile.context}}:{}
    const change=id!==this.prefs.provider||id==='local'&&endpointKey(service)!==endpointKey(this.prefs.localService)
    if(change){
      if(this.prefs.chat&&this.prefs.standalone)this.newChat()
      else this.change({access:'default'})
    }
    this.change({...local,...(model!==this.prefs.models[id]&&this.prefs.access==='full'?{access:'ask'}:{}),provider:id,models:{...this.prefs.models,[id]:model},chat:change?null:this.prefs.chat})
  }
  // Create a continuation chat on another provider. Recent visible turns, the
  // chat's own memory and role-named sub-agents travel with the user; the old
  // chat stays intact. Permission is deliberately reset to asking.
  prepareHandoff(id,model,service=this.prefs.localService){
    validateModel(id,model)
    const c=this.get(this.prefs.chat)
    if(!c||c.archived||c.project!==this.prefs.project||!c.turns?.length)throw Error('当前没有可交接的对话。')
    if(c.turns.at(-1).status==='running'||c.turns.at(-1).status==='queued')throw Error('请先结束或停止当前任务。')
    const local=id==='local'?{localService:savedLocalProfile(service,model,this.prefs.localContexts)}:{}
    const plan=transferPlan(c,[id,model,local,id==='relay'?this.prefs.relay:null])
    return {...plan,c,local}
  }
  handoff(id,model,service=this.prefs.localService,stamp){
    const {card,data,c,local}=this.prepareHandoff(id,model,service)
    if(stamp!==undefined&&stamp!==card.stamp)throw Error('对话或设置已更改，请核对后重试。')
    if(!card.count)throw Error('没有可交接的记录，本轮不计入记忆。')
    const nextId=randomUUID()
    const mode=c.options?.mode==='read'?'read':'review'
    const next={id:nextId,title:continuationTitle(c,data.turns)+' · '+providers[id].title,updated:Date.now(),
      provider:id,project:c.project,standalone:c.standalone,...materialize(data),titleSource:'handoff',
      handoff:{from:c.provider,model:c.turns.at(-1)?.model,at:Date.now()},
      options:{model,...local,...(id==='relay'?{relay:this.prefs.relay}:{}),mode,access:'ask',
        effort:this.prefs.effort?.[modelKey({...this.prefs,...local,models:{...this.prefs.models,[id]:model}},id,model)],lead:this.prefs.lead}}
    this.save(next)
    this.change({...local,provider:id,models:{...this.prefs.models,[id]:model},chat:nextId,
      project:c.project,projects:c.standalone||this.prefs.projects.includes(c.project)?this.prefs.projects:[c.project,...this.prefs.projects],
      standalone:c.standalone,mode,access:'ask',fullGrant:null})
    return next
  }
  open(id,workspace){
    const chat=this.get(id)
    if(!chat)throw Error('无法读取此对话。')
    if(workspace!==undefined&&(workspace!==this.prefs.project||workspace!==chat.project))
      throw Error('项目已改变，请重新打开。')
    if(chat.archived)throw Error('请先恢复已归档的对话。')
    if(chat.unread){chat.unread=false;this.save(chat)}
    const saved=chat.options||chat.phoneHome&&homeProfile(chat)||chat.turns.findLast(t=>!t.timer)||chat.turns.at(-1)
    const {provider,project,standalone=false}=chat,{model}=saved
    const local=provider==='local'?{localService:localProfile(chatLocal(chat),model)}:{}
    if(provider==='relay')local.relay=relayURL(saved.relay)
    const k=modelKey(local,provider,model)
    safeProject(project)
    const projects=standalone||this.prefs.projects.includes(project)?this.prefs.projects:[project,...this.prefs.projects]
    this.change({...local,chat:id,provider,project,projects,standalone,mode:saved.mobileWorkMode||saved.mode,access:chat.options?.access||'default',fullGrant:chat.options?.fullGrant||null,
      lead:saved.lead,effort:{...this.prefs.effort,[k]:saved.effort},teams:{...this.prefs.teams,[k]:saved.team},models:{...this.prefs.models,[provider]:model}})
  }
  mediaFile(id,m,create=false){
    if(!/^[a-f0-9-]{36}$/.test(m?.id))throw Error(invalid)
    if(!create&&m.forkTurn)return borrowedFile(this,id,m)
    const folder=this.dir(id)
    if(create)fs.mkdirSync(folder,{recursive:true})
    const file=inside(folder,m.id+(m.kind==='image'?'.jpeg':m.kind==='binary'?'.bin':'.txt'),create)
    if(!create&&fs.statSync(file).size>(m.kind==='binary'&&clipName.test(m.name)?clipBytes:8*1024*1024))throw Error(invalid)
    return file
  }
  mediaPreview(id,turn,item){
    const m=this.get(id)?.turns.find(t=>t.id===turn)?.media?.find(v=>v.id===item)
    if(!m)throw Error(invalid)
    const file=this.mediaFile(id,m)
    if(m.kind==='binary'){
      const bytes=fs.readFileSync(file)
      if(bytes.length!==m.size||createHash('sha256').update(bytes).digest('hex')!==m.sha256)throw Error(invalid)
      return checkMedia([{name:m.name,raw:bytes.toString('base64')}])[0]
    }
    if(m.kind==='image')return checkMedia([{name:m.name,image:fs.readFileSync(file,'base64')}])[0]
    const text=fs.readFileSync(file,'utf8')
    if(m.pdfScope&&m.previewHash!==createHash('sha256').update(JSON.stringify([m.name,m.pdfHash,m.pdfScope,text])).digest('hex'))
      throw Error('PDF 预览已改变，请重新添加原件并选择页码。')
    return checkMedia([{name:m.name,text,pdfHash:m.pdfHash,pdfScope:m.pdfScope}])[0]
  }
  exportBinary(id,turn,item,project){
    const chat=this.get(id)
    if(!chat||chat.project!==project)throw Error(invalid)
    safeProject(project)
    const {raw}=this.mediaPreview(id,turn,item)
    if(typeof raw!=='string')throw Error(invalid)
    const relative=path.join('attachments',item+'.bin')
    const bytes=Buffer.from(raw,'base64')
    fs.mkdirSync(inside(project,'attachments',true),{recursive:true})
    const full=inside(project,relative,true)
    try{fs.writeFileSync(full,bytes,{mode:0o600,flag:'wx'})}
    catch(e){
      if(e.code!=='EEXIST'||fs.statSync(full).size!==bytes.length||!fs.readFileSync(full).equals(bytes))throw e
    }
    return relative
  }
  branch(id,turn){
    const prior=this.get(id),index=prior?.turns.findIndex(t=>t.id===turn)
    if(!prior||index<0||!completedRun(prior.turns[index]))throw Error('请从已完成的回复创建分支。')
    const c={id:randomUUID(),title:'对话分支 · '+turn.slice(0,6),titleSource:'manual',updated:Date.now(),
      provider:prior.provider,project:prior.project,standalone:prior.standalone,...cut(this,prior,index)}
    const {model,localService,relay,mode,lead,effort,team}=prior.turns[index]
    c.options={model,localService,relay,mode,lead,effort,team,access:'ask'}
    c.fork.targetEpoch=epoch(this,c.id)
    this.save(c);this.open(c.id)
  }
  failedTurn(chat,id){
    const turn=chat?.turns.find(t=>t.id===id)
    if(!turn||turn.transferred||!['error','stopped'].includes(turn.status))throw Error('这条消息的状态已改变，请刷新后重试。')
    if(turn.originProject&&turn.originProject!==chat.project)throw Error('项目位置已改变，请核对附件后重新发送。')
    if(hasPluginReceipt(turn))throw Error('插件结果已核对。请发新消息继续，避免重复调用。')
    if(turn.runNeedsReview)throw Error('操作结果待核对。请先检查文件或目标应用，再决定是否重试。')
    return turn
  }
  retryInput(chat,id,prompt){
    const turn=this.failedTurn(this.get(chat),id)
    return {prompt:prompt===undefined?turn.prompt:prompt,files:turn.files||[],editor:turn.editor,...(turn.localArtwork?{localArtwork:true}:{}),...(turn.studioLocal?{studioLocal:true}:{}),
      extensions:(turn.extensions||[]).map(x=>x.id),media:(turn.media||[]).map(m=>this.mediaPreview(chat,id,m.id))}
  }
  begin(prompt,files,extras={},background=null,retryId){
    const {project,chat,provider,mode,models}=background||this.prefs
    const model=validateModel(provider,models[provider])
    safeProject(project)
    inside(project,'.')
    if(typeof prompt!=='string'||!prompt.trim()||prompt.length>64000)throw Error('请填写任务描述，最多 64,000 字符。')
    if(hasSecret(prompt))throw Error('消息中可能含有 API 密钥，未发送。请在「模型连接」中单独填写。')
    if(!Array.isArray(files)||files.length>16)throw Error('每次最多引用 16 个文件。')
    for(const f of files)if(!fs.statSync(inside(project,f)).isFile())throw Error('引用的文件已不可用。')
    const c=this.get(chat)||{id:randomUUID(),titleSource:extras.timer?'schedule':this.prefs.autoTitles===false||extras.studioLocal||extras.localControl?'original':'pending',title:prompt.trim().split('\n')[0].slice(0,64),project,provider,turns:[]}
    if(!chat&&background?.transfer&&extras.companion){
      const {turns,from,title}=background.transfer
      c.turns=turns
      if(background.transfer.pdfExclusions?.length)c.pdfExclusions=background.transfer.pdfExclusions
      c.title=String(title||'交接对话').slice(0,70)+' · '+providers[provider].title
      c.titleSource='handoff'
      c.handoff={from,at:Date.now(),textOnly:true}
    }
    if(!chat&&extras.companion&&background?.phoneHome){
      c.title='手机端'
      c.titleSource='manual'
      c.phoneHome=Date.now()
    }
    if(c.archived)throw Error('请先恢复已归档的对话。')
    const phoneRoute=!!(background&&c.phoneHome&&
      (extras.companion&&extras.phoneRoute===1&&extras.phoneAuto===1&&extras.sourceProvider===provider||
       extras.timer&&(extras.phonePlan||extras.phoneOrigin)&&extras.provider===provider&&extras.chat===c.id&&destinationMatches(c,extras)))
    if(phoneRoute)extras={...extras,phoneRoute:1,sourceProvider:provider}
    if(provider!==c.provider&&!phoneRoute||project!==c.project)throw Error('请新建对话，项目和服务商之间不会自动共享历史。')
    if(presentedTurn(c.turns.at(-1))?.runNeedsReview&&!extras.goal?.verifyOnly&&
       /^(?:请)?(?:继续|接着|接上次|恢复|重试|再试一次|resume|continue|retry)(?:上次|任务|执行|上一轮)?[。.!！\s]*$/iu.test(prompt.trim()))
      throw Error('操作结果待核对。请先检查文件或目标应用，再决定是否重试。')
    const previousProfile=c.phoneHome?homeProfile(c,provider):null
    if(provider==='relay'){
      const relay=relayURL(background?extras.relay:this.prefs.relay)
      if(chat&&(c.phoneHome?previousProfile&&previousProfile.relay!==relay:(c.turns.at(-1)?.transferred?c.options?.relay:c.turns.at(-1)?.relay)!==relay))throw Error('接口已更改，请新建对话。')
      extras={...extras,relay}
    }
    if(provider==='local'){
      const localService=localProfile(background?extras.localService:this.prefs.localService,model)
      if(chat&&(!c.phoneHome||previousProfile)&&endpointKey(localService)!==endpointKey(previousProfile?.localService||chatLocal(c)))throw Error('本机服务已更改，请新建对话。')
      extras={...extras,localService}
    }
    if(!background)c.unread=false
    const queued=background?.consume?c.followups?.[0]:null
    if(background?.consume){
      if(background.resumeQueue){
        const head=c.followups?.[0]
        if(!extras.companion||head?.id!==background.resumeQueue||head.device!==extras.companion||head.text!==prompt)
          throw Error('队列已变化，请刷新后重试。')
        c.paused=false
      }
      c.followups.shift()
    }
    else if(c.followups?.length)c.paused=true
    if(!chat)c.standalone=background?background.standalone===true||this.isLoose(project):!!this.prefs.standalone
    if(!background)c.options=choices(this.prefs)
    c.forceCompact=false
    c.updated=Date.now()
    const plan=/^\/(?:plan|规划)(?:\s|$)/i.test(prompt.trim())
    const prior=retryId?this.failedTurn(c,retryId):null
    const replace=prior&&prior===c.turns.at(-1)
    const {mediaInput=[],...options}=extras,created=[]
    try{
      const media=replace?(prior.media||[]):scopePdfs(checkMedia(mediaInput,files.length)).map(({name,image,text,raw,pdfHash,pdfScope})=>{
        const bytes=raw!=null?Buffer.from(raw,'base64'):null
        const m={id:randomUUID(),name,...(pdfHash?{pdfHash}:{}),kind:image?'image':raw!=null?'binary':'text',...(raw!=null?{size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}:{})}
        if(bytes&&clipName.test(name))m.clipThread=c.id
        const file=this.mediaFile(c.id,m,true)
        if(pdfScope){
          m.pdfScope=pdfScope
          m.previewHash=createHash('sha256').update(JSON.stringify([name,pdfHash,pdfScope,text])).digest('hex')
        }
        fs.writeFileSync(file,bytes??(image?Buffer.from(image,'base64'):text),{mode:0o600,flag:'wx'})
        created.push(file)
        return m
      })
      const next={...options,media,prompt,files,model,mode:plan?'read':mode,plan,id:randomUUID(),at:c.updated,status:'queued',items:[]}
      // Each queue row carries its own original decision. A desktop edit
      // strips the route. Inserts, retries and other devices do not inherit it.
      if(queued&&next.companion&&queued.device===next.companion&&queued.route?.kind==='chat'&&
          queued.route.lookup==='auto'&&queued.text===prompt&&next.chatOnly)next.lookup='auto'
      if(queued&&next.phoneAuto&&queued.device===next.companion&&queued.text===prompt){
        delete next.lookup
        if(queued.route?.kind==='auto')next.disableLookup=queued.route.publicLookup!==true
        const priorTurn=c.turns.at(-1)
        Object.assign(next,automaticPhoneTurn(prompt,priorTurn?.companion===next.companion?priorTurn:undefined,
          next.phoneAccess,{lookup:!next.disableLookup}))
        if(next.plan||next.mobileWorkMode!=='review')next.mode='read'
      }
      if(!prior&&next.lookup==='auto')Object.assign(next,chatLookup(next,queued?null:c.turns.at(-1)))
      if(omitNotes(next)||omitNotes(prior)||queued?.omitMemory===true||requestsPrivacy(queued?.text)||inheritedPrivacy(c,next.goal)){
        next.omitMemory=true
        if(!c.turns.length&&!c.phoneHome&&c.titleSource!=='manual'){
          c.title='不计入记忆';c.titleSource='private'
        }
      }
      if(prior){
        next.retryOf=prior.id
        // A worker can write successfully but fail while reporting. A retry
        // should be allowed to reconcile that artifact before delegating again.
        const workerWrote=(prior.items||[]).some(i=>i.kind==='tool'&&i.worker&&i.done&&!i.failed&&!i.denied&&
          ['Write','Edit'].includes(i.tool)&&typeof i.patch?.after==='string')
        next.hasDelegated=prior.hasDelegated||prior.workers?.some(w=>w.status==='done')||workerWrote
        const notes=[
          prior.retryNotes||'',
          ...(prior.inserts||[]).map(i=>'上次补充指令：'+i.text),
          ...(prior.items||[]).filter(i=>i.kind==='tool').map(i=>
            [i.tool,i.summary,i.denied?'已拒绝':i.failed?'失败：'+String(i.text||'').slice(0,240):i.done?'已完成':'结果未知'].join(' · ')),
          ...(prior.workers||[]).filter(w=>w.result).map(w=>'子任务 '+w.name+' · '+w.status+'\n'+w.result)
        ]
        // Retrying replaces the previous turn in model history. Keep a bounded
        // excerpt as evidence, never as a new user instruction or a tool receipt.
        const noteCap=24000, excerptCap=640
        let visible=''
        for(let i=(prior.items||[]).length-1;i>=0&&visible.length<excerptCap;i--){
          const item=prior.items[i]
          if(item.kind!=='text'||item.worker||typeof item.content!=='string'||!item.content.trim())continue
          visible=(item.content.slice(-excerptCap)+(visible?'\n'+visible:'')).slice(-excerptCap)
        }
        const hint=visible.trim()?'上次显示的部分回复（可能不完整，仅供续做核对）：\n'+visible+'\n':''
        next.retryNotes=hint+notes.filter(Boolean).join('\n').slice(-(noteCap-hint.length))
        if(replace){
          const {attempts=[],...previous}=prior
          next.attempts=[...attempts,previous]
          if(prior.goal?.state==='paused'){
            const {reason,...progress}=prior.goal
            next.goal={...progress,checkpoint:reason,previous:progress.id,id:randomUUID(),root:progress.root||progress.id,
              text:next.prompt,mode:'bounded',allowance:0,limit:progress.used,state:'active'}
          }
          c.turns.pop()
          if(c.compression?.count>c.turns.length)c.compression=null
        }
      }
      if(next.goal){
        bindGoal(c.project,next.goal)
        if(next.goal.verifyOnly){next.mode='read';next.plan=true}
      }
      createRun(next)
      c.turns.push(next)
      this.save(c)
    }catch(e){for(const file of created)fs.unlinkSync(file);throw e}
    if(!background)this.change({chat:c.id})
    return c
  }
}
