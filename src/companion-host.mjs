import {hostIdentity,roomIdentity} from './companion-identity.mjs'
import WebSocket from 'ws'
import QRCode from 'qrcode'
import {endpoint,hex,random} from '../companion/channel.mjs'
import {TaskPort} from './task-port.mjs'
import {digest,TaskLedger} from './task-ledger.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {inside} from './paths.mjs'

const reads=new Set(['device.status','project.list','events.subscribe','thread.list','thread.history','thread.draft','artifact.preview','operation.status','turn.answer'])
const pairWindow=120000, ticketLifetime=3600000
export const sharedRelay='https://techcode-connect.baiyuhx04.workers.dev'

export function relayOrigin(value,testing){
  const url=new URL(value)
  if(url.origin!==value||!(/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(value)||
     testing&&/^http:\/\/127\.0\.0\.1:\d+$/.test(value)))throw Error('请输入自己的 Workers HTTPS 地址。')
  return url.origin
}
export class CompanionHost{
  constructor(options){Object.assign(this,options)}
  identity(){return hostIdentity(this.data,this.storage)}
  active(s){
    if(!s||this.session!==s||(!s.confirmed&&s.end<=Date.now())||this.store.ledgerFailed||
       !this.store.prefs.projects.includes(s.root))return false
    try{
      const d=fs.statSync(inside(s.root,'.'),{bigint:true})
      return d.dev===s.dev&&d.ino===s.ino
    }catch{return false}
  }
  status(){
    const s=this.session
    if(!this.active(s)){
      if(s&&!s.confirmed&&s.end<=Date.now())this.issue='expired'
      this.stop()
      return {state:'off',blocked:this.blocked,issue:this.issue,connections:this.models.connections()}
    }
    return {state:s.state,automatic:s.automatic,origin:s.origin,root:s.root,code:s.confirmed?null:s.channel?.code,
      qr:s.channel?null:s.qr,expires:s.end,control:s.control,allowed:s.grants.map(g=>g.name),connected:s.socket?.readyState===1}
  }
  stop(){
    const s=this.session
    if(!s)return
    this.session=null
    s.localProbe?.abort()
    s.signer?.release()
    clearTimeout(s.expiry);clearTimeout(s.retry);clearInterval(s.pulse)
    // Tear down authorization first. Only send a terminal, authenticated
    // status to the old peer. Reconnection must never reopen this session.
    if(s.confirmed&&s.channel&&s.socket?.readyState===1){
      try{s.socket.send(s.channel.seal({revoked:true}));s.socket.close(1000)}
      catch{s.socket.terminate()}
    }else s.socket?.terminate()
    if(!s.confirmed||!s.device)return
    for(const [id,e] of [...this.jobs.entries])if(e.chat.turns.at(-1)?.companion===s.device)this.jobs.stop(id)
  }
  accepts(chat){
    const s=this.session,t=chat.turns.at(-1)
    if(!this.active(s)||!s.confirmed||s.device!==t.companion||chat.project!==s.root)return false
    const choice=this.models.menu(s.grants,chat,true).selection
    return choice?.provider===chat.provider&&choice.model===t.model&&choice.effort===t.effort
  }
  close(){this.stop();this.store.ledger?.close();this.store.ledger=null}
  async pair({origin,project,control,cloud,localToken,automatic=false}){
    const grants=this.models.authorize(control,cloud,localToken)
    if(automatic===true)origin=sharedRelay
    else if(origin===sharedRelay)throw Error('请使用自动连接。')
    const p=this.store.prefs
    if(!p.projects.includes(project)||this.store.isLoose?.(project)||project===path.parse(project).root||project.startsWith('\\\\'))throw Error('请先选择一个独立的项目文件夹。')
    const root=inside(project,'.')
    if(root!==project||root===this.store.loose)throw Error('请使用单独的项目文件夹，不能共享独立对话的存放目录。')
    const {dev,ino}=fs.statSync(root,{bigint:true})
    if(!ino)throw Error('无法确认项目目录。')
    relayOrigin(origin,this.testing)
    this.stop()
    this.blocked=false;this.issue=undefined
    if(this.store.ledgerFailed)throw Error('任务索引不可用，请检查磁盘并重启。')
    this.store.ledger??=new TaskLedger(path.join(this.data,'task-index.sqlite'))
    const key=endpoint(),transient=automatic===true?roomIdentity():null,room=transient?.publicId||random()
    const signer=transient||this.identity(),end=Date.now()+pairWindow
    const phone=signer.ticket(origin,room,'phone',end)
    const s=this.session={origin,root,dev,ino,key,room,signer:transient,automatic:!!transient,grants,mode:p.mode,control:grants.length>0,state:'connecting',end}
    s.expiry=setTimeout(()=>{if(this.session===s&&!s.confirmed){this.issue='expired';this.stop()}},pairWindow)
    // A lock or revocation during QR generation must not resurrect this session.
    const link='techcode://pair/'+new URL(origin).host+'/#'+phone+'.'+key.pub
    try{s.qr=await QRCode.toString(link,{type:'svg',margin:2,errorCorrectionLevel:'M'})}
    catch(e){if(this.session===s)this.stop();throw e}
    if(!this.active(s))return this.status()
    const prepare=()=>{
      if(s.localProbe)this.models.prepareLocal(s.grants,s.localProbe.signal).catch(()=>{})
    }
    if(grants.some(g=>g.id==='local')){
      s.localProbe=new AbortController()
      prepare()
    }
    this.connect(s)
    if(this.session!==s)return this.status()
    s.pulse=setInterval(()=>{
      if(!this.active(s)){if(this.session===s)this.stop();return}
      prepare()
      if(s.confirmed&&Date.now()-s.seen>15000)s.state='offline'
      if(s.socket?.readyState===1){
        if(Date.now()-s.pong>35000)return s.socket.terminate()
        s.socket.ping()
      }
    },10000)
    return this.status()
  }
  confirm(code){
    const s=this.session
    if(!this.active(s)||s.state!=='pending'||!s.channel||s.channel.code!==code)throw Error('配对已过期，请重试。')
    clearTimeout(s.expiry)
    s.end=null
    s.confirmed=true;s.state='online'
    s.port=new TaskPort({store:this.store,jobs:this.jobs,ledger:this.store.ledger,root:s.root,
      control:s.control,device:s.device,mode:s.mode,
      menu:(chat,active)=>this.models.menu(s.grants,chat,active,s.device),
      unlock:id=>this.models.unlock(s.grants,id),
      start:(...args)=>this.start(s.grants,...args),valid:()=>this.active(s)&&s.confirmed})
    this.handshake(s)
    return this.status()
  }
  // Admission tickets are short lived. Only an authenticated, already paired
  // device can obtain its next ticket, inside an encrypted hello response.
  handshake(s,rejoined=false){
    if(!this.active(s))return
    if(!s.confirmed)return this.send(s,{paired:false})
    if(!s.ticket||s.renewAt<=Date.now()||rejoined&&s.lastIssue+1000<=Date.now()){
      const end=Date.now()+ticketLifetime
      try{s.ticket=(s.signer||this.identity()).ticket(s.origin,s.room,'phone',end)}
      catch{this.stop();this.blocked=true;return}
      s.lastIssue=Date.now()
      s.renewAt=end-ticketLifetime/2
    }
    this.send(s,{paired:true,ticket:s.ticket})
  }
  send(s,obj){
    if(this.active(s)&&s.socket?.readyState===1&&s.socket.bufferedAmount<512000){
      const packet=s.channel.seal(obj)
      if(packet.length<=262144)s.socket.send(packet)
    }
  }
  connect(s){
    if(!this.active(s))return
    let ticket
    try{ticket=(s.signer||this.identity()).ticket(s.origin,s.room,'host',Date.now()+ticketLifetime)}
    catch{this.stop();this.blocked=true;return}
    const ws=s.socket=new WebSocket(s.origin.replace(/^http/,'ws')+'/link',ticket,
      {maxPayload:262144,handshakeTimeout:7000,perMessageDeflate:false})
    ws.on('open',()=>{s.pong=Date.now();s.state=s.confirmed?'offline':s.channel?'pending':'scan'})
    ws.on('pong',()=>{s.pong=Date.now()})
    ws.on('unexpected-response',(_,res)=>{
      res.resume()
      if([400,401,403,404,429].includes(res.statusCode)){
        s.blocked=true;s.issue=res.statusCode===429?'busy':'blocked'
      }
      ws.terminate()
    })
    ws.on('error',()=>{})
    ws.on('close',()=>{
      if(!this.active(s))return
      if(s.blocked){this.stop();this.blocked=true;this.issue=s.issue;return}
      s.state='offline'
      s.retry=setTimeout(()=>this.connect(s),2000)
    })
    ws.on('message',async(frame,binary)=>{
      if(!binary||!this.active(s)||s.socket!==ws||frame.length>20000)return
      try{
        const pub=hex(frame.subarray(0,32))
        const channel=s.channel||s.key.connect(pub,s.room,'host')
        const a=channel.open(frame)
        s.seen=Date.now()
        if(a.op==='disconnect'&&s.channel)return this.stop()
        if(a.op==='hello'){
          if(!s.channel){s.channel=channel;s.device=digest(pub);s.qr=null}
          s.state=s.confirmed?'online':'pending'
          this.handshake(s,a.opening===true);return
        }
        if(!s.confirmed||typeof a.request!=='string')return
        s.state='online'
        const {request,...args}=a
        const dispatch=()=>s.port.handle({...args,device:s.device})
        try{
          const data=reads.has(a.op)?dispatch():await this.guard(()=>s.port.submit({...args,device:s.device}))
          this.send(s,{request,data})
        }catch{this.send(s,{request,error:'操作已失效或超出授权，请刷新核对。'})}
      }catch{/* Reject malformed, duplicate and unauthenticated packets. */}
    })
  }
}
