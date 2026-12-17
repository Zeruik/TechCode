import fs from 'node:fs'
import {randomUUID,createHash} from 'node:crypto'
import {digest} from './task-ledger.mjs'
import {clipName,clipBytes,clipHeader} from './attachments.mjs'

const chunkBytes=96*1024
// A 96 KiB slice becomes a little over 128 KiB in an encrypted response.
// The shared relay budgets *all* desktop responses together at 12 MiB/min.
// Reserve space for controls and history, including after a mid-clip cancel.
// Each session owns one pacer across its projects. Wait BEFORE opening the
// file so the live capability, file version and socket are checked again.
export function clipPacer({clock=()=>performance.now(),delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
  const burst=22,period=1120
  let next=-Infinity,waiting=false
  return async current=>{
    if(waiting||!current())return false
    const now=clock()
    const ms=next-now
    if(ms>0){
      waiting=true
      try{await delay(Math.ceil(ms))}finally{waiting=false}
      if(!current())return false
    }
    next=Math.max(next,clock()-(burst-1)*period)+period
    return true
  }
}
const valid=m=>m?.kind==='binary'&&clipName.test(m.name)&&Number.isSafeInteger(m.size)&&m.size>=12&&m.size<=clipBytes&&
  /^[a-f0-9]{64}$/.test(m.sha256)&&/^[a-f0-9-]{36}$/.test(m.id)
const requireValid=ok=>{if(!ok)throw Error('这份视频不再可用，请在电脑重新共享。')}

// A phone can fetch the clips it sent. Desktop clips require a separate,
// explicit share on this live device and this exact attachment. No path,
// thumbnail, original bytes or usable grant appears on an unshared turn.
function posterPNG(text){
  if(typeof text!=='string'||text.length>65536||!text.startsWith('iVBORw0KGgo'))return
  const b=Buffer.from(text,'base64')
  if(b.length<57||b.toString('base64')!==text||b.readUInt32BE(8)!==13||b.toString('ascii',12,16)!=='IHDR')return
  if([16,20].every(at=>b.readUInt32BE(at)>0&&b.readUInt32BE(at)<=144))return text
}
export class PhoneClips{
  posters=new Map()
  grants=new Map()
  epochs=new Map()
  version=randomUUID()
  proof=null
  forget(thread,chat){
    // Invalidate old share dialogs, grants and the "sent by me" shortcut.
    // A later share must be made explicitly in this thread on this host.
    const previous=chat?.id===thread?new Set(chat.turns.filter(t=>t.media?.some(valid)).map(t=>t.id)):null
    this.epochs.set(thread,{id:randomUUID(),previous})
    for(const [key,poster] of this.posters)if(poster.thread===thread)this.posters.delete(key)
    this.proof=null
  }
  identity(port,c,t,m){
    return digest([this.version,this.epochs.get(c.id)?.id,port.device,port.project,c.id,t.id,m.id,m.name,m.size,m.sha256])
  }
  describe(port,c,t,m){
    if(c.archived||!valid(m)||t.transferred||t.originProject&&t.originProject!==c.project)return null
    const id=this.identity(port,c,t,m)
    const epoch=this.epochs.get(c.id)
    const own=(!epoch||epoch.previous&&!epoch.previous.has(t.id))&&t.companion===port.device&&m.clipThread===c.id
    const token=this.grants.get(id)?.token??(own?id:null)
    if(!token)return null
    return {id:m.id,bytes:m.size,sha256:m.sha256,token,chunkBytes,...(this.posters.has(id)?{poster:true}:{}),ext:m.name.split('.').pop().toLowerCase()}
  }
  // Called only through the local desktop IPC. A previous button cannot
  // grant another connection, version or renamed item in a replacement chat.
  share(port,a){
    requireValid(port.valid()&&port.allowed(a.chat))
    const c=port.store.get(a.chat)
    const t=c?.turns.find(r=>r.id===a.turn),m=t?.media?.find(r=>r.id===a.id)
    requireValid(c?.project===port.root&&!c.archived&&valid(m)&&!t.transferred&&(!t.originProject||t.originProject===c.project))
    const key=this.identity(port,c,t,m)
    const version=()=>digest([key,port.epoch,this.grants.get(key)?.revision])
    const inspect=()=>({key:version(),allowed:!!this.describe(port,c,t,m),device:digest(port.device).slice(0,8),sha256:m.sha256})
    if(a.allow===undefined)return inspect()
    requireValid(a.key===version()&&typeof a.allow==='boolean')
    this.posters.delete(key)
    const png=a.allow&&posterPNG(a.poster)
    if(png){
      if(this.posters.size>=12)this.posters.delete(this.posters.keys().next().value)
      this.posters.set(key,{thread:c.id,png})
    }
    this.grants.set(key,{token:a.allow?randomUUID():false,revision:randomUUID()})
    this.proof=null
    return inspect()
  }
  verify(fd,m,token,stamp,fresh){
    if(!fresh&&this.proof?.token===token&&this.proof.stamp===stamp)return this.proof.parts
    const full=createHash('sha256'),parts=[]
    const buf=Buffer.allocUnsafe(chunkBytes)
    for(let at=0;at<m.size;at+=chunkBytes){
      const part=buf.subarray(0,Math.min(m.size-at,chunkBytes))
      requireValid(fs.readSync(fd,part,0,part.length,at)===part.length)
      full.update(part)
      parts.push(createHash('sha256').update(part).digest('hex'))
    }
    requireValid(full.digest('hex')===m.sha256)
    this.proof={token,stamp,parts}
    return parts
  }
  read(port,chat,a){
    const t=chat.turns.find(t=>t.id===a.turn)
    const m=t?.media?.find(r=>r.id===a.item)
    const meta=m&&this.describe(port,chat,t,m)
    requireValid(meta&&meta.token===a.token&&meta.sha256===a.sha256)
    const i=a.index
    requireValid(a.checkOnly===undefined||a.checkOnly===true&&i===0)
    requireValid(Number.isSafeInteger(i)&&i>=0&&i<Math.ceil(m.size/chunkBytes))
    requireValid(a.posterOnly===undefined||a.posterOnly===true&&i===0&&!a.checkOnly&&meta.poster)
    const offset=chunkBytes*i
    const data=Buffer.alloc(Math.min(chunkBytes,m.size-offset))
    const fd=fs.openSync(port.store.mediaFile(chat.id,m),fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))
    try{
      const identity=s=>[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join('/')
      const st=fs.fstatSync(fd,{bigint:true}),stamp=identity(st)
      requireValid(st.isFile()&&st.nlink===1n&&st.size===BigInt(m.size)&&fs.readSync(fd,data,0,data.length,offset)===data.length)
      requireValid(createHash('sha256').update(data).digest('hex')===this.verify(fd,m,meta.token,stamp,a.checkOnly||a.posterOnly)[i])
      requireValid(stamp===identity(fs.fstatSync(fd,{bigint:true})))
      requireValid(i!==0||clipHeader(m.name,data))
      if(a.posterOnly)return {id:m.id,token:meta.token,sha256:m.sha256,poster:this.posters.get(this.identity(port,chat,t,m)).png}
      if(a.checkOnly)return {id:m.id,bytes:m.size,verified:true,token:meta.token,sha256:m.sha256}
      return {index:i,chunk:data.toString('base64')}
    }finally{fs.closeSync(fd)}
  }
}
