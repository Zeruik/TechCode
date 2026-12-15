import {invalidateForks} from './fork-lineage.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID,randomBytes,createHmac,createHash} from 'node:crypto'
import {inside,safeProject} from './paths.mjs'
import {clipName,clipBytes} from './attachments.mjs'

const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const changed='记录或目录已变化，请重新核对。'
const stat=p=>fs.lstatSync(p,{bigint:true,throwIfNoEntry:false})
function directory(parent,name){
  const dir=inside(parent,name,true)
  if(!stat(dir))fs.mkdirSync(dir,{mode:0o700})
  return inside(dir,'.')
}
const stamp=s=>[s.dev,s.ino,s.birthtimeNs,s.mtimeNs,s.ctimeNs].join('/')
const hash=text=>createHash('sha256').update(text).digest('hex')
function overlaps(root,p){
  if(!p||!path.isAbsolute(p))throw Error(changed)
  const contains=(a,b)=>b===a||b.startsWith(a.endsWith(path.sep)?a:a+path.sep)
  const a=root.toLowerCase(),touch=b=>contains(a,b.toLowerCase())||contains(b.toLowerCase(),a)
  if(touch(path.resolve(p)))return true
  try{return touch(fs.realpathSync.native(p))}
  catch(e){if(e.code==='ENOENT')return false;throw e}
}
// Only regular TechCode records move. Never recurse through a project or a link.
function records(dir){
  const file=inside(dir,'chat.json'),raw=fs.readFileSync(file,'utf8'),chat=JSON.parse(raw)
  const names=new Map([['chat.json',null],['review-lock.json',null],['review-lock-cells.json',null]])
  for(const turn of chat.turns)for(const m of turn.media||[])
    names.set(m.id+(m.kind==='image'?'.jpeg':m.kind==='binary'?'.bin':'.txt'),m)
  const parts=fs.readdirSync(dir).sort().map(name=>{
    const s=stat(inside(dir,name))
    if(!s?.isFile()||!names.has(name))throw Error(changed)
    if(name==='chat.json')return [name,hash(raw)]
    if((name==='review-lock.json'||name==='review-lock-cells.json')&&s.size>163840n)throw Error(changed)
    if(s.size>8388608n){
      const item=names.get(name)
      if(item?.kind!=='binary'||!clipName.test(item.name)||item.size!==Number(s.size)||item.size>clipBytes)throw Error(changed)
      const fd=fs.openSync(inside(dir,name),'r')
      try{
        const sha=createHash('sha256'),block=Buffer.allocUnsafe(128*1024)
        for(let at=0;at<item.size;){
          const n=fs.readSync(fd,block,0,Math.min(item.size-at,block.length),at)
          if(!n)throw Error(changed)
          sha.update(block.subarray(0,n))
          at+=n
        }
        if(sha.digest('hex')!==item.sha256||stamp(stat(inside(dir,name)))!==stamp(s))throw Error(changed)
        return [name,item.sha256]
      }finally{fs.closeSync(fd)}
    }
    return [name,hash(fs.readFileSync(inside(dir,name)))]
  })
  return {chat,digest:hash(JSON.stringify(parts))}
}
export class Recycle{
  constructor(store){this.store=store}
  get home(){return directory(this.store.base,'.recycle')}
  sign(text,create=false){
    const file=inside(this.home,'auth',true)
    if(create&&!stat(file))fs.writeFileSync(file,randomBytes(32),{flag:'wx',mode:0o600})
    if(stat(file)?.size!==32n)throw Error(changed)
    return createHmac('sha256',fs.readFileSync(file)).update(text).digest('hex')
  }
  write(file,row){
    const payload=JSON.stringify(row)
    fs.writeFileSync(file,JSON.stringify({payload,mac:this.sign(payload,true)}),{flag:'wx',mode:0o600})
  }
  read(file){
    if(!stat(file)?.isFile()||stat(file).size>65536n)throw Error(changed)
    const {payload,mac}=JSON.parse(fs.readFileSync(file,'utf8'))
    if(mac!==this.sign(payload))throw Error(changed)
    return JSON.parse(payload)
  }
  proof(root){
    if(path.dirname(root)!==this.store.loose||!this.store.isLoose(root))throw Error(changed)
    safeProject(root)
    if(inside(this.store.loose,path.basename(root),true)!==root)throw Error(changed)
    return inside(this.home,hash(root)+'.proof',true)
  }
  create(root,id=randomUUID()){
    const proof=this.proof(root)
    fs.mkdirSync(root,{mode:0o700}) // Exclusive. No API to enroll an existing folder.
    const s=stat(root)
    if(s?.isDirectory()&&s.ino>0n&&s.birthtimeNs>0n&&!stat(proof))
      this.write(proof,{root,id,stamp:stamp(s)})
    return root
  }
  location(ticket){
    if(!idPattern.test(ticket))throw Error(changed)
    return inside(this.home,ticket)
  }
  row(ticket){
    const dir=this.location(ticket)
    const r=this.read(inside(dir,'entry.json'))
    if(r.ticket!==ticket||!idPattern.test(r.id))throw Error(changed)
    return r
  }
  rows(){
    return fs.readdirSync(this.home).filter(x=>idPattern.test(x)).map(ticket=>{
      try{return this.row(ticket)}catch{return {ticket,broken:true,at:0}}
    }).sort((a,b)=>b.at-a.at)
  }
  // A private signed ownership marker, outside the editable workspace, binds
  // the original disk identity AND modification timestamps. Unknown means keep.
  eligible(chat,refs=[],ticket){
    try{
      const {project:root,id}=chat,s=this.store,p=s.prefs
      if(!chat.standalone||!refs||this.phone?.keep(root))return
      const proof=this.read(this.proof(root))
      if(proof.root!==root||!proof.id)return
      const other=[...s.history.values()].filter(c=>c.id!==id)
      if(fs.readdirSync(s.base).some(n=>idPattern.test(n)&&!s.history.has(n)))return
      other.push(...this.rows().filter(c=>c.ticket!==ticket))
      // Project itself is registered as the default container on first run.
      const paths=[...refs,...p.projects.filter(x=>x!==s.loose),...other.map(c=>c.project),
        ...Object.keys(p.memories||{}).filter(k=>p.memories[k]),...Object.keys(p.folders||{}),
        ...Object.values(p.folders||{}).flat(),...p.extraRoots]
      if(p.chat!==id)paths.push(p.project)
      if(paths.some(v=>overlaps(root,v)))return
      const st=stat(root)
      if(!st?.isDirectory()||stamp(st)!==proof.stamp||fs.readdirSync(root).length)return
      return proof.id
    }catch{return}
  }
  cleanup(chat,refs,ticket,expected){
    if(!expected||this.eligible(chat,refs,ticket)!==expected)return
    try{
      const proof=this.proof(chat.project)
      // rmdir fails atomically if even one file appeared since the last check.
      fs.rmdirSync(chat.project)
      fs.unlinkSync(proof)
    }catch{/* A changed or busy workspace remains untouched. */}
  }
  move(id,refs,expected,batch=false){
    const s=this.store,src=s.dir(id),{chat,digest}=records(src)
    if(chat.id!==id||chat.followups?.length||['running','queued'].includes(chat.turns.at(-1)?.status))throw Error(changed)
    if(!batch&&s.prefs.chat===id)s.newChat()
    const ticket=randomUUID(),dst=inside(this.home,ticket,true)
    const {project,standalone,title}=chat,owned=standalone&&this.eligible(chat,refs)
    fs.mkdirSync(dst,{mode:0o700})
    const receipt=inside(dst,'entry.json',true)
    try{
      this.write(receipt,{id,ticket,project,standalone,title,digest,at:Date.now(),claim:owned===expected?owned:null})
      invalidateForks(s,id)
      fs.renameSync(src,inside(dst,'records',true))
    }catch(e){
      try{if(stat(receipt))fs.unlinkSync(receipt);fs.rmdirSync(dst)}catch{}
      throw e
    }
    try{s.ledger?.remove.run(id)}catch{s.ledgerFailed=true}
    s.notes?.delete(id);s.history.delete(id);s.skillUses.delete(id)
    if(Number.isSafeInteger(s.lookupEpoch))s.lookupEpoch++
    if(owned===expected)this.cleanup(chat,refs,ticket,expected)
    return ticket
  }
  checked(ticket){
    const dir=this.location(ticket),r=this.row(ticket)
    const contents=inside(dir,'records')
    const {chat,digest}=records(contents)
    if(chat.id!==r.id||digest!==r.digest)throw Error(changed)
    if(fs.readdirSync(dir).length!==2){
      this.phone?.recover(chat,dir)
      if(fs.readdirSync(dir).length!==2)throw Error(changed)
    }
    return {r,contents,dir,chat}
  }
  restore(ticket){
    const {r,dir,contents,chat}=this.checked(ticket),s=this.store,dst=s.dir(chat.id)
    if(stat(dst)||s.history.has(chat.id))throw Error(changed)
    if(r.claim){
      const proof=this.proof(r.project)
      if(!stat(r.project)){
        if(stat(proof)){
          if(this.read(proof).id!==r.claim)throw Error(changed)
          fs.unlinkSync(proof)
        }
        this.create(r.project,r.claim)
      }else if(!stat(proof)||this.read(proof).id!==r.claim||this.read(proof).stamp!==stamp(stat(r.project)))throw Error(changed)
    }
    fs.renameSync(contents,dst)
    s.index(chat)
    fs.unlinkSync(inside(dir,'entry.json'))
    fs.rmdirSync(dir)
    return chat
  }
  batch(refs){
    const all=this.rows(),entries=[]
    for(const row of all){
      if(row.broken)continue
      const {ticket,digest}=row
      entries.push({ticket,digest,claim:this.eligible(row,refs,ticket)})
    }
    return {entries,skipped:all.length-entries.length}
  }
  async empty(snapshot,trash,refs){
    let moved=0,cleaned=0,kept=0
    for(const {ticket,digest,claim} of snapshot.entries){
      try{
        const row=this.row(ticket)
        if(row.digest!==digest)continue
        const present=row.standalone&&!!stat(row.project)
        await this.discard(ticket,trash,refs,claim)
        moved++
        if(present){if(stat(row.project))kept++;else cleaned++}
      }catch{/* Leave changed or locked entries available for individual review. */}
    }
    return {moved,cleaned,kept,skipped:snapshot.skipped+snapshot.entries.length-moved}
  }
  projectSnapshot(root,busy){
    const s=this.store,p=s.prefs
    if(!p.projects.includes(root))throw Error('项目已变更。')
    const rows=[...s.history.values()].filter(c=>!c.standalone&&c.project===root)
    const ids=rows.map(c=>c.id).sort()
    if(busy(ids))throw Error('请先停止项目任务、暂停关联定时任务并保存编辑中的文件。')
    const recordsById=ids.map(id=>{
      const {chat,digest}=records(s.dir(id))
      if(chat.id!==id||chat.standalone||chat.project!==root||chat.followups?.length||['running','queued'].includes(chat.turns.at(-1)?.status))
        throw Error('请先处理项目里的运行或排队消息。')
      return [id,digest]
    })
    return {root,ids,archived:rows.filter(c=>c.archived).length,hasMemory:!!p.memories?.[root],
      revision:hash(JSON.stringify([recordsById,p.memories?.[root],p.projectTitles?.[root]]))}
  }
  removeProject(snapshot,busy,clearMemory){
    const {root,ids,revision}=this.projectSnapshot(snapshot.root,busy)
    if(revision!==snapshot.revision)throw Error(changed)
    const s=this.store,p=s.prefs,tickets=[]
    const next={projects:p.projects.filter(d=>d!==root)}
    if(p.sideOrder){
      next.sideOrder={...p.sideOrder}
      delete next.sideOrder['chat:'+root]
      for(const group of ['projects','pinnedProjects'])if(next.sideOrder[group])
        next.sideOrder[group]=next.sideOrder[group].filter(id=>id!==root)
    }
    for(const key of ['pins','projectTitles','folders','policies',...(clearMemory?['memories']:[])]){
      next[key]={...p[key]};delete next[key][root]
    }
    if(p.project===root)Object.assign(next,{standalone:true,chat:null,access:'ask',mode:'review'})
    try{
      for(const id of ids)tickets.push(this.move(id,null,undefined,true))
      if(p.project===root)next.project=s.workspace()
      s.change(next)
    }catch(error){
      let partial=false
      for(const ticket of tickets.reverse())try{this.restore(ticket)}catch{partial=true}
      if(partial)throw Error('项目未删除。部分对话请从 TechCode 回收站恢复。')
      throw error
    }
  }
  async discard(ticket,trash,refs,expected){
    const {dir,chat}=this.checked(ticket)
    const claim=this.eligible(chat,refs(),ticket)
    if(this.phone)await this.phone.transfer(chat,dir,trash)
    else await trash(dir)
    if(claim===expected)this.cleanup(chat,refs(),ticket,claim)
  }
}
