import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import {CompanionHost} from './companion-host.mjs'
import {sameFolder,addPort} from './companion-scope.mjs'

// Per-phone channels, keys, clocks, grants, approvals and upload buffers.
// Only the desktop ledger and revision-checked drafts are shared. The phone
// selected in Settings receives explicit screen/file offers, never a broadcast.
export class CompanionPool{
  constructor(options){
    this.options=options
    this.master=new CompanionHost(options)
    this.master.texts??=new Map()
    this.drafts=this.master.drafts
    this.reviews=options.reviews
    this.hosts=new Map()
    this.selected=null
  }
  newHost(){
    const key=randomUUID()
    const host=new CompanionHost({...this.options,sharedDrafts:this.master,
      inboxWorkspace:(s,entry)=>this.inboxWorkspace(s,entry)})
    host.timers=this.master.timers
    host.slot=key
    this.hosts.set(key,host)
    return host
  }
  set timers(value){
    this.master.timers=value
    for(const h of this.hosts.values())h.timers=value
  }
  inboxWorkspace(s,entry){
    if(!s.all||!s.confirmed||!s.control||!this.active(s))return
    const owners=[...this.hosts.values()].filter(h=>h.session?.all&&h.session.confirmed&&h.session.control&&h.active(h.session))
    const {store}=this.options
    const known=owners.map(h=>h.session.inboxEntry).find(e=>e&&sameFolder(store,e)&&
      ![...store.history.values()].some(c=>c.project===e.root&&(c.archived||!c.phoneHome)))
    // No existing project can become part of another phone's snapshot. A
    // newly allocated, empty, independent inbox is the only special case.
    const folder=known||entry
    if(!folder?.standalone)return
    for(const h of owners){
      const peer=h.session
      if(!peer.entries.some(e=>e.root===folder.root)){
        peer.entries.push(folder)
        addPort(h,peer,folder)
      }
      peer.inboxEntry=folder
    }
    return folder
  }
  get host(){return this.hosts.get(this.selected)}
  get session(){return this.host?.session}
  get sessions(){return [...this.hosts.values()].map(h=>h.session).filter(Boolean)}
  get pendingWork(){
    return this.sessions.find(s=>s.work?.row?.state==='requested'&&this.active(s))?.work||
      this.sessions.find(s=>s.work?.row&&this.active(s))?.work
  }
  active(s){return !!s&&[...this.hosts.values()].some(h=>h.active(s))}
  identity(){return this.master.identity()}
  draftsList(){return this.master.draftsList()}
  openDraft(id){return this.master.openDraft(id)}
  clearSent(...args){return this.master.clearSent(...args)}
  desktopDraft(a){
    const h=[...this.hosts.values()].find(h=>h.session?.confirmed&&h.session.control&&h.active(h.session)&&h.includes(a.root))
    return (h||this.master).desktopDraft(a)
  }
  includes(root){return [...this.hosts.values()].some(h=>h.includes(root))}
  accepts(chat){return [...this.hosts.values()].some(h=>h.accepts(chat))}
  permitsSchedule(...args){return [...this.hosts.values()].some(h=>h.permitsSchedule(...args))}
  pause(event){for(const h of this.hosts.values())h.pause(event)}
  resume(event){for(const h of this.hosts.values())h.resume(event)}
  stop(){
    for(const h of this.hosts.values())h.stop()
    this.hosts.clear()
    this.selected=null
  }
  close(){this.stop();this.master.close()}
  status(){
    const rows=[]
    let issue,blocked
    for(const [key,h] of this.hosts){
      const status=h.status()
      if(!h.session){
        if(this.selected===key){issue=status.issue;blocked=status.blocked}
        this.hosts.delete(key)
        continue
      }
      rows.push({key,h,status})
    }
    if(!this.host)this.selected=rows[0]?.key||null
    const selected=rows.find(r=>r.key===this.selected)
    if(!selected)return {state:'off',issue,blocked,connections:this.options.models.connections(),phones:[]}
    const pending=rows.some(r=>!r.h.session.confirmed)
    return {...selected.status,key:selected.key,connections:this.options.models.connections(),pending,
      phones:rows.map(({key,h,status})=>({key,code:h.session.key?.pub?.slice(-8),
        state:status.state,selected:key===selected.key,control:status.control,until:status.leaseUntil}))}
  }
  pick(key,revoke=false){
    const host=this.hosts.get(key)
    if(!host?.session)throw Error('请重新核对手机连接。')
    if(revoke){host.stop();return this.status()}
    if(!host.session.confirmed||this.sessions.some(s=>!s.confirmed))throw Error('请先完成配对。')
    if(this.session&&key!==this.selected)this.host.dropWindowPeer(this.session)
    this.selected=key
    return this.status()
  }
  async pair(args){
    const prior=this.status()
    if(prior.pending||this.host&&(!args.add||args.previous!==this.selected))
      throw Error('手机连接已变化，请重新核对。')
    if(this.session)this.host.dropWindowPeer(this.session)
    const h=this.newHost()
    this.selected=h.slot
    try{
      const status=await h.pair(args)
      const result=this.status()
      if(status.state==='off'&&result.state!=='off')throw Error('未能添加手机，原连接仍保留。')
      return result
    }catch(error){
      h.stop()
      this.hosts.delete(h.slot)
      this.status()
      throw error
    }
  }
  nameAction(requestId,allowed){return this.host?.nameAction(requestId,allowed)}
  confirm(code,onConfirmed,key){
    if(!key||key!==this.selected||!this.session)throw Error('请重新核对手机连接。')
    this.host.confirm(code,onConfirmed)
    return this.status()
  }
  prepareUpgrade(version){
    const hosts=[...this.hosts.values()].sort((a,b)=>Number(b.slot===this.selected)-Number(a.slot===this.selected))
    let saved=false
    for(const h of hosts){
      h.resumeId=saved?h.slot:null
      if(h.prepareUpgrade(version))saved=true
    }
    return saved
  }
  restoreUpgrade(version){
    if(this.sessions.length)return false
    const names=[null]
    try{
      for(const file of fs.readdirSync(this.options.data)){
        const id=/^mobile-upgrade-once-([a-f0-9-]{36})\.dat$/.exec(file)?.[1]
        if(id)names.push(id)
      }
    }catch{return false}
    for(const id of names){
      const h=this.newHost()
      h.resumeId=id
      if(!h.restoreUpgrade(version))this.hosts.delete(h.slot)
      else this.selected??=h.slot
    }
    return !!this.session
  }
}
