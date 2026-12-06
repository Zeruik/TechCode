import fs from 'node:fs'
import path from 'node:path'
import {randomUUID,randomBytes,createHmac,createHash} from 'node:crypto'
import {inside,safeProject} from './paths.mjs'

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
  const names=new Set(['chat.json'])
  for(const turn of chat.turns)for(const m of turn.media||[])
    names.add(m.id+(m.kind==='image'?'.jpeg':'.txt'))
  const parts=fs.readdirSync(dir).sort().map(name=>{
    const s=stat(inside(dir,name))
    if(!s?.isFile()||!names.has(name))throw Error(changed)
    if(name==='chat.json')return [name,hash(raw)]
    if(s.size>8388608n)throw Error(changed)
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
      if(!chat.standalone||!refs)return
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
  move(id,refs,expected){
    const s=this.store,src=s.dir(id),{chat,digest}=records(src)
    if(chat.id!==id||chat.followups?.length||['running','queued'].includes(chat.turns.at(-1)?.status))throw Error(changed)
    if(s.prefs.chat===id)s.newChat()
    const ticket=randomUUID(),dst=inside(this.home,ticket,true)
    const {project,standalone,title}=chat,owned=standalone&&this.eligible(chat,refs)
    fs.mkdirSync(dst,{mode:0o700})
    const receipt=inside(dst,'entry.json',true)
    try{
      this.write(receipt,{id,ticket,project,standalone,title,digest,at:Date.now(),claim:owned===expected?owned:null})
      fs.renameSync(src,inside(dst,'records',true))
    }catch(e){
      try{if(stat(receipt))fs.unlinkSync(receipt);fs.rmdirSync(dst)}catch{}
      throw e
    }
    s.history.delete(id);s.skillUses.delete(id)
    if(owned===expected)this.cleanup(chat,refs,ticket,expected)
    return ticket
  }
  checked(ticket){
    const dir=this.location(ticket),r=this.row(ticket)
    const contents=inside(dir,'records')
    if(fs.readdirSync(dir).length!==2)throw Error(changed)
    const {chat,digest}=records(contents)
    if(chat.id!==r.id||digest!==r.digest)throw Error(changed)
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
  async discard(ticket,trash,refs,expected){
    const {dir,chat}=this.checked(ticket)
    const claim=this.eligible(chat,refs(),ticket)
    await trash(dir)
    if(claim===expected)this.cleanup(chat,refs(),ticket,claim)
  }
}
