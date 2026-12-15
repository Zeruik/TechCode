import {randomUUID} from 'node:crypto'
import path from 'node:path'
import {digest} from './task-ledger.mjs'
import {hasSecret} from './providers.mjs'
import {mobileMode,safe} from './phone-policy.mjs'
import {permitted} from './mobile-models.mjs'

const requireValid=value=>{if(!value)throw Error('本次工作授权已失效，请在原对话重新核对。')}
const taskKey=(port,chat,request)=>digest([port.device,port.project,chat.id,request.turn,request.revision,
  request.selection?.provider,request.selection?.model,request.selection?.effort,request.text?.trim()])
const open=new Set(['requested','approved','running'])

// The desktop owns the sole live permit. No persisted permission is reconstructed
// from a transcript, a prompt, an operation receipt or a reconnect packet.
export class WorkLease {
  constructor({now=Date.now,until,notify,stop}={}){
    this.now=now
    this.until=until
    this.notify=notify
    this.stop=stop
  }
  eligible(port,chat){
    return !!(port?.valid()&&port.trustedPhone&&port.control&&chat?.id&&port.allowed(chat.id)&&
      !chat.archived&&chat.project===port.root&&!!chat.standalone===port.standalone&&mobileMode(chat)==='review')
  }
  expire(){
    const r=this.row
    if(open.has(r?.state)&&(this.now()>=r.expires||!r.port.valid()||!r.port.allowed(r.thread)))this.end('expired')
  }
  schedule(){
    clearTimeout(this.alarm)
    this.alarm=setTimeout(()=>this.expire(),Math.max(1,this.row.expires-this.now()+5))
    this.alarm.unref?.()
  }
  end(state='revoked'){
    const r=this.row
    if(!r||!open.has(r.state))return
    const stop=r.state==='running'&&state!=='finished'
    clearTimeout(this.alarm)
    r.state=state
    delete r.text
    if(stop)this.stop?.(r.thread,r.id)
    this.notify?.()
  }
  request(port,chat,menu,a){
    this.expire()
    const text=a.text
    requireValid(this.eligible(port,chat)&&!open.has(this.row?.state)&&a.thread===chat.id&&
      a.turn===chat.turns.at(-1)?.id&&a.kind==='work'&&!a.upload&&!a.handoff&&!a.resumeQueue&&
      typeof text==='string'&&!!text.trim()&&text.length<=4000&&!hasSecret(text)&&safe(text,4000)===text&&
      menu&&permitted(menu,a.selection)&&a.selection.provider===chat.provider)
    const expires=Math.min(this.now()+120000,this.until||Infinity)
    requireValid(expires>this.now())
    this.row={port,task:taskKey(port,chat,a),thread:chat.id,id:randomUUID(),expires,text,model:a.selection.model,
      provider:chat.provider,title:safe(chat.title,100),state:'requested'}
    this.schedule()
    this.notify?.(true)
  }
  decide(id,allow){
    this.expire()
    const r=this.row
    requireValid(r&&r.id===id&&typeof allow==='boolean'&&r.state==='requested')
    if(!allow)return this.end('denied')
    r.state='approved'
    r.expires=Math.min(this.now()+600000,this.until||Infinity)
    this.schedule()
    this.notify?.()
  }
  claim(port,chat,a){
    this.expire()
    const r=this.row
    requireValid(this.eligible(port,chat)&&r?.state==='approved'&&r.port===port&&r.id===a.permit&&
      taskKey(port,chat,a)===r.task&&a.kind==='work'&&a.op==='turn.start'&&a.permission==='ask'&&
      !a.handoff&&!a.upload&&!a.resumeQueue&&!a.searchConfirmed)
    r.state='running'
    delete r.text
    this.notify?.()
    return {id:r.id,expires:r.expires}
  }
  permits(port,chat){
    const t=chat.turns.at(-1),r=this.row
    return !!(r?.state==='running'&&t?.workPermit?.id===r.id&&r.port===port&&t.companion===port.device&&
      t.model===r.model&&chat.provider===r.provider&&r.thread===chat.id&&this.now()<r.expires&&this.eligible(port,chat))
  }
  revoke(id,port,thread){
    const r=this.row
    requireValid(r&&r.id===id&&(!port||r.port===port&&r.thread===thread))
    this.end()
  }
  describe(port,chat){
    this.expire()
    const r=this.row
    const base={eligible:this.eligible(port,chat),until:this.until||null}
    if(!r||r.port!==port||r.thread!==chat.id)return base
    return {...base,id:r.id,expires:r.expires,state:r.state,model:r.model}
  }
  panel(){
    this.expire()
    const r=this.row
    if(!r||!open.has(r.state))return null
    return {id:r.id,expires:r.expires,state:r.state,title:r.title,text:r.text,model:r.model,provider:r.provider,
      project:r.port.standalone?'独立对话':path.basename(r.port.root),device:digest(r.port.device).slice(0,8)}
  }
}
