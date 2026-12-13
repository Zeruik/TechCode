import {hostIdentity} from './companion-identity.mjs'
import WebSocket from 'ws'
import QRCode from 'qrcode'
import {endpoint,hex,random} from '../companion/channel.mjs'
import {TaskPort} from './task-port.mjs'
import {digest,TaskLedger} from './task-ledger.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {inside} from './paths.mjs'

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
    if(!s||this.session!==s||s.end<=Date.now()||this.store.ledgerFailed||
       !this.store.prefs.projects.includes(s.root))return false
    try{
      const d=fs.statSync(inside(s.root,'.'),{bigint:true})
      return d.dev===s.dev&&d.ino===s.ino
    }catch{return false}
  }
  status(){
    const s=this.session
    if(!this.active(s)){this.stop();return {state:'off',blocked:this.blocked,connections:this.models.connections()}}
    return {state:s.state,origin:s.origin,root:s.root,code:s.confirmed?null:s.channel?.code,
      qr:s.channel?null:s.qr,expires:s.end,control:s.control,allowed:s.grants.map(g=>g.name),connected:s.socket?.readyState===1}
  }
  stop(){
    const s=this.session
    if(!s)return
    this.session=null
    s.localProbe?.abort()
    clearTimeout(s.expiry);clearTimeout(s.retry);clearInterval(s.pulse)
    s.socket?.terminate()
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
  async pair({origin,project,control,cloud}){
    const grants=this.models.authorize(control,cloud)
    const p=this.store.prefs
    if(!p.projects.includes(project)||p.standalone||p.project!==project)throw Error('请先打开要授权的项目。')
    const root=inside(project,'.')
    if(root!==project||root===this.store.loose)throw Error('请使用单独的项目文件夹，不能共享独立对话的存放目录。')
    const {dev,ino}=fs.statSync(root,{bigint:true})
    if(!ino)throw Error('无法确认项目目录。')
    relayOrigin(origin,this.testing)
    this.stop()
    this.blocked=false
    if(this.store.ledgerFailed)throw Error('任务索引不可用，请检查磁盘并重启。')
    this.store.ledger??=new TaskLedger(path.join(this.data,'task-index.sqlite'))
    const key=endpoint(),room=random()
    const signer=this.identity(),end=Date.now()+482*60000
    const host=signer.ticket(origin,room,'host',end)
    const phone=signer.ticket(origin,room,'phone',end)
    const qr=await QRCode.toString(origin+'/#'+phone+'.'+key.pub,{type:'svg',margin:2,errorCorrectionLevel:'M'})
    const s=this.session={origin,root,dev,ino,key,room,host,grants,control:grants.length>0,qr,state:'connecting',end:Date.now()+120000}
    const prepare=()=>{
      if(s.localProbe)this.models.prepareLocal(s.grants,s.localProbe.signal).catch(()=>{})
    }
    if(grants.some(g=>g.id==='local')){
      s.localProbe=new AbortController()
      prepare()
    }
    s.expiry=setTimeout(()=>this.stop(),120000)
    this.connect(s)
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
    s.end=Date.now()+8*3600000
    s.expiry=setTimeout(()=>this.stop(),8*3600000)
    s.confirmed=true;s.state='online'
    s.port=new TaskPort({store:this.store,jobs:this.jobs,ledger:this.store.ledger,root:s.root,
      control:s.control,device:s.device,
      menu:(chat,active)=>this.models.menu(s.grants,chat,active,s.device),
      unlock:id=>this.models.unlock(s.grants,id),
      start:(...args)=>this.start(s.grants,...args),valid:()=>this.active(s)&&s.confirmed})
    this.send(s,{paired:true})
    return this.status()
  }
  send(s,obj){
    if(this.active(s)&&s.socket?.readyState===1&&s.socket.bufferedAmount<512000){
      const packet=s.channel.seal(obj)
      if(packet.length<=262144)s.socket.send(packet)
    }
  }
  connect(s){
    if(!this.active(s))return
    const ws=s.socket=new WebSocket(s.origin.replace(/^http/,'ws')+'/link',s.host,
      {maxPayload:262144,handshakeTimeout:7000,perMessageDeflate:false})
    ws.on('open',()=>{s.pong=Date.now();s.state=s.confirmed?'offline':s.channel?'pending':'scan'})
    ws.on('pong',()=>{s.pong=Date.now()})
    ws.on('unexpected-response',(_,res)=>{
      res.resume()
      if([400,401,403,404].includes(res.statusCode))s.blocked=true
      ws.terminate()
    })
    ws.on('error',()=>{})
    ws.on('close',()=>{
      if(!this.active(s))return
      if(s.blocked){this.stop();this.blocked=true;return}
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
          this.send(s,{paired:!!s.confirmed});return
        }
        if(!s.confirmed||typeof a.request!=='string')return
        s.state='online'
        const {request,...args}=a
        const dispatch=()=>s.port.handle({...args,device:s.device})
        try{
          const data=/^(thread\.|events\.|project\.|device\.|artifact\.)/.test(a.op)?dispatch():await this.guard(()=>s.port.submit({...args,device:s.device}))
          this.send(s,{request,data})
        }catch{this.send(s,{request,error:'操作已失效或超出授权，请刷新核对。'})}
      }catch{/* Reject malformed, duplicate and unauthenticated packets. */}
    })
  }
}
