import {lstatSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {inside} from './paths.mjs'
import {put,read} from './store.mjs'
import {libraryUrl,libraryTitle} from './web-login-policy.mjs'

const MAX=500
const recent=e=>Date.now()-e.time<90*86400000
const issue='无法加密读写浏览记录。本次仅保存在内存中。'
const clearFailed='无法清空已保存的浏览历史。请重试。'
const purpose='TechCode-browser-library-v1'
const error=()=>{throw Error(issue)}
function verify(list,personalOnly=false){
  if(!Array.isArray(list)||list.length>MAX)error()
  const ids=new Set()
  return list.map(({id,personal,url,title,time})=>{
    if(!/^[a-f0-9-]{36}$/.test(id)||ids.has(id)||typeof personal!=='boolean'||personalOnly&&!personal||
      !Number.isSafeInteger(time)||time<=0||typeof title!=='string'||title!==libraryTitle(title,url)||
      !url||url!==libraryUrl(url))error()
    ids.add(id)
    return {id,personal,url,title,time}
  })
}

// Only main-window IPC has access to this library. Temporary visits are held
// in a separate array, which never enters a disk payload, even when starred.
export class BrowserLibrary{
  constructor(dir,protect,notify=()=>{}){
    Object.assign(this,{dir,protect,notify,history:[],temporary:[],bookmarks:[],revision:0,paused:false,volatile:false})
  }
  get file(){
    const file=inside(this.dir,'web-library.json',true),s=lstatSync(file,{throwIfNoEntry:false})
    if(s&&(!s.isFile()||s.size>12000000))error()
    return file
  }
  async secure(){
    const os=this.protect
    if(!await os.isAsyncEncryptionAvailable()||
      process.platform==='linux'&&!/^(gnome_libsecret|kwallet[56]?|gnome_keyring)$/.test(os.getSelectedStorageBackend?.()||''))error()
  }
  async restore(){
    try{
      const packet=read(this.file,null)
      if(packet===null)return
      if(typeof packet.cipher!=='string'||!/^[a-zA-Z0-9+/]+=*$/.test(packet.cipher))error()
      await this.secure()
      const {result}=await this.protect.decryptStringAsync(Buffer.from(packet.cipher,'base64'))
      const data=JSON.parse(result)
      if(data.purpose!==purpose)error()
      const history=verify(data.history,true).filter(recent),bookmarks=verify(data.bookmarks)
      this.hasDurableHistory=data.history.length>0
      Object.assign(this,{history,bookmarks,paused:data.paused===true})
      if(history.length!==data.history.length)await this.store()
    }catch{this.volatile=true;this.unreadable=true}
    finally{this.notify()}
  }
  async persist(history){
    await this.secure()
    const data={purpose,history,bookmarks:this.bookmarks,paused:this.paused}
    const bytes=await this.protect.encryptStringAsync(JSON.stringify(data))
    put(this.file,{cipher:bytes.toString('base64')})
    this.hasDurableHistory=history.length>0
    this.volatile=false
  }
  async store(){
    if(this.volatile)return
    try{
      this.history=this.history.filter(recent)
      await this.persist(this.history)
    }catch{this.volatile=true}
  }
  serial(fn){
    this.tail??=this.restore()
    const job=this.tail.then(fn)
    this.tail=job.catch(()=>{})
    return job
  }
  async changed(persistent){
    if(persistent)await this.store()
    this.revision++
    this.notify()
  }
  state(url,personal){
    const key=libraryUrl(url)
    return {revision:this.revision,paused:this.paused,notice:this.volatile?issue:'',
      eligible:!!key,starred:!!key&&this.bookmarks.some(e=>e.url===key&&e.personal===personal)}
  }
  entries(kind){
    if(kind==='bookmarks')return this.bookmarks
    if(kind==='history')return [...this.history.filter(recent),...this.temporary].sort((a,b)=>b.time-a.time)
    throw Error('无效的列表。')
  }
  list(kind){return this.serial(()=>this.entries(kind))}
  pause(value){return this.serial(()=>{this.paused=value===true;return this.changed(true)})}
  record({url:raw,title,personal}){
    const url=libraryUrl(raw)
    if(!url)return Promise.resolve()
    return this.serial(()=>{
      if(this.paused)return
      const kind=personal?'history':'temporary',rows=this[kind],next=libraryTitle(title,url)
      const match=rows.find(r=>r.url===url)
      if(match===rows[0]&&match?.title===next&&Date.now()-match.time<60000)return
      this[kind]=[{id:match?.id||randomUUID(),url,personal,title:next,time:Date.now()},
        ...rows.filter(r=>r.url!==url)].slice(0,MAX)
      return this.changed(personal)
    })
  }
  star({url:raw,title,personal}){
    const url=libraryUrl(raw)
    return this.serial(()=>{
      if(!url)throw Error('此页可能包含登录信息，无法收藏。')
      const old=this.bookmarks.find(e=>e.url===url&&e.personal===personal)
      if(old)this.bookmarks=this.bookmarks.filter(e=>e!==old)
      else{
        if(this.bookmarks.length>=MAX)throw Error('收藏已满，请先移除部分网页。')
        this.bookmarks.unshift({url,title:libraryTitle(title,url),id:randomUUID(),time:Date.now(),personal})
      }
      return this.changed(true)
    })
  }
  remove(kind,id){
    return this.serial(()=>{
      const entry=this.entries(kind).find(e=>e.id===id)
      if(!entry)return
      const k=kind==='history'&&!entry.personal?'temporary':kind
      this[k]=this[k].filter(e=>e.id!==id)
      return this.changed(k!=='temporary')
    })
  }
  clear(mode){
    return this.serial(async()=>{
      if(mode!=='temporary'){
        if(this.unreadable)throw Error(clearFailed)
        if(this.hasDurableHistory){
          try{await this.persist([])}catch{throw Error(clearFailed)}
        }
        this.history=[]
      }
      if(mode!=='personal')this.temporary=[]
      return this.changed(false)
    })
  }
}
