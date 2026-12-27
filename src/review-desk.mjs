import {designedPage} from './create-office.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {presentationTarget} from './presentation-check.mjs'
import {randomUUID} from 'node:crypto'
import {checkSecrets} from './attachments.mjs'
import {inside} from './paths.mjs'
import {replaceFile} from './replace-file.mjs'
import {mobileMode,safe} from './phone-policy.mjs'
import {maxDocSize,ensure,sha} from './office-parts.mjs'
import {inspectOffice,previewOffice,renderOffice,verifyOffice} from './office-intent.mjs'
import {CellLinks} from './cell-links.mjs'
import {scopeVersion} from './scope-version.mjs'
import {pictureBase,comparePicture} from './slide-handoff.mjs'
import {slideRequest,slideTarget} from './slide-request.mjs'
import {layoutRule,proposedRule,layoutSurvey,surveyPlan,seriesPlan} from './slide-recipe.mjs'

const expired='底稿、权限或任务版本已改变。请重新打开预览。'
const unavailable='请先在电脑打开对应项目的工作对话，再向受信手机共享。'
const busy='文件或任务正在处理，请确认上一项操作已结束。'
const remaining='写入结果待核对，请先检查已有副本。'
const token=v=>sha(JSON.stringify(v))
const stamp=s=>[s.dev,s.ino,s.birthtimeNs].join('/')
const stat=f=>fs.lstatSync(f,{bigint:true,throwIfNoEntry:false})
const stateSize=160*1024
const modes=new Set(['pick','preview','held','cancelled','writing','unknown','verified','stale'])
const terminal=new Set(['verified','cancelled','stale'])
const typeOf=name=>path.extname(name).slice(1).toLowerCase()
class EditorBusy extends Error{
  constructor(){super('办公软件正在编辑此文件，请保存并关闭后再核对。')}
}
function available(root,name){
  // Do not open lock files. These conventional indicators are a reason to
  // defer, not a substitute for source identity and exclusive-output checks.
  const file=inside(root,name),dir=path.dirname(file),leaf=path.basename(file)
  const owners=['~$'+leaf,'.~lock.'+leaf+'#']
  if(/\.docx$/i.test(leaf)&&leaf.length>7)owners.push('~$'+leaf.slice(2))
  if(owners.some(v=>stat(path.join(dir,v))))throw new EditorBusy()
}
function fileIdentity(root,file,st){
  return token([stamp(stat(root)),stamp(stat(path.dirname(file))),stamp(st)])
}
function changedCopy(r,copy){
  // Older completed receipts only recorded the content digest.
  return copy.source!==r.receipt.sha256||('outputIdentity' in r&&copy.identity!==r.outputIdentity)
}
function regular(root,name){
  ensure(typeof name==='string'&&name.length<=500&&!path.isAbsolute(name)&&
    !name.split(/[\\/]/).some(t=>t==='..'||t==='.')&&!/[\u202a-\u202e\u2066-\u2069]/u.test(name)&&
    /\.(pptx|docx|xlsx)$/i.test(name)&&!/^~\$/.test(path.basename(name)))
  const file=inside(root,name),st=stat(file)
  ensure(st?.isFile()&&st.nlink===1n&&st.size>0n&&st.size<=maxDocSize,'请选择项目内不超过 16 MB 的普通 Office 文件。')
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))
  try{
    const before=fs.fstatSync(fd,{bigint:true})
    ensure(stamp(st)===stamp(before)&&before.size===st.size&&before.nlink===1n,expired)
    const raw=Buffer.alloc(Number(st.size))
    for(let offset=0;offset<raw.length;){
      const n=fs.readSync(fd,raw,offset,raw.length-offset,offset)
      ensure(n,expired)
      offset+=n
    }
    const end=stat(inside(root,name))
    ensure(end&&stamp(st)===stamp(end)&&before.mtimeNs===end.mtimeNs&&before.ctimeNs===end.ctimeNs&&end.size===st.size,expired)
    return {raw,source:sha(raw),identity:fileIdentity(root,file,st)}
  }finally{fs.closeSync(fd)}
}

function atomic(file,r){
  const temp=file+'.'+randomUUID()+'.tmp'
  const data=JSON.stringify(r)
  ensure(Buffer.byteLength(data)<=stateSize)
  const fd=fs.openSync(temp,'wx',0o600)
  try{
    try{fs.writeFileSync(fd,data);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
    replaceFile(temp,file)
    syncFolder(file)
  }catch(e){try{fs.unlinkSync(temp)}catch{};throw e}
}
function syncFolder(file){
  if(process.platform==='win32')return
  const f=fs.openSync(path.dirname(file),'r')
  try{fs.fsyncSync(f)}finally{fs.closeSync(f)}
}
function publish(filename,bytes,created,write){
  // The approved copy name is stable across clients and restarts. Even if
  // the response or the process is lost we never reopen it for writing.
  const fd=fs.openSync(filename,'wx',0o600)
  try{
    created(fs.fstatSync(fd,{bigint:true}))
    write(fd,bytes)
    fs.fsyncSync(fd)
  }finally{fs.closeSync(fd)}
  syncFolder(filename)
}
const genericCopy=(name,id)=>path.join(path.dirname(name),path.basename(name,path.extname(name)).slice(0,74).replace(/[\ud800-\udbff]$/,'')+' · '+id.slice(0,8)+path.extname(name))
const publicDiff=(r)=>({task:r.task,revision:r.revision,state:r.state,version:r.version||null,key:r.key||null,
  pinned:r.pinned||null,page:r.page,title:path.basename(r.name),source:r.source,copy:path.basename(r.output),
  type:typeOf(r.name),last:r.last,receipt:r.receipt||null})

export class ReviewDesk{
  grants=new Map()
  // At most one recent, non-content reason per live connection. Never persist
  // source identity, approval capability or file data in a revocation notice.
  notices=new WeakMap()
  end(ctx,why){
    const g=this.grants.get(ctx.scope)
    if(g){
      this.grants.delete(ctx.scope)
      this.notices.set(g.port,{scope:ctx.scope,task:g.task,until:this.now()+45000,why})
    }
  }
  ended(port,thread){
    const n=this.notices.get(port)
    if(!n||n.until<=this.now()||n.scope!==token([port.root,thread])||this.grants.has(n.scope))return
    try{
      if(this.canGrant(port,this.context(port.root,thread)))return {task:n.task,why:n.why}
    }catch{}
  }
  constructor(store,{thumbnail,now=Date.now,signal=()=>{},write=fs.writeFileSync,busy=()=>false}={}){
    Object.assign(this,{store,thumbnail,now,signal,write,busy})
    this.cells=new CellLinks({regular,available,busy,atomic})
  }
  context(root,thread){
    const s=this.store
    if(thread){
      const h=s.history.get(thread)
      ensure(h&&h.project===root&&!h.archived,expired)
    }
    const scope=token([root,thread||null])
    const file=thread?inside(s.dir(thread),'review-lock.json',true):inside(s.base,'.review-'+scope+'.json',true)
    return {root,thread,scope,file}
  }
  load(ctx){
    const st=stat(ctx.file)
    if(!st)return null
    ensure(st.isFile()&&st.nlink===1n&&st.size<=stateSize)
    const r=JSON.parse(fs.readFileSync(ctx.file,'utf8'))
    if(r?.scope!==ctx.scope)return null
    ensure(r?.v===1&&modes.has(r.state)&&Number.isSafeInteger(r.revision)&&
      typeof r.task==='string'&&/^[a-f0-9-]{36}$/.test(r.task)&&r.output===genericCopy(r.name,r.task),expired)
    return r
  }
  append(ctx,r,state,op,fromVersion){
    r.last=this.now()
    r.state=state
    r.revision++
    const row={at:r.last,rev:r.revision,op,by:ctx.remote?'phone':'desktop',state,object:r.key||r.pinned}
    if(r.version)row.version=r.version
    if(fromVersion)row.fromVersion=fromVersion
    r.trail=[...r.trail.slice(-31),row]
    atomic(ctx.file,r)
    this.signal(ctx.thread)
  }
  readSource(ctx,r,withThumb=false,pinnedOnly=ctx.remote){
    let issue='unavailable'
    try{
      const file=regular(ctx.root,r.name)
      if(file.identity!==r.identity||file.source!==r.source)issue='source'
      ensure(file.identity===r.identity&&file.source===r.source,expired)
      return inspectOffice(file.raw,typeOf(r.name),r.page,withThumb?this.thumbnail:null,pinnedOnly?r.pinned:undefined,
        r.draft?.edit==='move'?r.key:undefined)
    }catch(error){
      this.end(ctx,issue)
      throw error
    }
  }
  ruleFile(ctx){
    ensure(!ctx.remote,expired)
    const id=token([ctx.root,stamp(stat(ctx.root))])
    return inside(this.store.base,'.layout-'+id+'.json',true)
  }
  getRule(ctx){
    const file=this.ruleFile(ctx),st=stat(file)
    if(!st)return null
    ensure(st.isFile()&&st.nlink===1n&&st.size<=256n,expired)
    const value=JSON.parse(fs.readFileSync(file,'utf8'))
    return layoutRule(value,value.rev)
  }
  checkRule(ctx,r){
    if(r.draft?.edit==='series')ensure(!this.grant(ctx,r)&&token(this.getRule(ctx))===token(r.draft.rule),expired)
  }
  rules(ctx,r,port,a){
    const {action:op}=a
    ensure(!ctx.remote&&typeOf(a.name)==='pptx',expired)
    const current=this.getRule(ctx)
    if(op==='getLayout')return current
    ensure((current?.rev||null)===a.rev,expired)
    if(op==='removeLayout'){
      ensure(current,expired)
      const file=this.ruleFile(ctx)
      fs.unlinkSync(file)
      syncFolder(file)
      return null
    }
    if(op==='saveLayout'){
      let base=current
      if(a.task){
        ensure(r?.task===a.task&&r.name===a.name&&r.state==='preview'&&r.revision===a.revision&&
          r.version===a.version&&!this.grant(ctx,r)&&r.draft?.edit==='move',expired)
        const doc=this.readSource(ctx,r)
        base=proposedRule(doc,this.plan(doc,r))
      }
      ensure(base,expired)
      const rule=layoutRule({axis:base.axis,ppm:a.ppm??base.ppm},randomUUID())
      atomic(this.ruleFile(ctx),rule)
      return rule
    }
    ensure(current&&(!r||terminal.has(r.state)),expired)
    const {identity,source,raw}=regular(ctx.root,a.name)
    ensure(a.source===source&&a.identity===identity,expired)
    const doc=inspectOffice(raw,'pptx',a.page)
    if(op==='survey')return layoutSurvey(doc,current,a.start)
    ensure(op==='layoutPreview'&&(r?.task||null)===a.prior&&(r?.revision||0)===a.priorRevision,expired)
    const plan=surveyPlan(doc,current,a.selection)
    const {page,key}=plan.diff
    const task=randomUUID()
    const row={v:1,scope:ctx.scope,task,revision:0,trail:[],name:a.name,identity,source,page,key,
      output:genericCopy(a.name,task),version:plan.version,draft:{key,edit:'series',rule:current,
        pages:plan.diff.series.map(item=>item.page)}}
    this.grants.delete(ctx.scope)
    this.append(ctx,row,'preview','layoutPreview')
    return this.detail(ctx,row,port)
  }
  draftPlan(doc,r,draft){
    if(draft.edit==='series'){
      ensure(!r.pinned&&draft.key===r.key,expired)
      const p=seriesPlan(doc,draft.rule,draft.pages)
      ensure(p.diff.page===r.page&&p.diff.key===r.key,expired)
      return p
    }
    const plan=previewOffice(doc,{...draft,page:r.page,source:r.source})
    if(draft.binding)plan.version=token([plan.version,draft.binding])
    return plan
  }
  plan(doc,r){
    const p=this.draftPlan(doc,r,{...r.draft,key:r.key})
    ensure(p.version===r.version&&(!r.pinned||r.pinned===r.key),expired)
    return p
  }
  // No approval bits on disk. A live, desktop-issued grant is bound to a
  // single port and task. Another pairing cannot see even the document name.
  canGrant(port,ctx){
    if(!ctx.thread||!port?.control||!port.trustedPhone||!port.valid()||port.root!==ctx.root||!port.allowed(ctx.thread))return false
    const chat=this.store.get(ctx.thread)
    return !!chat&&mobileMode(chat)==='review'&&!chat.archived&&chat.project===ctx.root
  }
  authority(port,ctx){
    return token([port.device,port.epoch,port.revoked?.get(ctx.thread),
      scopeVersion(this.store,this.store.get(ctx.thread))])
  }
  grant(ctx,r){
    const g=this.grants.get(ctx.scope)
    if(!g)return
    if(!r||r.state==='held'||g.task!==r.task||g.until<=this.now()||!this.canGrant(g.port,ctx)){
      if(g.until<=this.now())this.end(ctx,'expired')
      else this.grants.delete(ctx.scope)
      return
    }
    if(g.identity!==this.authority(g.port,ctx)){
      this.end(ctx,'authority')
      return
    }
    return g
  }
  badge(port,thread){
    try{
      if(!this.grants.size)return
      if(this.grants.get(token([port.root,thread]))?.port!==port)return
      const ctx=this.context(port.root,thread)
      const r=this.load(ctx),g=this.grant(ctx,r)
      if(g)return {...publicDiff(r),until:g.until,access:g.access,remainingMs:Math.max(0,g.until-this.now())}
    }catch{return}
  }
  stopPort(port){
    this.notices.delete(port)
    for(const [k,g] of this.grants)if(g.port===port)this.grants.delete(k)
  }
  forget(thread){
    for(const [k,g] of this.grants)if(k===token([g.port.root,thread]))this.grants.delete(k)
  }
  detail(ctx,r,port){
    const grant=this.grant(ctx,r)
    if(ctx.remote)ensure(grant?.port===port,expired)
    const summary={...publicDiff(r),trail:r.trail.slice(-8),until:grant?.until||0,
      ...(ctx.remote?{}:{file:r.name,relative:r.output,shareable:this.canGrant(port,ctx),device:grant?token(grant.port.device).slice(0,8):undefined})}
    if(ctx.remote)summary.trail=summary.trail.filter(e=>e.rev>=grant.since&&(!r.pinned||!e.object||e.object===r.pinned))
    if(r.state==='verified'){
      try{summary.changed=changedCopy(r,regular(ctx.root,r.output))}
      catch{summary.changed=true}
    }
    if(r.state==='held')return {...summary,shareable:false}
    if(r.state==='writing'||r.state==='unknown'||terminal.has(r.state))return summary
    const doc=this.readSource(ctx,r,true)
    if(r.draft?.edit==='series'){
      this.checkRule(ctx,r)
      summary.shareable=false
    }
    if(r.draft?.binding){
      this.cells.assertCurrent(ctx,r.draft.binding)
      summary.binding={book:r.draft.binding.book,cell:r.draft.binding.cell,source:r.draft.binding.source.slice(0,10)}
      summary.shareable=false
    }
    const view=doc.view
    if(r.draft?.edit==='number'||view.items.some(x=>x.key===r.pinned&&x.edit==='number'))summary.shareable=false
    // Editing literal inputs is desktop-only. A shared sheet remains a
    // formula review, including on older phones. No trial totals cross it.
    if(grant&&view.type==='xlsx')for(const row of view.items)if(row.edit==='number')delete row.edit
    if(r.pinned&&ctx.remote)view.items=view.items.filter(row=>row.key===r.pinned)
    if(ctx.remote){
      this.safePage(view,r)
    }
    if(!ctx.remote&&r.state==='preview'&&r.pictureBase?.v===1)summary.canHold=true
    const plan=r.version?this.plan(doc,r):null
    // Only a proposal already in this grant and for this same object can
    // cross devices. The private desktop undo stack stays on the desktop.
    const prior=ctx.remote&&this.alternative(grant,r)
    return {...summary,view,...(plan?{diff:plan.diff}:{}),...(prior?{alternative:prior.diff}:{}),
      ...(!ctx.remote&&plan?.estimates?.length?{estimates:plan.estimates}:{}),
      previous:(!ctx.remote&&r.undo?.length)||0}
  }
  safePage(view,r){
    const text=JSON.stringify(view.items.map(({thumb,...row})=>row))
    checkSecrets(text)
    ensure(safe(text,text.length)===text,'页面可能含有敏感内容，请在电脑端核对。')
    const fits=()=>Buffer.byteLength(JSON.stringify(view))<168000
    if(r?.draft?.edit==='move'&&!fits()){
      // Reserve room for the selected object before secondary thumbnails.
      for(const item of view.items)if(item.key!==r.key)delete item.thumb
      if(!fits())for(const item of view.items)delete item.thumb
    }
    ensure(fits(),'页面内容过多，请在电脑选择一个对象。')
  }

  // Called only from the foreground desktop command. Never exposed to a
  // paired phone or an agent. Revalidate after slow application discovery.
  presentation(root,thread,args){
    const fetch=()=>{
      const ctx=this.context(root,thread),r=this.load(ctx)
      ensure(!ctx.remote&&r?.task===args.task&&r?.revision===args.revision&&r?.name===args.name&&
        r.state==='verified'&&r.receipt?.verified&&r.receipt.sha256===args.sha256&&
        typeOf(r.output)==='pptx'&&!this.busy(ctx,r),expired)
      available(root,r.output)
      const copy=regular(root,r.output)
      ensure(!changedCopy(r,copy),expired)
      return {r,copy,file:inside(root,r.output)}
    }
    const {r,copy,file}=fetch()
    const info=presentationTarget(copy.raw,r.receipt,r.page,r.key)
    if(!info)return
    return {target:{...info,file},same:()=>{
      try{
        const next=fetch()
        return next.file===file&&next.copy.identity===copy.identity&&next.r.key===r.key&&next.r.page===r.page
      }catch{return false}
    }}
  }

  local({root,thread,port},a){
    const ctx=this.context(root,thread),r=this.load(ctx)
    const op=a.action
    if(op==='fromTurn'){
      ensure(thread&&typeof a.turn==='string',expired)
      const chat=this.store.get(thread)
      const turn=chat?.turns.find(t=>t.id===a.turn)
      ensure(chat?.project===root&&turn?.intentDraft&&!turn.intentSourceMissing&&turn.status==='done'&&!turn.originProject&&!turn.borrowed,expired)
      const req=slideRequest({...turn,project:root})
      ensure(req,expired)
      const {name,page,instruction}=req
      if(r?.fromTurn===turn.id){
        ensure(r.name===name&&r.page===page,expired)
        return {name,page,task:r.task}
      }
      ensure(!r||terminal.has(r.state),'请先在「意图锁」中完成或取消上次预览。')
      const {raw,identity,source}=regular(root,name)
      const key=slideTarget(inspectOffice(raw,'pptx',page).view,req)
      const task=randomUUID(),row={v:1,scope:ctx.scope,task,revision:0,trail:[],name,identity,source,page,
        output:genericCopy(name,task),pinned:key,state:'pick',fromTurn:turn.id}
      ensure(!this.busy(ctx,row),busy)
      this.grants.delete(ctx.scope)
      this.act(ctx,row,port,'preview',{draft:{key,edit:'move',instruction}})
      return {name,page,task}
    }
    if(['getLayout','removeLayout','saveLayout','survey','layoutPreview'].includes(op))return this.rules(ctx,r,port,a)
    if(['cellList','checkCells','cellValue','bindCell','unlinkCell'].includes(op))return this.cells.local(ctx,r,a)
    // Pure, desktop-only read. Never turn the receipt into permission to
    // modify the copy. Relocate the user only while its bytes still match.
    if(op==='slide'){
      ensure(typeof a.name==='string'&&typeOf(a.name)==='pptx',expired)
      const {raw,source,identity}=regular(root,a.name)
      if(a.source!==undefined)ensure(source===a.source,expired)
      const recorded=r?.state==='verified'&&r.output===a.name
      const changed=recorded&&changedCopy(r,{source,identity})
      const matching=recorded&&!changed
      const page=a.page??(matching?r.page:1)
      const doc=inspectOffice(raw,'pptx',page,this.thumbnail&&((bytes)=>this.thumbnail(bytes,true)))
      const {view}=doc
      const board=designedPage(doc)
      const checked=matching&&r.page===page&&view.items.some(item=>item.key===r.key)?r.key:null
      return {view,checked,changed,...(board?{board}:{})}
    }
    if(op==='open'){
      const page=a.page??1
      let currentFile,doc
      try{
        currentFile=regular(root,a.name)
        doc=inspectOffice(currentFile.raw,typeOf(a.name),page,this.thumbnail)
      }catch(error){
        if(!r||r.name!==a.name||!['held','pick','preview'].includes(r.state))throw error
        // A rename, an editor's transient partial file or a removed page
        // must not trap the thread. Never show the old page as current.
        this.end(ctx,'unavailable')
        return {unavailable:true,review:{...publicDiff(r),trail:r.trail.slice(-8)},shareable:false}
      }
      const {raw,identity}=currentFile
      let review
      if(r?.name===a.name){
        if(r.state!=='held'){
          try{review=this.detail(ctx,r,port)}
          catch{/* The current file is still available for local comparison. */}
        }
        if(!review){
          if(['preview','held'].includes(r.state)&&r.page!==page&&r.page<=doc.view.total){
            try{doc=inspectOffice(raw,typeOf(a.name),r.page,this.thumbnail)}catch{/* Missing target. */}
          }
          const current=doc.view.page===r.page?doc:null
          const comparison=comparePicture(r,current,identity)
          const changed=identity!==r.identity||doc.view.source!==r.source
          review={...publicDiff(r),trail:r.trail.slice(-8),stale:changed||r.state!=='held',
            staleRule:r.draft?.edit==='series'&&current?.view.source===r.source,
            staleCell:!!r.draft?.binding&&current?.view.source===r.source,
            comparison,canRenew:comparison?.reason==='ready'&&(changed||r.state==='held')}
        }
      }
      return {view:doc.view,review,identity,prior:r?.task||null,priorRevision:r?.revision||0,
        conflict:r&&r.name!==a.name&&!terminal.has(r.state)?r.name:null,shareable:this.canGrant(port,ctx)}
    }
    if(op==='begin'){
      ensure((r?.task||null)===a.prior&&(r?.revision||0)===a.priorRevision,expired)
      ensure(!r||terminal.has(r.state),r?.name===a.name?remaining:'请先处理当前对话中的另一份预览。')
      const task=randomUUID()
      const row={v:1,scope:ctx.scope,task,revision:0,trail:[],name:a.name,identity:a.identity,source:a.source,
        page:a.page,output:genericCopy(a.name,task),pinned:a.pinned||null}
      const {view}=this.readSource(ctx,row)
      ensure(!row.pinned||view.items.some(item=>item.key===row.pinned&&item.edit),expired)
      this.grants.delete(ctx.scope)
      this.append(ctx,row,'pick','begin')
      return this.detail(ctx,row,port)
    }
    ensure(r&&r.name===a.name&&r.task===a.task,expired)
    if(op==='status')return this.detail(ctx,r,port)
    // Host revocation for this task wins over a draft edit which raced it.
    if(op==='revoke'){
      ensure(r.state!=='held',expired)
      this.end(ctx,'revoked')
      this.append(ctx,r,r.state,'revoke')
      return this.detail(ctx,r,port)
    }
    ensure(r.revision===a.revision,expired)
    if(op==='hold'){
      ensure(r.state==='preview'&&r.pinned&&r.pinned===r.key&&r.draft?.edit==='move'&&
        r.version===a.version&&r.key===a.key&&r.pictureBase?.v===1,expired)
      this.end(ctx,'revoked')
      this.append(ctx,r,'held','hold')
      return this.local({root,thread,port},{action:'open',name:r.name,page:r.page})
    }
    if(op==='renew'){
      // Desktop-only. Old decisions and the phone grant belong to the old
      // source. Even an independent title edit requires a new confirmation.
      ensure(!this.busy(ctx,r),busy)
      available(ctx.root,r.name)
      const next=regular(ctx.root,r.name)
      ensure(next.source===a.source&&next.identity===a.identity&&
        (r.state==='held'||r.source!==next.source||r.identity!==next.identity),expired)
      const doc=inspectOffice(next.raw,typeOf(r.name),r.page)
      ensure(comparePicture(r,doc,next.identity)?.reason==='ready',expired)
      const plan=previewOffice(doc,{...r.draft,page:r.page,source:next.source})
      const fromVersion=r.version
      this.end(ctx,'source')
      r.source=next.source
      r.identity=next.identity
      r.version=plan.version
      r.pictureBase=pictureBase(doc,plan.diff)
      delete r.undo
      this.append(ctx,r,'preview','renew',fromVersion)
      return this.detail(ctx,r,port)
    }
    if(op==='share'){
      ensure(r.draft?.edit!=='series',expired)
      ensure(!r.draft?.binding,'关联表格的预览仅在电脑上核对。')
      ensure(this.canGrant(port,ctx)&&['pick','preview'].includes(r.state),unavailable)
      const view=this.readSource(ctx,r,true,true).view
      ensure(r.draft?.edit!=='number'&&!view.items.some(x=>x.key===r.pinned&&x.edit==='number'),'数值修改仅在电脑上核对。')
      if(r.pinned)view.items=view.items.filter(row=>row.key===r.pinned)
      this.safePage(view,r)
      for(const str of [path.basename(r.name),r.draft?.text||'']){
        checkSecrets(str)
        ensure(str===safe(str,str.length))
      }
      this.append(ctx,r,r.state,'share')
      this.notices.delete(port)
      this.grants.set(ctx.scope,{port,task:r.task,since:r.revision,identity:this.authority(port,ctx),access:randomUUID(),until:this.now()+600000})
    }else if(op==='check'){
      ensure(r.state==='unknown'||r.state==='writing',expired)
      this.checkCopy(ctx,r)
    }else if(op==='acknowledge'){
      ensure(['writing','unknown'].includes(r.state)&&a.confirmed===true,remaining)
      this.grants.delete(ctx.scope)
      delete r.draft
      delete r.undo
      this.append(ctx,r,'stale','closedUnconfirmed')
    }else this.act(ctx,r,port,op,a)
    return this.detail(ctx,r,port)
  }
  alternative(grant,r){
    const old=grant?.prior
    if(old&&r.state==='preview'&&old.revision===r.revision&&old.current===r.version&&old.diff.key===r.key&&
      old.diff.edit===r.draft?.edit&&old.diff.version!==r.version)return old
  }
  remote(port,a){
    const ctx={...this.context(port.root,a.thread),remote:true}
    const r=this.load(ctx)
    const valid=()=>{const g=this.grant(ctx,r);return g?.port===port&&g.access===a.access}
    ensure(valid()&&a.task===r.task&&a.revision===r.revision,expired)
    if(a.op==='intent.view')return this.detail(ctx,r,port)
    const cmd=a.op.slice('intent.'.length)
    ensure(['preview','accept','cancel'].includes(cmd),expired)
    ensure(a.restoreVersion===undefined||cmd==='preview'&&!Object.hasOwn(a,'draft'),expired)
    try{
      return port.ledger.once(port.device,a.id,a,()=>{
        this.act(ctx,r,port,cmd,a,valid)
        return {thread:a.thread}
      })
    }catch(e){
      // A lock before the write boundary has one unambiguous result. Anything
      // after it remains uncertain until the desktop verifies the output.
      if(cmd==='accept'&&r.state==='preview'&&valid()&&e instanceof EditorBusy)
        return {accepted:false,reviewBlocked:'editor'}
      throw e
    }
  }
  act(ctx,r,port,op,a,valid=()=>true){
    ensure(['pick','preview'].includes(r.state)||(!ctx.remote&&r.state==='held'&&op==='cancel'),expired)
    if(op==='cancel'){
      this.grants.delete(ctx.scope)
      delete r.draft
      delete r.undo
      this.append(ctx,r,'cancelled',op)
      return
    }
    const doc=this.readSource(ctx,r)
    if(op==='preview'||op==='undo'&&!ctx.remote){
      ensure(r.draft?.edit!=='series',expired)
      const grant=ctx.remote&&this.grant(ctx,r)
      let draft=op==='undo'?r.undo?.at(-1):a.draft
      if(a.restoreVersion!==undefined){
        const old=this.alternative(grant,r)
        ensure(old&&old.diff.version===a.restoreVersion,expired)
        draft=old.draft
      }
      ensure(draft&&(!r.pinned||draft.key===r.pinned),expired)
      const {key,edit,instruction,text}=draft
      if(edit==='number')ensure(!ctx.remote&&!this.grant(ctx,r),'请先停止共享，再在电脑上修改数值。')
      ensure(typeof key==='string'&&key.length<80&&typeof edit==='string'&&
        (edit==='move'?typeof instruction==='string'&&text===undefined:typeof text==='string'&&instruction===undefined))
      const proposed={key,edit,...(edit==='move'?{instruction}:{text})}
      checkSecrets(text||instruction)
      if(this.grant(ctx,r)||ctx.remote)ensure(!text||safe(text,text.length)===text)
      if(draft.binding){
        ensure(!ctx.remote&&!this.grant(ctx,r)&&doc.view.type==='pptx'&&edit==='replace',expired)
        proposed.binding=this.cells.validate(ctx,draft.binding,text)
      }
      const plan=this.draftPlan(doc,r,proposed)
      if(a.restoreVersion!==undefined)ensure(plan.version===a.restoreVersion,expired)
      let prior
      if(grant&&r.draft&&r.key===key&&r.draft.edit===edit&&plan.version!==r.version){
        const {field,after}=this.plan(doc,r).diff
        prior={current:plan.version,revision:r.revision+1,draft:r.draft,diff:{version:r.version,key,edit,field,after}}
      }
      ensure(valid(),expired)
      if(op==='undo')r.undo.pop()
      else if(r.draft)r.undo=[...(r.undo||[]).slice(-3),r.draft]
      r.key=key
      r.draft=proposed
      r.version=plan.version
      r.pictureBase=key===r.pinned?pictureBase(doc,plan.diff):undefined
      this.append(ctx,r,'preview',op)
      if(grant)grant.prior=prior
      return
    }
    if(r.draft?.edit==='number')ensure(!ctx.remote&&!this.grant(ctx,r),expired)
    ensure(op==='accept'&&r.state==='preview'&&a.version&&a.version===r.version&&a.key===r.key,expired)
    this.checkRule(ctx,r)
    const plan=this.plan(doc,r)
    ensure(!this.busy(ctx,r),busy)
    available(ctx.root,r.name)
    if(r.draft?.binding)this.cells.validate(ctx,r.draft.binding,r.draft.text)
    const file=inside(ctx.root,r.output,true)
    ensure(!stat(file),'输出文件已存在，将保留该文件。请取消后重新创建预览。')
    const {bytes,verified}=renderOffice(doc,plan)
    this.cells.prepare(ctx,r,verified)
    ensure(valid()&&!this.busy(ctx,r),expired)
    const current=regular(ctx.root,r.name)
    ensure(current.source===r.source&&current.identity===r.identity&&inside(ctx.root,r.output,true)===file&&valid(),expired)
    const permission=this.grants.get(ctx.scope)
    if(permission)delete permission.prior
    r.expected=verified.sha256
    this.append(ctx,r,'writing','accept')
    try{
      // Committing the approval can take time and notifies observers. Check
      // the actual source, authority and writer again at the write boundary.
      ensure(valid()&&!this.busy(ctx,r),expired)
      this.checkRule(ctx,r)
      available(ctx.root,r.name)
      this.cells.assertCurrent(ctx,r.draft?.binding)
      const final=regular(ctx.root,r.name)
      ensure(final.source===r.source&&final.identity===r.identity&&
        inside(ctx.root,r.output,true)===file&&!this.busy(ctx,r)&&valid(),expired)
      publish(file,bytes,st=>{
        // Persist the identity of the exclusively created handle before any
        // payload. Matching bytes at the same path cannot prove authorship.
        ensure(st.isFile()&&st.nlink===1n&&st.ino!==0n,expired)
        const pending=this.load(ctx)
        ensure(pending?.task===r.task&&pending.revision===r.revision&&pending.state==='writing',expired)
        r.outputIdentity=fileIdentity(ctx.root,file,st)
        atomic(ctx.file,r)
        ensure(valid()&&!this.busy(ctx,r)&&stamp(stat(inside(ctx.root,r.output)))===stamp(st),expired)
      },this.write)
    }catch{
      this.append(ctx,r,'unknown','unconfirmed')
      return
    }
    this.checkCopy(ctx,r)
  }
  checkCopy(ctx,r){
    // Never call publish from reconciliation. Even matching bytes in a
    // different folder or a copy with an unexpected edit are not a receipt.
    let proof
    try{
      const doc=this.readSource(ctx,r)
      const plan=this.plan(doc,r)
      const copy=regular(ctx.root,r.output)
      ensure(copy.identity===r.outputIdentity&&copy.source===r.expected)
      proof=verifyOffice(doc,plan,copy.raw)
      const links=this.cells.prepare(ctx,r,proof)
      if(links)this.cells.save(ctx,links)
    }catch{
      if(r.state!=='unknown')this.append(ctx,r,'unknown','unconfirmed')
      return
    }
    r.receipt={...proof,field:r.version,object:r.key,source:r.source,at:this.now()}
    delete r.draft
    delete r.undo
    this.append(ctx,r,'verified','readback')
  }
}
