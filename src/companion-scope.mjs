import {replaceFile} from './replace-file.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {inside} from './paths.mjs'
import {TaskPort} from './task-port.mjs'
import {WorkLease} from './work-lease.mjs'
import {digest} from './task-ledger.mjs'
import {hasSecret,redact} from './providers.mjs'
import {random} from '../companion/channel.mjs'

const requireValid=v=>{if(!v)throw Error('请核对电脑上的项目和授权。')}
export function scopeEntry(store,root,standalone=false){
  requireValid(typeof root==='string'&&root!==path.parse(root).root&&!root.startsWith('\\\\')&&root!==store.loose&&
    (standalone?store.isLoose?.(root):store.prefs.projects.includes(root)&&!store.isLoose?.(root)))
  requireValid(inside(root,'.')===root)
  const stat=fs.statSync(root,{bigint:true})
  requireValid(stat.ino&&stat.isDirectory())
  return {root,standalone,dev:String(stat.dev),ino:String(stat.ino)}
}
export function snapshot(store){
  const entries=new Map()
  const add=(root,loose=false)=>{
    if(!entries.has(root))try{entries.set(root,scopeEntry(store,root,loose))}catch{/* Missing or redirected folders stay private. */}
  }
  for(const root of store.prefs.projects)add(root)
  for(const chat of store.history.values())if(chat.standalone)add(chat.project,true)
  if(store.prefs.standalone)add(store.prefs.project,true)
  return [...entries.values()]
}
export function sameFolder(store,entry){
  try{
    const {dev,ino}=scopeEntry(store,entry.root,entry.standalone)
    return entry.dev===dev&&entry.ino===ino
  }catch{return false}
}
export function addPort(host,s,entry){
  const {store,jobs}=host
  const port=new TaskPort({store,jobs,ledger:store.ledger,root:entry.root,allowStandalone:entry.standalone,
    control:s.control,device:s.device,mode:s.mode,trustedPhone:s.trustedPhone===true,
    menu:(chat,active)=>host.models.menu(s.grants,chat,active,s.device),
    unlock:id=>host.models.unlock(s.grants,id),
    start:(...args)=>host.start(s.grants,...args),
    recall:(chat,row,revision)=>recallDraft(host,port,chat,row,revision),
    valid:()=>host.active(s)&&s.confirmed&&sameFolder(store,entry)})
  // One in-memory attachment per connection, even for many shared roots.
  // Its key also binds to the original project, thread, turn and revision.
  s.uploads??=port.uploads
  port.uploads=s.uploads
  Object.defineProperty(port,'timers',{get:()=>host.timers})
  port.scheduleAllowed=(cfg,chat)=>host.permitsSchedule(cfg,chat)
  port.folder=entry
  port.all=s.all===true
  if(s.key?.pub)port.hostCode=s.key.pub.slice(-8)
  port.lease=s.work
  port.reviews=host.reviews
  port.computer=host.computer
  port.windowPeer=()=>host.windowPeer?.(s)
  port.homeAllowed=c=>{
    const p=s.ports.get(digest([store.ledger.id,c.project,'standalone']))
    return !!p?.standalone&&p.allowed(c.id)&&p.valid()
  }
  s.ports.set(port.project,port)
  return port
}
export function bindPorts(host,s){
  for(const port of s.ports?.values()||[])host.reviews?.stopPort(port)
  s.work?.end()
  s.work=new WorkLease({until:s.leaseUntil,notify:attention=>{
    if(attention)host.notify?.()
    host.draftsChanged?.()
  },stop:(id,permit)=>{
    const row=host.jobs.get(id)
    if(row?.chat.turns.at(-1)?.workPermit?.id===permit)host.jobs.stop(id)
  }})
  s.ports=new Map()
  for(const entry of s.entries)addPort(host,s,entry)
  s.port=s.ports.values().next().value
}
const base=()=>({all:0,active:0,waiting:0,archive:0})
export function listScopes(s,a){
  const scopeId=a.scopeId??'all'
  const page=Number.isSafeInteger(a.page)&&a.page>0?a.page:0
  let phoneHome=s.control&&['all','standalone'].includes(scopeId)?{id:'draft',fresh:true,title:'手机端',phoneHome:true}:null
  let resumeRow
  const counts=base(),rows=[],projects=[{id:'all',name:'全部对话',count:0},{id:'standalone',name:'独立对话',count:0}]
  for(const port of s.ports.values()){
    if(!port.valid())continue
    const req={...a,op:'thread.list',device:s.device,page:0}
    const first=port.handle(req)
    if(first.phoneHome&&(phoneHome&&port.standalone&&!first.phoneHome.fresh||scopeId===port.project))phoneHome=first.phoneHome
    const count=first.counts.all
    projects[0].count+=count
    if(port.standalone)projects[1].count+=count
    else projects.push({...first.project,count})
    if(scopeId!=='all'&&scopeId!==(port.standalone?'standalone':port.project))continue
    if(!page&&s.control&&first.resumeRow)resumeRow=first.resumeRow
    for(const k of Object.keys(counts))counts[k]+=first.counts[k]
    for(let i=0;i<=page&&i*30<first.total;i++){
      const batch=i?port.handle({...req,page:i}):first
      for(const row of batch.rows)rows.push({...row,project:port.project,projectName:batch.project.name})
    }
  }
  const project=projects.find(p=>p.id===scopeId)
  requireValid(project)
  if(a.op==='project.list')return projects
  rows.sort((a,b)=>(b.updated||0)-(a.updated||0)||a.id.localeCompare(b.id))
  return {project,phoneHome,...(resumeRow?{resumeRow}:{}),projects,scopeId,counts,control:s.control,canCreate:s.control,automatic:1,
    total:counts[a.filter||'all']||0,rows:rows.slice(page*30,page*30+30)}
}
export function newDraft(host,s,a){
  requireValid(s.control&&s.all&&host.active(s)&&s.confirmed&&['all','standalone'].includes(a.scopeId))
  if(a.phoneHome===true){
    const shared=host.inboxWorkspace?.(s)
    const first=[...s.ports.values()].find(p=>p.standalone&&p.valid())
    const home=first?.home()
    const owner=home&&[...s.ports.values()].find(p=>p.allowed(home.id)&&p.valid())
    if(owner)return {project:owner.project,thread:{id:home.id,title:'手机端',phoneHome:true,project:owner.project,provider:home.provider}}
    const empty=shared&&[...s.ports.values()].find(p=>p.root===shared.root&&p.valid()&&
      ![...host.store.history.values()].some(c=>c.project===p.root))
    if(empty)return {project:empty.project}
  }
  // Reuse unused workspaces only. Never navigate the desktop behind its user's back.
  const {store}=host
  const occupied=new Set([...store.history.values()].map(c=>c.project))
  let port=!(a.phoneHome&&host.inboxWorkspace)&&[...s.ports.values()].find(p=>p.standalone&&!occupied.has(p.root)&&p.valid()&&
    (p.root===s.fresh||p.root===store.prefs.project&&!store.prefs.chat)&&!fs.readdirSync(p.root).length)
  if(!port){
    const entry=scopeEntry(store,store.workspace(),true)
    s.entries.push(entry)
    port=addPort(host,s,entry)
    if(a.phoneHome)host.inboxWorkspace?.(s,entry)
  }
  s.fresh=port.root
  return {project:port.project}
}
export function secure(storage){
  return !!storage?.isEncryptionAvailable()&&storage.getSelectedStorageBackend?.()!=='basic_text'
}
// A send can overtake the acknowledgement for one in-flight save. Never
// infer authorship from a common prefix. The write ID stays in memory only.
const writers=new WeakMap()
// Synchronous compare-and-swap under the host's mutation guard. Persist
// the draft before detaching the row. A failed save must keep the queue.
function recallDraft(host,port,chat,row,revision){
  const thread=chat.id,index=chat.followups?.indexOf(row)
  requireValid(index>=0&&row.device===port.device&&chat.project===port.root)
  const before=syncDraft(host,port,{op:'draft.get',thread})
  requireValid(before.revision===revision)
  const text=before.text?before.text+'\n'+row.text:row.text
  const after=syncDraft(host,port,{op:'draft.put',thread,revision,text,omitMemory:!!(before.omitMemory||row.omitMemory)},port.device)
  requireValid(!after.conflict&&after.text===text)
  const previous=chat.followups
  chat.followups=previous.filter(item=>item!==row)
  try{host.store.save(chat)}
  catch(error){
    chat.followups=previous
    syncDraft(host,port,{op:'draft.put',thread,revision:after.revision,text:before.text,omitMemory:!!before.omitMemory},port.device)
    throw error
  }
  host.jobs.announce()
  host.draftsChanged?.()
}

// Keep existing slots (including v2) readable without migrating any files.
// A new folder can reuse a path while both old and new drafts still exist.
const sameOwner=(a,b)=>a&&b&&a.root===b.root&&a.dev===b.dev&&a.ino===b.ino&&!!a.standalone===!!b.standalone
const physicalSlot=(project,thread,f)=>digest([project,thread,f.dev,f.ino,!!f.standalone])

// Draft privacy is part of the same CAS as text. Never sync grants or tools.
export function syncDraft(host,port,a,device){
  requireValid(port.control&&port.valid()&&(a.thread==null||port.allowed(a.thread)))
  const thread=a.thread??null
  const folder=port.folder
  const primary=digest([port.project,thread])
  const scoped=physicalSlot(port.project,thread,folder)
  const prior=host.drafts?.get(primary)
  const id=(prior&&!sameOwner(prior.folder,folder))||host.drafts?.has(scoped)||host.texts?.has(scoped)?scoped:primary
  const dir=path.join(host.data,'mobile-drafts')
  const file=path.join(dir,id+'.dat')
  host.texts??=new Map()
  let value=host.texts.get(id)
  if(value?.text)requireValid(sameOwner(host.drafts?.get(id)?.folder,folder))
  const disk=secure(host.storage)
  if(!value){
    value={text:'',revision:'empty'}
    if(disk&&fs.existsSync(file)){
      const stat=fs.lstatSync(file)
      requireValid(stat.isFile()&&stat.size<131072&&stat.nlink===1&&!fs.lstatSync(dir).isSymbolicLink())
      const saved=JSON.parse(host.storage.decryptString(fs.readFileSync(file)))
      requireValid(saved.id===id&&saved.project===port.project&&saved.thread===thread&&sameOwner(saved.folder,folder)&&
        typeof saved.text==='string'&&saved.text.length<=4000)
      // A new desktop process may have indexed the directory just before an upgrade handoff saved this file.
      host.drafts??=new Map()
      if(saved.text)host.drafts.set(id,{id,folder,thread,project:port.project})
      host.unindexedDrafts?.delete(id)
      value={text:saved.text,...(saved.omitMemory===true?{omitMemory:true}:{}),revision:saved.revision}
    }
    host.texts.set(id,value)
  }
  const consume=a.op==='draft.consume'
  if(consume){
    const pending=writers.get(value)
    const matches=a.revision===value.revision||
      (pending&&pending.device===device&&pending.base===a.revision&&pending.id===a.draftWrite)
    if(!matches||a.text!=='')return
  }
  if(a.op==='draft.put'||consume){
    requireValid(typeof a.text==='string'&&a.text.length<=4000&&!hasSecret(a.text)&&redact(a.text)===a.text&&
      !/(?:password|密码|口令|authorization|api[_ -]?key|secret|密钥|cookie)\s*[:：=]/i.test(a.text))
    // Bump even an empty slot. A delayed first write must not restore a sent message.
    const omitMemory=!!a.text&&(a.omitMemory===true||a.omitMemory===undefined&&value.omitMemory===true)
    if(a.text!==value.text||omitMemory!==!!value.omitMemory||consume){
      if(!consume&&a.revision!==value.revision)return {...value,conflict:true}
      const next={text:a.text,...(omitMemory?{omitMemory}:{}),revision:random()}
      if(disk&&(next.text||value.text)){
        fs.mkdirSync(dir,{recursive:true,mode:0o700})
        requireValid(!fs.lstatSync(dir).isSymbolicLink())
        if(next.text){
          const tmp=file+'.'+next.revision
          fs.writeFileSync(tmp,host.storage.encryptString(JSON.stringify({...next,id,folder,thread,project:port.project})),{flag:'wx',mode:0o600})
          replaceFile(tmp,file)
        }else fs.rmSync(file,{force:true})
      }
      if(!consume&&device&&typeof a.draftWrite==='string'&&/^[a-f0-9-]{36}$/i.test(a.draftWrite))
        writers.set(next,{device,base:a.revision,id:a.draftWrite})
      host.texts.set(id,value=next)
      host.drafts??=new Map()
      const previous=host.drafts.has(id)
      if(next.text)host.drafts.set(id,{id,folder,thread,project:port.project})
      else host.drafts.delete(id)
      if(previous!==!!next.text)host.draftsChanged?.()
    }
  }
  return {...value,persistent:disk}
}

function validDraft(host,r){
  if(!sameFolder(host.store,r.folder))return false
  if(r.thread==null)return true
  const c=host.store.history.get(r.thread)
  return c&&!c.archived&&c.project===r.folder.root&&!!c.standalone===r.folder.standalone
}
export function loadDrafts(host){
  host.drafts=new Map()
  host.unindexedDrafts=new Set()
  if(!host.data)return
  const unlocked=secure(host.storage)
  const dir=path.join(host.data,'mobile-drafts')
  try{
    if(!fs.lstatSync(dir).isDirectory()){host.unindexedDrafts.add('directory');return}
    for(const name of fs.readdirSync(dir)){
      if(!/^[a-f0-9]{64}\.dat$/.test(name))continue
      host.unindexedDrafts.add(name.slice(0,-4))
      if(!unlocked)continue
      try{
        const file=path.join(dir,name),st=fs.lstatSync(file)
        if(!st.isFile()||st.nlink!==1||st.size>131072)continue
        const {id,project,folder,thread}=JSON.parse(host.storage.decryptString(fs.readFileSync(file)))
        if(name===id+'.dat'&&folder?.root&&(id===digest([project,thread])||id===physicalSlot(project,thread,folder))){
          host.drafts.set(id,{id,project,folder,thread})
          host.unindexedDrafts.delete(id)
        }
      }catch{}
    }
  }catch(e){if(e.code!=='ENOENT')host.unindexedDrafts.add('directory')}
}
export function draftRows(host){
  return [...host.drafts.values()].filter(r=>validDraft(host,r)).map(({id,folder,thread})=>({
    id,title:thread?host.store.history.get(thread)?.title:folder.standalone?'独立对话':path.basename(folder.root)
  }))
}
export function localSlot(host,root,thread){
  const r=[...host.drafts.values()].find(r=>r.folder.root===root&&r.thread===(thread??null)&&validDraft(host,r))
  if(!r)return
  return {...r,control:true,valid:()=>validDraft(host,r),allowed:id=>id===r.thread}
}

// A 'saved' badge can also mean a volatile mirror. Before a manual upgrade,
// reread only this slot from encrypted storage, without trusting the cache
// or changing the live draft index. A revision alone is not proof of a save.
export function verifiedInstallDraft(host,revision){
  try{
    if(typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)||!secure(host.storage))return false
    const p=host.store.prefs
    const port=localSlot(host,p.project,p.chat)
    if(!port||!!port.folder.standalone!==!!p.standalone||host.unindexedDrafts?.has(port.id))return false
    const cached=host.texts?.get(port.id)
    if(!cached?.text||cached.revision!==revision)return false
    const check={storage:host.storage,data:host.data,texts:new Map(),drafts:new Map(host.drafts)}
    const saved=syncDraft(check,port,{op:'draft.get',thread:port.thread})
    return saved.persistent&&check.texts.has(port.id)&&saved.revision===revision&&
      cached.text===saved.text&&!!cached.omitMemory===!!saved.omitMemory
  }catch{return false}
}

// Deleted conversations remain recoverable until the separately confirmed OS
// transfer. Move ciphertext into that same ticket, never a project or draft body.
// Exclusive links avoid overwriting either side. A crash between link and unlink
// can leave exactly two names for the same file. No other hard links are allowed.
export function recycleDrafts(host){
  const drafts=path.join(host.data,'mobile-drafts')
  const live=id=>path.join(drafts,id+'.dat')
  const stat=file=>fs.lstatSync(file,{bigint:true,throwIfNoEntry:false})
  const belongs=(item,chat)=>item.thread===chat.id&&item.folder.root===chat.project&&!!item.folder.standalone===!!chat.standalone
  const paths=(dir,id)=>[live(id),path.join(dir,'pending-'+id+'.dat')]
  function move(chat,dir,id,recover){
    requireValid(/^[a-f0-9]{64}$/.test(id)&&secure(host.storage)&&stat(drafts)?.isDirectory())
    const [file,staged]=paths(dir,id)
    const [from,to]=recover?[staged,file]:[file,staged]
    const a=stat(from),b=stat(to)
    requireValid(a?.isFile()&&a.ino&&a.size<131072n&&
      (!b?a.nlink===1n:recover&&b.isFile()&&a.nlink===2n&&a.ino===b.ino&&a.dev===b.dev))
    const saved=JSON.parse(host.storage.decryptString(fs.readFileSync(from)))
    const {folder,thread,project}=saved
    requireValid(belongs(saved,chat)&&saved.id===id&&(id===digest([project,thread])||id===physicalSlot(project,thread,folder)))
    const cached=host.texts?.get(id)
    requireValid(!cached||cached.revision===saved.revision)
    if(!b)fs.linkSync(from,to)
    fs.unlinkSync(from)
    if(recover){host.drafts.set(id,{id,folder,thread,project});host.unindexedDrafts?.delete(id)}
  }
  function recover(chat,dir){
    for(const name of fs.readdirSync(dir)){
      const match=/^pending-([a-f0-9]{64})\.dat$/.exec(name)
      if(match)move(chat,dir,match[1],true)
    }
  }
  return {
    // Undecryptable drafts cannot be assigned to a folder safely. Skip optional directory cleanup.
    keep:root=>!!host.unindexedDrafts?.size||[...host.drafts.values()].some(r=>r.folder.root===root),
    recover,
    async transfer(chat,dir,trash){
      const selected=[...host.drafts.values()].filter(r=>belongs(r,chat))
      try{
        for(const {id} of selected){
          const saved=stat(live(id))
          if(saved)move(chat,dir,id,false)
          else requireValid(!secure(host.storage)&&host.texts?.get(id)?.text)
        }
        await trash(dir)
      }catch(error){
        if(stat(dir)?.isDirectory())recover(chat,dir)
        throw error
      }
      for(const {id} of selected){
        host.texts?.delete(id)
        host.drafts.delete(id)
      }
      if(selected.length)host.draftsChanged?.()
    }
  }
}
