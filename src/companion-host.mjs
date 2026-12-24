import {acceptNotices,startNotices,notices} from './companion-alerts.mjs'
import {routeOf} from './phone-route.mjs'
import {hostIdentity,roomIdentity} from './companion-identity.mjs'
import WebSocket from 'ws'
import QRCode from 'qrcode'
import {endpoint,hex,random} from '../companion/channel.mjs'
import {openName,endName,decideName} from './companion-name.mjs'
import {snapshot,scopeEntry,sameFolder,bindPorts,listScopes,newDraft,syncDraft,loadDrafts,draftRows,localSlot,recycleDrafts} from './companion-scope.mjs'
import {prepareUpgrade,restoreUpgrade} from './companion-resume.mjs'
import {digest,TaskLedger} from './task-ledger.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {randomInt} from 'node:crypto'
import {inside} from './paths.mjs'
import {clipPacer} from './phone-clips.mjs'
import {openHub} from './private-hub.mjs'
import {privateRelay,validRelay,peerInfo,wire} from './link-wire.mjs'

const reads=new Set(['schedule.list','device.status','project.list','events.subscribe','thread.list','thread.history','thread.draft','artifact.preview','video.read','operation.status','turn.answer','draft.get'])
const pairWindow=120000, proofWindow=300000, ticketLifetime=3600000
export const sharedRelay='https://techcode-connect.baiyuhx04.workers.dev'

export function relayOrigin(value,testing){
  if(!validRelay(value)&&!(testing&&/^http:\/\/127\.0\.0\.1:\d+$/.test(value)&&new URL(value).origin===value))
    throw Error('请核对专属中继的 HTTPS 地址。')
  return value
}
// The relay closes the phone leg when the host leaves. During a display
// change, handover or a brief radio gap the phone can miss the final frame.
// After local revocation keep only a bounded delivery window. Re-use the
// same sealed packet, never reopen the room or sign another ticket.
function sendLastNotice(socket,packet,grace){
  socket.send(packet)
  if(!grace)return socket.close(1000)
  // A temporarily stranded phone can be held off by the relay for 16 s.
  // A late hello only gets the original sealed notice. Do not parse the
  // request, access a project or extend this window on further traffic.
  let remaining=4,next=0
  const remind=(_frame,binary)=>{
    const now=Date.now()
    if(!binary||!remaining||socket.readyState!==1||socket.bufferedAmount||now<next)return
    next=now+900
    remaining--
    try{socket.send(packet)}catch{socket.terminate()}
  }
  const finish=setTimeout(()=>{
    socket.off('message',remind)
    if(socket.readyState===1)try{socket.close(1000)}catch{socket.terminate()}
  },grace)
  finish.unref?.()
  socket.on('message',remind)
  socket.once('close',()=>{clearTimeout(finish);socket.off('message',remind)})
}
export class CompanionHost{
  constructor(options){
    Object.assign(this,options)
    if(options.sharedDrafts){
      for(const key of ['drafts','texts','unindexedDrafts'])this[key]=options.sharedDrafts[key]
    }else{
      loadDrafts(this)
      if(this.data&&this.store?.bin)this.store.bin.phone=recycleDrafts(this)
    }
  }
  draftsList(){return draftRows(this)}
  openDraft(id){
    const r=this.drafts.get(id)
    if(!r||!localSlot(this,r.folder.root,r.thread))throw Error('请核对电脑上的项目和授权。')
    if(r.thread)return this.store.open(r.thread)
    if(!r.folder.standalone)return this.store.project(r.folder.root)
    this.store.change({project:r.folder.root,standalone:true,chat:null,mode:'review',access:'ask',fullGrant:null})
  }
  clearSent(root,thread,text){
    try{
      const port=localSlot(this,root,thread)
      if(!port)return
      const value=syncDraft(this,port,{thread})
      if(value.text.trim()===text.trim())syncDraft(this,port,{op:'draft.put',thread,revision:value.revision,text:''})
    }catch{}
  }
  identity(){return hostIdentity(this.data,this.storage)}
  active(s){
    if(!s||this.session!==s||(!s.confirmed&&s.end<=Date.now())||this.store.ledgerFailed||
       s.paused?.size||s.leaseUntil&&s.leaseUntil<=Date.now())return false
    if(s.entries)return s.all||sameFolder(this.store,s.entries[0])
    if(!this.store.prefs.projects.includes(s.root))return false
    try{
      const d=fs.statSync(inside(s.root,'.'),{bigint:true})
      return d.dev===s.dev&&d.ino===s.ino
    }catch{return false}
  }
  includes(root){return this.session?.entries?.some(e=>e.root===root)||this.session?.root===root}
  nameAction(requestId,allowed){return decideName(this,this.session,requestId,allowed)}
  prepareUpgrade(version){return prepareUpgrade(this,version)}
  restoreUpgrade(version){return restoreUpgrade(this,version,sharedRelay)}
  expireWindowPeer(s,now=Date.now()){
    if(!s.windowPeer)return
    // A late packet must not bridge an outage between two heartbeat checks.
    const age=now-s.seen
    if(!Number.isFinite(age)||age<0||age>15000)this.dropWindowPeer(s)
  }
  dropWindowPeer(s){
    // A reconnect is a new opportunity to opt in, never a continuation
    // of control. Clear the picker token even if arm is still pending.
    const peer=s.windowPeer
    if(!peer)return
    delete s.windowPeer
    if(this.computer?.link?.windowPeer===peer)
      this.computer.stop(true,'手机连接中断，已停止本次窗口协作。')
  }
  pause(event){
    const s=this.session
    if(!s?.confirmed||!s.leaseUntil)return this.stop()
    s.paused??=new Set()
    s.paused.add(event)
    this.dropWindowPeer(s)
    s.work?.end()
    this.jobs.clearPhoneGrants?.(s.device)
    clearTimeout(s.retry);clearInterval(s.pulse)
    s.socket?.terminate();s.socket=null
    s.state='offline'
    for(const port of s.ports.values())port.suspend()
    this.stopDeviceJobs(s.device)
  }
  resume(event){
    const s=this.session
    if(!s?.paused?.delete(event==='resume'?'suspend':'lock-screen')||s.paused.size)return
    if(!this.active(s))return this.stop()
    this.watch(s)
  }
  desktopDraft(a){
    const s=this.session,p=this.store.prefs
    if(p.project!==a.root||(p.chat??null)!==(a.thread??null))return null
    const online=this.active(s)&&s.confirmed&&s.control
    const port=(online?[...s.ports.values()].find(port=>port.root===p.project&&port.standalone===!!p.standalone):null)
      ??localSlot(this,p.project,a.thread)
    if(!port?.valid())return null
    return {...syncDraft(this,port,{...a,op:a.text===undefined?'draft.get':'draft.put'}),online:!!online}
  }
  async dispatch(s,a,current=()=>true){
    if(!this.active(s)||!s.confirmed||a.v!==1||!current())throw Error()
    if(s.all){
      if(['thread.list','project.list'].includes(a.op)){
        this.inboxWorkspace?.(s)
        return listScopes(s,a)
      }
      if(a.op==='project.newDraft')return newDraft(this,s,a)
      if(a.op==='device.status')return {id:this.store.ledger.id,control:s.control,all:true}
      if(a.op==='events.subscribe'){
        if(!Number.isSafeInteger(a.cursor)||a.cursor<0)throw Error()
        return this.store.ledger.list(a.cursor,id=>[...s.ports.values()].some(p=>p.allowed(id)&&p.valid()))
      }
    }
    const port=s.all?s.ports.get(a.project):s.port
    if(!port?.valid())throw Error()
    if(a.op==='draft.get'||a.op==='draft.put'){
      if(a.project!==port.project)throw Error()
      if(a.privacyAware!==true&&(a.omitMemory||syncDraft(this,port,{op:'draft.get',thread:a.thread}).omitMemory))
        throw Error('请更新手机端后读取这份草稿。')
      return syncDraft(this,port,a,s.device)
    }
    if(reads.has(a.op)||a.op==='intent.view'){
      const data=port.handle(a)
      if(s.control&&['thread.draft','thread.history'].includes(a.op))data.phone={...data.phone,drafts:true,draftReceipts:true,largeFiles:s.origin===sharedRelay?'fast':true}
      return data
    }
    if(a.text&&!a.omitMemory&&['thread.start','turn.start','turn.steer','turn.queue'].includes(a.op)){
      const draft=syncDraft(this,port,{op:'draft.get',thread:a.thread})
      if(draft.omitMemory&&draft.text.trim()===a.text.trim())throw Error('草稿不计入记忆，请先同步设置。')
    }
    const result=await port.submit(a,current)
    if(result?.accepted&&!result.duplicate&&a.text&&['thread.start','turn.start','turn.steer','turn.queue'].includes(a.op)){
      try{
        const {thread,draftRevision:revision,draftWrite}=a
        if(revision!==undefined){
          syncDraft(this,port,{thread,op:'draft.consume',revision,draftWrite,text:''},s.device)
        }else{
          // Legacy phones do not identify a draft. Preserve their exact-match rule.
          const old=syncDraft(this,port,{thread})
          if(old.text===a.text)syncDraft(this,port,{thread,op:'draft.put',revision:old.revision,text:''})
        }
      }catch{/* A send receipt must survive an unavailable local draft store. */}
    }
    return result
  }
  status(){
    const s=this.session
    if(!this.active(s)&&!(s?.paused?.size&&s.leaseUntil>Date.now())){
      if(s&&(!s.confirmed&&s.end<=Date.now()||s.leaseUntil<=Date.now()))this.issue='expired'
      this.stop(false,s?.leaseUntil<=Date.now()?'leaseExpired':undefined)
      return {state:'off',blocked:this.blocked,issue:this.issue,connections:this.models.connections()}
    }
    return {state:s.state,background:s.confirmed&&s.background===true&&s.socket?.readyState===1,automatic:s.automatic,localHub:s.localHub,origin:s.origin,root:s.root,code:s.confirmed||s.proof?null:s.channel?.code,
      ...(s.confirmed?{peerInfo:s.peerInfo||null}:{}),
      ...(s.state==='proof'&&s.proof?{verificationCode:s.proof.code,attemptsLeft:s.proof.left}:{}),
      all:s.all,name:s.name,nameRequest:s.nameRequest,pin:s.pin,nameError:s.nameError,leaseUntil:s.leaseUntil,work:s.work?.panel(),
      qr:s.channel?null:s.qr,expires:s.end,control:s.control,allowed:s.grants.map(g=>g.name),connected:s.socket?.readyState===1}
  }
  stop(upgrading=false,reason){
    const s=this.session
    if(!s)return
    this.session=null
    this.dropWindowPeer(s)
    s.work?.end()
    s.proof=null
    endName(s)
    for(const port of s.ports?.values()||[]){
      port.uploads.clear()
      this.reviews?.stopPort(port)
    }
    s.localProbe?.abort()
    s.signer?.release()
    clearTimeout(s.expiry);clearTimeout(s.retry);clearInterval(s.pulse)
    // Tear down authorization first. Only send a terminal, authenticated
    // status to the old peer. Reconnection must never reopen this session.
    if(!upgrading&&s.channel&&s.socket?.readyState===1){
      try{
        const drain=s.confirmed&&s.leaseUntil>Date.now()&&!s.hub&&s.origin===sharedRelay&&s.notices
        const grace=drain?Math.max(0,Math.min(30000,s.leaseUntil-Date.now())):0
        sendLastNotice(s.socket,s.channel.seal({revoked:true,reason}),grace)
      }
      catch{s.socket.terminate()}
    }else s.socket?.terminate()
    // Revoke before draining the final encrypted notice. No more work can run.
    if(s.hub){
      if(s.socket?.readyState===2){
        const shutdown=setTimeout(s.hub.close,250)
        shutdown.unref()
        s.socket.once('close',()=>{clearTimeout(shutdown);s.hub.close()})
      }else s.hub.close()
    }
    if(!s.confirmed||!s.device)return
    this.jobs.clearPhoneGrants?.(s.device)
    this.stopDeviceJobs(s.device)
  }
  stopDeviceJobs(device){
    if(!device)return
    const owner=digest([device])
    for(const [id,e] of [...this.jobs.entries]){
      const t=e.chat.turns.at(-1)
      // A phone-created document plan runs as a timer, not a live chat turn.
      // Local public weather was separately confirmed for offline execution.
      if(t?.companion===device||t?.phonePlan&&t.remoteOwner===owner)this.jobs.stop(id)
    }
  }
  permitsSchedule(cfg,chat){
    const s=this.session
    if(!this.active(s)||!s.confirmed||!s.control||!chat||chat.archived||chat.id!==cfg.chat||
      cfg.remoteOwner!==digest([s.device])||cfg.phoneGrant&&!s.trustedPhone||
      cfg.phoneOrigin&&!chat.turns?.some(t=>t.id===cfg.phoneOrigin&&t.companion===s.device&&
        !t.transferred&&!t.borrowed&&routeOf(chat,t)===cfg.provider&&t.model===cfg.model)||
      ![...s.ports.values()].some(p=>p.valid()&&p.allowed(chat.id)))return false
    return !!this.models.menu(s.grants,chat,false).providers.find(p=>p.id===cfg.provider)?.models.some(m=>m.id===cfg.model)
  }
  accepts(chat){
    const s=this.session,t=chat.turns.at(-1)
    if(!this.active(s)||!s.confirmed||s.device!==t.companion)return false
    if(t.workPermit&&!s.work?.permits([...s.ports.values()].find(p=>p.root===chat.project&&p.standalone===!!chat.standalone),chat))return false
    if(s.ports?![...s.ports.values()].some(p=>p.root===chat.project&&p.standalone===!!chat.standalone&&p.valid()):chat.project!==s.root)return false
    if(t.mode==='review'&&chat.options?.mode==='read')return false
    const choice=this.models.menu(s.grants,chat,true).selection
    return choice?.provider===routeOf(chat)&&choice.model===t.model&&choice.effort===t.effort
  }
  close(){this.stop();this.store.ledger?.close();this.store.ledger=null}
  async pair({origin,project,control,cloud,localToken,automatic=false,localHub=false,all=false,days=0,name,trustedPhone=false}){
    const grants=this.models.authorize(control,cloud,localToken)
    if(automatic===true)origin=sharedRelay
    else if(origin===sharedRelay)throw Error('请使用自动连接。')
    const p=this.store.prefs
    if(typeof all!=='boolean'||![0,3,7].includes(days)||days&&!automatic||
      name!==undefined&&name!==''&&!/^[a-z0-9][a-z0-9-]{5,23}$/.test(name))throw Error('请检查配对名和有效期。')
    const entries=all?snapshot(this.store):[scopeEntry(this.store,project)]
    if(all)for(const r of this.drafts.values())if(r.folder.standalone&&r.thread==null&&
      sameFolder(this.store,r.folder)&&!entries.some(e=>e.root===r.folder.root))entries.push(r.folder)
    const root=entries[0]?.root
    relayOrigin(origin,this.testing)
    if(typeof automatic!=='boolean'||typeof localHub!=='boolean'||localHub&&(automatic||!privateRelay(origin)))
      throw Error('请核对专属中继的 HTTPS 地址。')
    this.stop()
    this.blocked=false;this.issue=undefined
    if(this.store.ledgerFailed)throw Error('任务索引不可用，请检查磁盘并重启。')
    this.store.ledger??=new TaskLedger(path.join(this.data,'task-index.sqlite'))
    const boxSeed=random(),signSeed=random(),key=endpoint(boxSeed),transient=automatic||localHub?roomIdentity(signSeed):null,room=transient?.publicId||random()
    const signer=transient||this.identity(),end=Date.now()+pairWindow
    const phone=signer.ticket(origin,room,'phone',end)
    const fresh=entries.find(e=>e.standalone&&localSlot(this,e.root,null))?.root
    const s=this.session={origin,root,entries,all,fresh,days,signSeed,boxSeed,key,room,signer:transient,automatic,localHub,grants,mode:p.mode,
      control:grants.length>0,trustedPhone:trustedPhone===true&&grants.length>0,state:'connecting',end}
    this.expirePair(s,pairWindow)
    if(localHub){
      try{
        const hub=await openHub({origin,publicId:signer.publicId})
        if(!this.active(s)){hub.close();return this.status()}
        s.hub=hub
      }catch{
        if(this.session===s){this.blocked=true;this.issue='hub';this.stop()}
        throw Error('本机接力不可用，请检查端口 43278。')
      }
    }
    // A lock or revocation during QR generation must not resurrect this session.
    const link='techcode://pair/'+new URL(origin).host+'/#'+phone+'.'+key.pub
    try{s.qr=await QRCode.toString(link,{type:'svg',margin:2,errorCorrectionLevel:'M'})}
    catch(e){if(this.session===s)this.stop();throw e}
    if(!this.active(s))return this.status()
    if(s.automatic&&name!==undefined)openName(this,s,name||'tc-'+random().slice(0,8),link)
    this.watch(s)
    return this.status()
  }
  attach(s){bindPorts(this,s);this.watch(s)}
  watch(s){
    const prepare=()=>{
      if(s.localProbe)this.models.prepareLocal(s.grants,s.localProbe.signal).catch(()=>{})
    }
    if(s.grants.some(g=>g.id==='local')){
      s.localProbe?.abort()
      s.localProbe=new AbortController()
      prepare()
    }
    if(s.leaseUntil)this.expireLease(s)
    if(!this.active(s))return this.status()
    this.connect(s)
    if(this.session!==s)return this.status()
    s.pulse=setInterval(()=>{
      if(s.leaseUntil&&Date.now()>=s.leaseUntil)return this.expireLease(s)
      if(!this.active(s)){if(this.session===s)this.stop();return}
      prepare()
      if(s.confirmed&&Date.now()-s.seen>15000)s.state='offline'
      this.expireWindowPeer(s)
      if(s.socket?.readyState===1){
        if(Date.now()-s.pong>35000)return s.socket.terminate()
        s.socket.ping()
      }
    },10000)
    return this.status()
  }
  expireLease(s){
    if(this.session!==s||!s.confirmed||!s.leaseUntil)return
    clearTimeout(s.expiry)
    const left=s.leaseUntil-Date.now()
    if(left<=0){
      this.issue='expired'
      return this.stop(false,'leaseExpired')
    }
    s.expiry=setTimeout(()=>this.expireLease(s),left)
    s.expiry.unref?.()
  }
  expirePair(s,ms){
    clearTimeout(s.expiry)
    s.expiry=setTimeout(()=>{
      if(this.session===s&&!s.confirmed){this.issue='expired';this.stop(false,'expired')}
    },ms)
  }
  confirm(code,onConfirmed){
    const s=this.session
    if(!this.active(s)||s.state!=='pending'||s.proof||!s.supportsProof||!s.channel||s.channel.code!==code)
      throw Error('配对已过期，请重试。')
    // Local consent opens a second challenge. No task port, access ticket
    // or remembered relay is issued until the phone supplies the four digits.
    s.proof={id:random(),code:String(randomInt(10000)).padStart(4,'0'),left:5,onConfirmed}
    s.state='proof'
    s.end=Date.now()+proofWindow
    this.expirePair(s,proofWindow)
    this.handshake(s)
    return this.status()
  }
  verifyPhone(s,a){
    if(this.session!==s||!s?.proof||s.confirmed)return
    if(!this.active(s)){this.issue='expired';this.stop(false,'expired');return}
    const proof=s.proof
    if(s.state!=='proof'||a.proofId!==proof.id||a.challenge!==s.challenge)return
    if(typeof a.code!=='string'||a.code!==proof.code){
      if(--proof.left===0){this.issue='attempts';this.stop(false,'attempts');return}
      return this.handshake(s)
    }
    s.proof=null
    clearTimeout(s.expiry)
    s.end=null
    s.confirmed=true;s.state='online'
    if(!s.supportsLease&&s.all&&s.entries.length){
      const first=s.entries.find(e=>!e.standalone)||s.entries[0]
      s.entries=[first];s.all=false;s.root=first.root
    }
    if(s.days&&s.supportsLease){
      s.leaseUntil=Date.now()+s.days*86400000
      this.expireLease(s)
    }
    try{bindPorts(this,s)}catch{this.stop();return}
    this.handshake(s)
    if(this.active(s))proof.onConfirmed?.(this.status())
  }
  // Admission tickets are short lived. Only an authenticated, already paired
  // device can obtain its next ticket, inside an encrypted hello response.
  handshake(s,rejoined=false){
    if(!this.active(s))return
    const info=s.peerInfo&&this.appVersion?{link:{wire,app:this.appVersion}}:{}
    if(!s.confirmed){
      const proof=s.proof
      return this.send(s,{paired:false,pairVersion:1,challenge:s.challenge,...info,
        ...(proof?{proof:{id:proof.id,attemptsLeft:proof.left,remainingMs:Math.max(0,s.end-Date.now())}}:{})})
    }
    startNotices(this,s)
    const alerts=notices(this,s)
    if(!s.ticket||s.renewAt<=Date.now()||rejoined&&s.lastIssue+1000<=Date.now()){
      const end=s.leaseUntil||Date.now()+ticketLifetime
      try{s.ticket=(s.signer||this.identity()).ticket(s.origin,s.room,'phone',end)}
      catch{this.stop();this.blocked=true;return}
      s.lastIssue=Date.now()
      s.renewAt=end-ticketLifetime/2
    }
    this.send(s,{paired:true,ticket:s.ticket,...info,...(alerts?{alerts}:{}),...(s.supportsProof?{pairVersion:1,challenge:s.challenge}:{}),
      ...(s.leaseUntil?{until:s.leaseUntil,challenge:s.challenge}:{})})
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
      {maxPayload:262144,handshakeTimeout:17000,perMessageDeflate:false})
    ws.on('open',()=>{s.pong=Date.now();s.state=s.confirmed?'offline':s.proof?'proof':s.channel?'pending':'scan'})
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
      if(this.session!==s||s.socket!==ws)return
      s.state='offline'
      this.dropWindowPeer(s)
      if(!this.active(s))return
      if(s.blocked){this.stop();this.blocked=true;this.issue=s.issue;return}
      s.retry=setTimeout(()=>this.connect(s),2000)
    })
    ws.on('message',async(frame,binary)=>{
      if(!binary||!this.active(s)||s.socket!==ws||frame.length>204800||frame.length>20000&&!s.confirmed)return
      try{
        const pub=hex(frame.subarray(0,32))
        const channel=s.channel||s.key.connect(pub,s.room,'host')
        const a=channel.open(frame)
        const received=Date.now()
        this.expireWindowPeer(s,received)
        s.seen=received
        if(frame.length>20000&&(a.op!=='attachment.add'||a.big!==true))return
        if(a.op==='disconnect'&&s.channel)return this.stop()
        if(a.op==='pair.verify'&&s.channel)return this.verifyPhone(s,a)
        if(a.op==='hello'){
          if(!s.channel){
            endName(s);s.channel=channel;s.peer=pub;s.device=digest(pub);s.qr=null
            s.supportsProof=a.pairVersion===1&&typeof a.challenge==='string'&&/^[a-f0-9]{64}$/.test(a.challenge)
            if(!s.supportsProof){this.issue='upgradePhone';return this.stop(false,'upgradePhone')}
            s.supportsLease=a.leaseVersion===1&&/^[a-f0-9]{64}$/.test(a.challenge)
          }
          if(s.supportsLease||s.supportsProof){
            if(typeof a.challenge!=='string'||!/^[a-f0-9]{64}$/.test(a.challenge))return
            s.challenge=a.challenge
          }
          try{s.peerInfo=peerInfo(a.link,s.peerInfo)}
          catch{this.issue='linkVersion';return this.stop(false,'linkVersion')}
          s.notices=a.notices===1
          if(s.confirmed){
            s.background=a.background===true
            if(s.notices)acceptNotices(s,a.received)
          }
          s.state=s.confirmed?'online':s.proof?'proof':'pending'
          this.handshake(s,a.opening===true);return
        }
        if(!s.confirmed||typeof a.request!=='string')return
        s.state='online'
        const {request,...args}=a
        const current=()=>this.active(s)&&s.socket===ws&&ws.readyState===1
        const dispatch=()=>this.dispatch(s,{...args,device:s.device},current)
        try{
          if(a.op==='video.read'&&!(await (s.clipPacer??=clipPacer())(current)))throw Error()
          // Staging chunks does not mutate a conversation. Validate the live port
          // on every chunk, but do not hold the global UI lock while parsing.
          const staging=a.op==='attachment.add'||a.op==='attachment.cancel'
          const data=await (reads.has(a.op)||staging?dispatch():this.guard(dispatch))
          if(current())this.send(s,{request,data})
        }catch{if(current())this.send(s,{request,error:'操作已失效或超出授权，请刷新核对。'})}
      }catch{/* Reject malformed, duplicate and unauthenticated packets. */}
    })
  }
}
