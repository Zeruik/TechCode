import {unconfirmedTool,returnedTool,presentedTurn} from './run-projection.mjs'
import {automaticPhoneTurn,routeOf,destinationMatches} from './phone-continuity.mjs'
import {pickHome,homeSlot} from './phone-home.mjs'
import {randomUUID} from 'node:crypto'
import {omitNotes} from './turn-privacy.mjs'
import {scopeVersion} from './scope-version.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {safe,writable,phoneNotes,phonePolicy,mobileMode,mayRemember} from './phone-policy.mjs'
import {timerRights} from './full-consent.mjs'
import {digest} from './task-ledger.mjs'
import {runSummary} from './run-state.mjs'
import {workMap,overviewFor} from './work-map.mjs'
import {hasSecret} from './providers.mjs'
import {permitted} from './mobile-models.mjs'
import {inside} from './paths.mjs'
import {queueState} from './phone-queue.mjs'
import {PhoneUploads} from './mobile-attachments.mjs'
import {directLookup} from './direct-lookup.mjs'
import {localConversation} from './chat-lookup.mjs'
import {PhoneClips} from './phone-clips.mjs'

function check(value){if(!value)throw Error('Stale or unavailable operation')}
function receipt(t,provider){
  const lookup=directLookup(t)
  const n=x=>Number.isSafeInteger(x)&&x>=0?x:undefined
  const duration=t.end&&(t.start||t.at)?n(t.end-(t.start||t.at)):undefined
  const tools=(t.items||[]).filter(i=>i.kind==='tool')
  const unconfirmed=tools.filter(unconfirmedTool).length
  return {source:t.companion?'phone':t.timer?'timer':'desktop',provider:safe(provider,32),...(lookup?{directLookup:lookup}:{}),
    ...(t.intentDraft&&t.status==='done'&&!t.requests&&!tools.length?{localPreview:'slide'}:{}),
    reported:(t.reported||[]).slice(0,4).filter(v=>/^[A-Za-z0-9][A-Za-z0-9:._/-]{0,150}$/.test(v)&&!hasSecret(v)),
    input:n(t.tokens?.input),output:n(t.tokens?.output),requests:n(t.requests),duration,
    completed:tools.filter(returnedTool).length,failed:tools.filter(i=>i.denied||i.failed&&!unconfirmedTool(i)).length,
    ...(unconfirmed?{unconfirmed}:{})}
}
const outcome=(state,goal,accepted=false)=>{
  if(state==='running'||state==='queued')return state
  if(goal==='cancelled')return 'cancelled'
  if(goal==='paused')return 'paused'
  if(state==='error'||state==='stopped')return state
  if(goal==='review')return 'review'
  if(state==='done'&&(accepted||goal==='done'))return 'accepted'
  return state==='done'?'done':undefined
}
const amount=value=>Number.isSafeInteger(value)&&value>=0?value:undefined
function goalCard(goal){
  if(!goal||!['paused','review','active','done','cancelled'].includes(goal.state))return
  const last=goal.steps?.at(-1)
  const reason=['budget','limit','denied','blocked','uncertain','stopped','restart','stalled','changed','incomplete','error','duplicate','checked'].includes(goal.reason)?goal.reason:undefined
  return {text:safe(goal.text,320),state:goal.state,reason,step:safe(last?.evidence,300),
    count:amount(goal.used),persistent:goal.mode==='persistent',verifyOnly:goal.verifyOnly===true,at:amount(last?.at)}
}
// Send a bounded slice. Redact the entire response first so the next page
// cannot reveal a continuation of a secret or split a Unicode surrogate.
function answerSlice(t,page=0,expected){
  const answer=safe((t.items||[]).filter(i=>i.kind==='text').map(i=>i.content).join('\n'),Number.MAX_SAFE_INTEGER)
  const size=4200,pages=Math.max(1,Math.ceil(answer.length/size))
  check(Number.isSafeInteger(page)&&page>=0&&page<pages)
  const marker=pages>1?digest([t.id,answer]):null
  if(expected!==undefined)check(marker&&expected===marker)
  const at=i=>i>0&&/[\uDC00-\uDFFF]/.test(answer.charAt(i))?i-1:i
  return {answer:answer.slice(at(page*size),at((page+1)*size)),
    ...(marker?{moreText:{marker,page,pages}}:{})}
}
// An explicit tap on Send with a visible provider can replace the legacy
// extra dialog. The route, live grants and revision must all still match.
const addressed=(a,choice)=>a.cloudConfirmed===true||
  (a.kind==='auto'||['turn.queue','turn.steer','turn.promote'].includes(a.op))&&!!choice&&
  a.sendWith?.provider===choice.provider&&a.sendWith?.model===choice.model&&a.sendWith?.effort===choice.effort
const ticket=(q,t)=>digest([t.id,q.callId,q.tool,q.summary,q.patch,t.access,t.model,...(q.tool==='Schedule'?[q.schedulePreview,t.phoneAccess,t.phoneTrusted]:[])])
const scheduleCard=(q,t,a)=>a.scheduleApproval===1&&q?.tool==='Schedule'&&!q.worker&&!q.linked&&!q.patch&&
  !t.workPermit&&!t.timer&&!t.goal&&!t.plan&&t.mode==='review'&&typeof q.schedulePreview==='string'&&
  q.schedulePreview.length>0&&safe(q.schedulePreview,6000)===q.schedulePreview
// Expose a short cause rather than forwarding model errors or private paths.
export function scheduleNote(row){
  if(typeof row.note==='string'){
    if(row.note==='上轮尚未完成，已跳过')return '上次运行还没完成，这次已跳过。'
    if(row.note==='应用离线或休眠，已跳过')return '电脑离线或休眠期间已跳过，没有补发。'
    if(row.note.startsWith('电脑时区已改变'))return '电脑时区已变化，计划已暂停。'
  }
  const last=row.history[0]
  if(last?.status!=='error')return ''
  const text=last.error||''
  if(text.startsWith('对话正在运行或有待发消息'))return '本对话当时有任务，已跳过。空闲后可以立即运行。'
  if(text.startsWith('手机配对、项目或模型授权'))return '连接或授权已变化，请重新核对。'
  if(text.startsWith('本机模型不支持工具调用'))return '本地模型没有工具能力，请检查模型设置。'
  if(text.startsWith('任务的思考档位'))return '原思考档位已不可用，请检查模型设置。'
  return '请查看本对话的运行详情，或检查电脑的模型和网络。'
}

export class TaskPort{
  constructor({store,jobs,ledger,root,device,control,start,valid,menu,unlock,recall,mode=store.prefs.mode,allowStandalone=false,trustedPhone=false}){
    this.draftMode=mode==='review'?'review':'read'
    Object.assign(this,{store,jobs,ledger,root,device,control,start,valid,menu,unlock,recall})
    this.standalone=allowStandalone===true
    this.project=digest(this.standalone?[ledger.id,root,'standalone']:[ledger.id,root])
    this.uploads=new PhoneUploads(jobs.runtime?.readPdf)
    this.trustedPhone=trustedPhone===true&&!!control
    this.clips=new PhoneClips()
    this.epoch=randomUUID()
    this.revoked=new Map()
    this.phone={chat:true,attachments:true,video:1,search:true,autoLookup:1,handoff:true,automatic:1}
  }
  // Make actions prepared before a lock or a permission change stale, even
  // when the same phone reconnects and the chat itself did not change.
  suspend(){
    if(this.lease?.row?.port===this)this.lease.end()
    this.epoch=randomUUID()
    this.revoked.clear()
    this.uploads.clear()
    this.reviews?.stopPort(this)
  }
  retire(thread,chat){
    if(this.lease?.row?.port===this&&this.lease.row.thread===thread)this.lease.end()
    this.revoked.set(thread,randomUUID())
    this.clips.forget(thread,chat)
  }
  allowed(id){
    const c=this.store.history.get(id)
    return !!c&&!!c.standalone===this.standalone&&c.project===this.root
  }
  // Optional tablet navigation. Only the active grant, no previews or paths.
  // Keep this projection out of turn revisions and approval payloads.
  neighbors(a,project){
    if(a.nearby!==true||this.standalone)return {}
    const list=[]
    for(const row of this.store.history.values()){
      if(row.archived||row.id===a.thread||!this.allowed(row.id))continue
      const at=amount(row.updated)
      if(list.length===8&&at<=list[7].at)continue
      let i=list.length
      while(i&&at>list[i-1].at)i--
      list.splice(i,0,{id:row.id,title:safe(row.title,80),at})
      if(list.length>8)list.pop()
    }
    return {nearby:{project:project.id,name:project.name,rows:list.map(({id,title})=>({id,title}))}}
  }
  draft(){
    // This virtual thread has no text, permissions, attachments or references
    // inherited from the conversation currently visible on the computer.
    const options={mode:this.draftMode}
    if(this.store.prefs.project===this.root&&this.store.prefs.mode==='read')options.mode='read'
    return {id:null,provider:null,project:this.root,standalone:this.standalone,options,turns:[]}
  }
  home(){
    // One reserved thread per authorized workspace, shared by the independent
    // workspaces in the "all conversations" view. An archive frees the slot.
    return pickHome(this.store.history.values(),c=>this.standalone?
      c.standalone&&(this.homeAllowed?.(c)??this.allowed(c.id)):this.allowed(c.id))
  }
  scope(){
    // Pair-scoped labels let both endpoints compare the grant without forwarding a hostname or path.
    return {host:this.hostCode||digest(['host',this.ledger.id,this.device]).slice(0,8),device:digest(this.device).slice(0,8),
      project:this.standalone?'独立对话':safe(this.store.prefs.projectTitles?.[this.root]?.title||path.basename(this.root),80),
      all:!!this.all,until:this.lease?.until||null}
  }
  revision(chat,menu){
    const last=chat.turns.at(-1),options=chat.options||last
    return digest([menu,scopeVersion(this.store,chat),this.trustedPhone,this.epoch,this.revoked.get(chat.id),chat.id,last.id,last.status,chat.archived,options.model,options.mode,options.access,options.effort,last.goal,chat.provider,options.localService,chat.paused,chat.followups?.map(x=>[x.id,x.device,x.text,x.route])])
  }
  pendingWork(thread,revision){
    if(!this.control||!this.trustedPhone||this.jobs.get(thread)||!this.allowed(thread))return false
    const chat=this.store.get(thread)
    return !!(chat?.turns?.length&&!chat.archived&&chat.id===thread&&chat.project===this.root&&
      !chat.followups?.length&&mobileMode(chat)==='review'&&this.revision(chat,this.menu?.(chat,false))===revision)
  }
  capabilities(chat){
    return {...this.phone,...(this.timers?{schedules:1}:{}),scope:this.scope(),home:!!chat.phoneHome,
      omitMemory:true,canHandoff:chat.turns.some(t=>t.status==='done'&&!t.timer&&!t.originProject),policy:phonePolicy(chat,this.trustedPhone,this.device),
      memory:this.store.prefs.autoNotes!==false,notes:phoneNotes(chat,this.store.prefs).length}
  }
  input(a,chat){
    if(a.permit!==undefined)check(a.op==='turn.start'&&!!this.lease)
    if(a.kind==='auto'){
      check(!a.handoff&&!a.searchConfirmed&&!a.resumeQueue&&a.lookup===undefined&&a.selection&&
        (a.carryText===undefined||typeof a.carryText==='boolean')&&a.permissionConfirmed===undefined)
      const fresh=a.phoneHome===true
      if(fresh)check(!chat.id&&a.op==='thread.start'&&!this.home())
      if(chat.id&&chat.phoneHome)check(this.home()?.id===chat.id)
      if(chat.id&&a.selection.provider!==chat.provider)check(!!chat.phoneHome)
      const policy=phonePolicy(chat,this.trustedPhone,this.device)
      const phoneAccess=a.permit?'ask':a.permission??(fresh&&this.trustedPhone&&policy.choices.includes('auto')?'auto':policy.current)
      check(policy.choices.includes(phoneAccess))
      const prior=chat.turns.at(-1)
      const context=prior?.companion===this.device?prior:undefined
      check(a.publicLookup===undefined||typeof a.publicLookup==='boolean')
      const route=automaticPhoneTurn(a.text,context,phoneAccess,{attachment:!!a.upload,permit:!!a.permit,lookup:a.publicLookup!==false})
      if(a.publicLookup===false)route.disableLookup=true
      const mediaInput=this.uploads.take(a)
      const workPermit=a.permit===undefined?undefined:this.lease.claim(this,chat,{...a,kind:'work'})
      return {...(a.omitMemory===true?{omitMemory:true}:{}),...route,phoneHome:fresh,
        phoneAccess,phoneTrusted:this.trustedPhone,carryText:a.carryText===true,
        mediaInput,...(workPermit?{workPermit}:{})}
    }
    const manual=a.kind==='search'
    check(a.kind===undefined||a.kind==='chat'||a.kind==='work'||manual)
    if(manual)check(a.searchConfirmed===true&&!a.upload&&typeof a.text==='string'&&a.text.trim().length<=200)
    const chatSearch=manual&&!localConversation(a.text)
    if(a.lookup!==undefined)check(a.lookup==='auto'&&a.kind==='chat'&&!a.upload&&!a.permit&&!a.resumeQueue&&!a.searchConfirmed)
    const {choices}=phonePolicy(chat,this.trustedPhone,this.device)
    const handoff=a.handoff===true
    if(handoff)check(chat.id&&a.selection&&chat.provider!==a.selection.provider&&a.op==='turn.start'&&!manual)
    const phoneAccess=a.permission??(choices.includes('ask')?'ask':'read')
    check(choices.includes(phoneAccess))
    if(phoneAccess==='auto'||phoneAccess==='assist')check(a.kind==='work'&&this.trustedPhone&&a.permissionConfirmed===true&&!handoff)
    const phoneHome=a.phoneHome===true
    if(phoneHome)check(!chat.id&&a.op==='thread.start'&&!this.home())
    const mediaInput=this.uploads.take(a)
    const workPermit=a.permit===undefined?undefined:this.lease.claim(this,chat,a)
    return {...(a.omitMemory===true?{omitMemory:true}:{}),phoneHome,chatOnly:manual||a.kind==='chat',chatSearch,handoff,mediaInput,phoneAccess,phoneTrusted:this.trustedPhone&&!handoff,
      ...(a.lookup==='auto'?{lookup:'auto'}:{}),
      ...(workPermit?{workPermit}:{})}
  }
  upload(a,revision,canStart){
    check(this.control&&a.revision===revision&&canStart)
    return a.op==='attachment.cancel'?this.uploads.cancel(a):this.uploads.add(a)
  }
  async submit(a,current=()=>true){
    // Vault access can yield. Revalidate the session, chat, capabilities and
    // submitted revision synchronously after it resolves, before any mutation.
    let unlocked
    if(['thread.start','turn.start'].includes(a.op)&&a.selection&&a.selection.provider!=='local'){
      check(this.control&&this.valid()&&a.v===1&&a.device===this.device&&addressed(a,a.selection)&&
        (this.standalone||this.store.prefs.projects.includes(this.root))&&a.project===this.project&&
        (a.op==='thread.start'?a.thread==null&&a.turn==null:this.allowed(a.thread)))
      const c=a.op==='thread.start'?this.draft():this.store.get(a.thread)
      check(c&&!c.archived&&this.menu&&permitted(this.menu(c,false),a.selection))
      unlocked=await this.unlock(a.selection.provider)
    }
    check(current())
    return this.handle(a,unlocked)
  }
  handle(a,unlocked){
    check(this.valid()&&a.v===1&&a.device===this.device&&(this.standalone||this.store.prefs.projects.includes(this.root)))
    check(a.omitMemory===undefined||typeof a.omitMemory==='boolean')
    const {store,jobs,root,ledger}=this
    const project={id:this.project,...(this.standalone?{name:'独立对话',standalone:true}:{name:safe(store.prefs.projectTitles?.[root]?.title||path.basename(root),80)})}
    if(a.op==='device.status')return {id:ledger.id,control:this.control,project}
    if(a.op==='project.list')return [project]
    if(a.op==='operation.status'){
      check(this.control&&a.project===this.project&&(a.thread==null||this.allowed(a.thread)))
      const result=ledger.status(this.device,a.id,this.project,a.thread)
      check(!result.thread||this.allowed(result.thread))
      return result
    }
    if(a.op==='events.subscribe'){
      check(Number.isSafeInteger(a.cursor)&&a.cursor>=0)
      return ledger.list(a.cursor,id=>this.allowed(id))
    }
    const uploading=['attachment.add','attachment.cancel'].includes(a.op)
    if(!['thread.start','turn.start'].includes(a.op))check(a.upload===undefined&&(!a.kind||uploading||a.op==='work.request'&&a.kind==='work'))
    if(a.resumeQueue!==undefined)check(a.op==='turn.start'&&typeof a.resumeQueue==='string'&&!!a.resumeQueue)
    const page=Number.isSafeInteger(a.page)&&a.page>=0?a.page:0
    if(a.op==='thread.list'){
      const {filter='all',query=''}=a
      check(['all','active','waiting','archive'].includes(filter)&&typeof query==='string'&&query.length<=80)
      const needle=query.trim().normalize('NFKC').toLowerCase()
      const counts={all:0,active:0,waiting:0,archive:0},rows=[]
      for(const c of store.history.values()){
        if(!this.allowed(c.id))continue
        const e=jobs.get(c.id),last=e?.chat?.turns?.at(-1),title=safe(c.title,100)
        if(needle&&!title.normalize('NFKC').toLowerCase().includes(needle))continue
        const active=!!e,archived=!!c.archived
        const state=outcome(last?.status||c.lastState,last?.goal?.state||c.goalState,c.accepted)
        const waiting=!!e?.job?.requests?.length
        const review=this.control&&!archived&&this.reviews?.badge?.(this,c.id)?.state
        const attention=['pick','preview','writing','unknown'].includes(review)
        const tags={all:true,active,waiting:waiting||attention||!archived&&state==='review',archive:archived}
        for(const key of Object.keys(tags))if(tags[key])counts[key]++
        if(tags[filter])rows.push({id:c.id,title,
          ...(this.control&&homeSlot(c)?{homeGroup:this.standalone?'standalone':this.project}:{}),
          ...(a.overview===true?{
            pulse:overviewFor(c,last),
            ...(this.control&&!archived&&last?.companion===this.device&&typeof last.id==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(last.id)?
              {stopTurn:last.id}:{})
          }:{}),...(attention?{review}:{}),lastPrompt:safe(last?.prompt||c.lastPrompt,120),archived,active,waiting,provider:safe(c.provider,40),
          model:safe(last?.model||c.lastModel,150),effort:safe(last?.effort||c.lastEffort,32),
          kind:(last?.chatOnly??c.lastChatOnly)?'chat':'work',
          updated:amount(c.updated),outcome:state,pinned:!!c.pinned})
      }
      rows.sort((a,b)=>(b.updated||0)-(a.updated||0))
      const home=this.control&&this.menu&&this.home()
      const phoneHome=!this.control||!this.menu?null:home?
        this.allowed(home.id)?{id:home.id,title:safe(home.title,100),project:this.project,phoneHome:true,provider:home.provider}:null:
        {id:'draft',fresh:true,title:'手机端',phoneHome:true}
      // Return only a heading from the filtered, already authorised rows.
      // The client will fetch a fresh, permission-checked history separately.
      let resumeRow
      if(this.control&&page===0&&!needle&&filter==='all'&&a.resumeAt?.project===this.project){
        const row=rows.find(r=>r.id===a.resumeAt.thread&&!r.archived)
        if(row)resumeRow={id:row.id,title:row.title,project:this.project,kind:row.kind,phoneHome:row.id===phoneHome?.id}
      }
      return {project,phoneHome,...(resumeRow?{resumeRow}:{}),control:this.control,canCreate:!!(this.control&&this.menu),automatic:1,counts,
        total:rows.length,rows:rows.slice(page*30,page*30+30)}
    }
    if(a.op==='thread.draft'||a.op==='thread.start'||uploading&&a.thread==null){
      check(a.project===this.project&&this.control&&this.menu&&a.thread==null&&a.turn==null)
      const draft=this.draft(),menu=this.menu(draft,false)
      const revision=digest(['create',this.device,this.project,draft.options.mode,menu,this.epoch])
      const canStart=menu.providers.length>0
      if(uploading)return this.upload(a,revision,canStart)
      if(a.op==='thread.draft')return {...this.neighbors(a,project),revision,canStart,provider:null,selection:menu.selection,
        computer:menu.computer,phone:this.capabilities(draft),kind:'work',
        providers:menu.providers,items:[],queue:[],turn:null,active:false,mode:draft.options.mode,
        reason:canStart?undefined:'授权连接已改变，请在电脑上核对后重新配对。'}
      return ledger.once(this.device,a.id,a,()=>{
        check(canStart&&a.revision===revision&&permitted(menu,a.selection))
        check(typeof a.text==='string'&&a.text.trim()&&a.text.length<=4000&&!hasSecret(a.text))
        check(a.selection.provider==='local'||(addressed(a,a.selection)&&unlocked?.provider===a.selection.provider))
        return this.start(draft,a.text.trim(),this.device,undefined,a.selection,unlocked,this.input(a,draft))
      })
    }
    check(a.project===this.project&&this.allowed(a.thread))
    const e=jobs.get(a.thread),chat=e?.chat||store.get(a.thread),last=chat?.turns.at(-1)
    check(last&&chat.project===root&&!!chat.standalone===this.standalone)
    if(a.op==='schedule.list'||a.op==='schedule.update'){
      check(this.timers&&!chat.archived)
      const rows=this.timers.rows.filter(r=>r.config.chat===chat.id&&r.config.project===root&&destinationMatches(chat,r.config))
      const display=r=>{
        const cfg=r.config,last=r.history[0],rights=timerRights(store.prefs,cfg,chat)
        const owner=cfg.remoteOwner===digest([this.device])
        const running=r.history.some(h=>h.status==='running')
        const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'本机时间'
        const reason=!this.control?'只读设备':!owner?'请在创建计划的设备或电脑上管理':
          cfg.phoneGrant&&!this.trustedPhone?'请在电脑核对文档授权':running?'请等本次执行结束':!r.next?'已结束，请在电脑重新安排':
          r.zone!==zone?'电脑时区已变，请在电脑确认':!this.scheduleAllowed?.(cfg,chat)?'请在电脑核对授权与模型':''
        const runReason=reason||(!cfg.phonePlan&&!cfg.weatherCity?'请在电脑核对该计划':
          e||chat.followups?.length?'本对话正忙，等队列处理完再运行':
          this.timers.busy?'电脑正在安排任务，请稍候刷新':
          r.enabled&&r.next-Date.now()<=60000?'即将按时执行，无需重复运行':'')
        return {id:r.id,title:safe(r.title,56),summary:safe(r.prompt,240),zone:r.zone,
          time:r.next?new Date(r.next).toLocaleString('sv-SE').slice(0,16):'',rule:r.rule,
          enabled:r.enabled,running,manage:!reason,reason,canRun:!runReason,runReason,model:safe(cfg.model,90),
          access:({write:'普通文档自动写入',ask:'逐项确认',read:'只读',weather:'仅查询天气',blocked:'不可用'})[rights.effective],
          last:({running:'运行中',done:'已完成',error:'失败',stopped:'已停止'})[last?.status],note:scheduleNote(r),
          stamp:digest([this.epoch,this.revoked.get(chat.id),this.device,r,rights,reason])}
      }
      if(a.op==='schedule.list'){
        const offset=a.offset??0
        check(Number.isSafeInteger(offset)&&offset>=0&&offset<120)
        return {offset,total:rows.length,rows:rows.slice(offset,offset+5).map(display)}
      }
      check(this.control)
      return ledger.once(this.device,a.id,a,()=>{
        const r=rows.find(row=>row.id===a.plan)
        check(r&&this.valid())
        const info=display(r)
        check(info.manage&&info.stamp===a.stamp)
        if(a.action==='run'){
          check(info.canRun&&this.valid()&&this.scheduleAllowed?.(r.config,chat))
          this.timers.startNow(r.id).catch(()=>this.timers.emit({type:'queue-error'}))
        }else if(a.action==='edit'){
          check(typeof a.title==='string'&&a.title.trim()&&safe(a.title,56)===a.title&&!/[\x00-\x1f\u202a-\u202e]/.test(a.title))
          check(typeof a.time==='string'&&/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(a.time))
          const time=new Date(a.time.replace(' ','T'))
          check(Number.isFinite(+time)&&time.toLocaleString('sv-SE').slice(0,16)===a.time)
          this.timers.create({id:r.id,title:a.title,prompt:r.prompt,rule:a.rule,time:+time},r.config)
        }else{
          check(a.action===(r.enabled?'pause':'resume'))
          this.timers.change(r.id,'toggle')
        }
        return {thread:chat.id}
      })
    }
    if(a.op==='video.read')return this.clips.read(this,chat,a)
    if(['intent.view','intent.preview','intent.accept','intent.cancel'].includes(a.op)){
      check(this.reviews&&this.control&&!chat.archived)
      return this.reviews.remote(this,a)
    }
    const options=chat.options||last
    const menu=this.menu?.(chat,!!e)
    const queue=queueState(this,chat,e,menu)
    const revision=this.revision(chat,menu)
    const mine=last.companion===this.device
    const canStart=this.control&&!chat.archived&&(menu?menu.providers.length>0:chat.provider==='local')&&!e&&(!chat.followups?.length||chat.followups.every(row=>row.device===this.device))
    if(uploading)return this.upload(a,revision,canStart)
    // Resuming is a new, read-only turn. Never copy a draft, attachment, approval
    // or automatic continuation allowance into a phone operation.
    const goal=last.goal
    const resume=canStart&&!queue.queuePaused&&chat.provider==='local'&&(!menu||menu.selection?.provider==='local')&&goal?.state==='paused'&&
      typeof goal.id==='string'&&goal.id.trim()&&amount(goal.used)!==undefined&&goal.steps?.length&&
      ['done','stopped','error'].includes(last.status)&&!last.workers?.length&&
      !(last.items||[]).some(i=>i.kind==='tool'&&(!i.done||i.failed||i.denied||
        !['Read','Glob','Grep','GoalStatus','TextStats','JsonCheck'].includes(i.tool)))?
      {id:goal.id,text:safe(goal.text,400),step:safe(goal.steps.at(-1).evidence,300)}:null
    const shared=()=>{
      if(!this.control||!this.trustedPhone||chat.archived||!e||!this.computer)return
      const peer=this.windowPeer?.()
      const p=this.computer.sharedProgress(peer,chat.id,last.id)
      if(!p)return
      // Bind cancellation to the control grant, not to unrelated queue or goal progress.
      const ticket=digest([this.device,this.epoch,chat.id,last.id,p.lease,
        this.revoked.get(chat.id),scopeVersion(this.store,chat),menu])
      return {peer,p,ticket,reminder:p.phase==='waiting'&&!p.reminded?digest([ticket,p.revision]):undefined}
    }
    if(a.op==='thread.history'){
      const phone=this.capabilities(chat)
      const share=shared()
      if(share)phone.coDrive={phase:share.p.phase,guide:share.p.guide,expires:share.p.expires,ticket:share.ticket,reminder:share.reminder}
      if(this.reviews&&this.control){
        phone.review=this.reviews.badge(this,chat.id)
        if(!phone.review)phone.reviewEnd=this.reviews.ended?.(this,chat.id)
      }
      if(this.lease&&this.control)phone.work=this.lease.describe(this,chat)
      phone.policy.running=e&&mine&&!queue.stopping?(
        last.chatOnly||last.mode==='read'||last.phoneAccess==='read'||mobileMode(chat)==='read'?'read':
        last.phoneTrusted&&phone.policy.choices.includes(last.phoneAccess)?last.phoneAccess:'ask'):null
      const end=Math.max(0,chat.turns.length-page*4)
      const items=chat.turns.slice(Math.max(end-4,0),end).map(presentedTurn).map(t=>({
        id:t.id,...(omitNotes(t)?{omitMemory:true}:{}),state:t.status,execution:runSummary(t),model:safe(t.model),effort:safe(t.effort),prompt:safe(t.prompt,4000),
        ...(t.prompt&&t.prompt===safe(t.prompt,4000)&&!t.timer&&!t.transferred&&!t.borrowed?{reusable:true}:{}),
        ...(t.companion&&t.mode==='review'&&!t.chatOnly?
          {writeScope:t.workPermit?'once':t.phoneTrusted&&['auto','assist'].includes(t.phoneAccess)?t.phoneAccess:'ask'}:{}),
        kind:t.chatOnly?'chat':'work',mode:!t.chatOnly&&t.mode==='review'?'review':'read',
        attachments:(t.media||[]).slice(0,16).map(m=>({name:safe(m.name,96),kind:m.kind==='image'?'image':m.kind==='binary'?'binary':'text',
          ...(m.kind==='binary'?{video:this.clips.describe(this,chat,t,m)}:{}),
          ...(m.pdfScope?{pdfScope:safe(m.pdfScope,128)}:{})})),
        receipt:receipt(t,t.sourceProvider||chat.provider),outcome:outcome(t.status,t.goal?.state,t.accepted),
        goal:goalCard(t.goal),at:amount(t.at),workMap:workMap(t,{limit:16}),
        ...answerSlice(t),
        error:safe(t.error,250),workers:(t.workers||[]).slice(-10).map(w=>[safe(w.name,30),w.status]),
        tools:(t.items||[]).filter(i=>i.kind==='tool').slice(-12).map(i=>[safe(i.tool,40),i.denied?'拒绝':unconfirmedTool(i)?'待核对':i.failed?'失败':i.done?'完成':t.end?'已中断':'进行中']),
        files:(t.artifacts||[]).slice(-8).map((x,i)=>({i:t.artifacts.length-Math.min(8,t.artifacts.length)+i,name:safe(path.basename(x.file),80),verified:x.verified,
          ...(x.verified&&/^[a-f0-9]{64}$/.test(x.sha256)?{sha256:x.sha256,bytes:x.bytes}:{})}))
      }))
      const q=e?.job?.requests?.[0]
      const approval=this.control&&mine&&!queue.stopping&&!last.chatOnly&&options.mode!=='read'&&last.mode!=='read'?
        scheduleCard(q,last,a)?{call:q.callId,token:ticket(q,last),schedule:true,file:'本对话 · 定时任务',after:q.schedulePreview}:
        writable(q)?{call:q.callId,token:ticket(q,last),file:safe(q.summary),before:q.patch.before,after:q.patch.after,
          remember:this.trustedPhone&&mayRemember(chat,last,q)}:null:null
      const reason=!this.control?'仅可查看，请在电脑配对时勾选可用连接。':chat.archived?'已归档的对话仅可查看。':
        !e&&!canStart&&chat.followups?.some(row=>row.device!==this.device)?'请先在电脑处理其他设备的排队消息。':!e&&!canStart?'没有可用的授权连接，请在电脑上验证模型或重新配对。':undefined
      return {items,revision,resume,provider:routeOf(chat),...(menu?{providers:menu.providers,selection:menu.selection,desktopSelection:menu.desktopSelection,computer:menu.computer,reason}:{}),more:end>4,active:!!e,canStart,mine,turn:last.id,waiting:!!q,approval,
        ...this.neighbors(a,project),...queue,phone,
        kind:last.chatOnly?'chat':'work',mode:mobileMode(chat),searching:!!(e&&last.chatSearch),
        queue:queue.queueItems.slice(0,6).map(x=>safe(x.text,120))}
    }
    if(a.op==='turn.answer'){
      const target=chat.turns.find(t=>t.id===a.turn)
      check(target&&typeof a.marker==='string')
      return answerSlice(target,a.page,a.marker)
    }
    if(a.op==='artifact.preview'){
      const entry=presentedTurn(chat.turns.find(t=>t.id===a.turn))?.artifacts?.[a.index]
      check(entry?.verified&&/\.(txt|md|csv|tsv|rst)$/i.test(entry.file))
      const file=inside(root,entry.file)
      check(fs.statSync(file).size<=128*1024)
      const txt=fs.readFileSync(file,'utf8')
      check(entry.hash===digest(txt)&&!hasSecret(txt))
      return {text:safe(txt,12000)}
    }
    check(this.control&&!chat.archived)
    return ledger.once(this.device,a.id,a,()=>{
      if(a.op==='work.revoke'){
        check(this.lease&&typeof a.permit==='string')
        this.lease.revoke(a.permit,this,chat.id)
        return
      }
      check(a.turn===last.id)
      // A stop must match the live scoped ticket below even when the thread advances.
      if(a.op==='window.stop')check(typeof a.revision==='string'&&/^[0-9a-f]{64}$/.test(a.revision))
      else if(a.op!=='turn.interrupt')check(a.revision===revision)
      if(a.op==='window.stop'||a.op==='window.remind'){
        const share=shared()
        check(share&&a.ticket===share.ticket)
        if(a.op==='window.remind')check(share.reminder&&a.reminder===share.reminder)
        this.computer.phoneRequest(share.peer,chat.id,last.id,share.p.lease,a.op==='window.stop'?'stop':'remind')
        return
      }
      if(a.op==='work.request'){
        check(canStart&&this.lease&&a.permit===undefined&&!chat.followups?.length)
        this.lease.request(this,chat,menu,a)
        return
      }
      if(a.op==='turn.interrupt'){check(e&&mine);jobs.stop(chat.id);return}
      if(a.op==='turn.promote'||a.op==='turn.recall'){
        check(!a.selection&&!a.handoff&&!a.permission&&a.text===undefined&&typeof a.queueId==='string')
        const item=queue.queueItems.find(i=>i.id===a.queueId)
        const original=chat.followups?.find(i=>i.id===a.queueId)
        if(a.op==='turn.recall'){
          check(item?.canRecall&&typeof a.draftRevision==='string')
          this.recall(chat,original,a.draftRevision)
        }else{
          check(item?.canPromote&&(routeOf(chat)==='local'||addressed(a,menu?.selection)))
          jobs.followBound(chat.id,last.id,'promote',original.text,original.id,undefined,this.device)
        }
        return
      }
      if(a.op==='approval.respond'){
        check(e&&mine&&!queue.stopping&&!last.chatOnly&&options.mode!=='read'&&typeof a.yes==='boolean')
        const {question:q}=jobs.activeRequest(chat.id,last.id,a.call)
        if(q.tool==='Schedule')check(!chat.archived&&e.job.requests[0]===q)
        check(last.mode!=='read'&&(writable(q)||scheduleCard(q,last,a)&&!a.remember)&&ticket(q,last)===a.token)
        if(a.remember===true){
          check(this.trustedPhone&&a.yes===true&&mayRemember(chat,last,q))
          jobs.allowPhoneFile(chat,last,q)
        }
        jobs.permission(chat.id,last.id,a.call,a.yes)
        return
      }
      if(a.op==='goal.resume'){
        check(resume&&a.goal===goal.id)
        this.start(chat,'继续核对上次目标（仅查看，禁止写入）：'+goal.text+'\n上次进度：'+goal.steps.at(-1).evidence,this.device,goal,menu?.selection)
        return
      }
      if(a.resumeQueue!==undefined){
        const first=chat.followups?.[0],sel=queue.queueSelection
        check(a.op==='turn.start'&&canStart&&queue.canResumeQueue&&a.resumeQueue===first.id&&
          a.text===undefined&&!a.handoff&&!a.upload&&a.kind===queue.queueKind&&permitted(menu,a.selection)&&
          a.selection.provider===sel.provider&&a.selection.model===sel.model&&a.selection.effort===sel.effort&&
          (sel.provider==='local'||addressed(a,sel)&&unlocked?.provider===sel.provider))
        // Only the saved row may supply text, lookup consent and provider.
        // Resuming an old queue cannot grant it today's wider permissions.
        const automatic=first.route.kind==='auto'
        if(automatic)check(!a.permit&&!a.phoneHome&&!a.carryText&&
          (a.permission===first.route.permission||a.permission==='read'||a.permission==='ask'&&['assist','auto'].includes(first.route.permission)))
        const input=this.input(automatic?{...a,resumeQueue:undefined,text:first.text,
          publicLookup:first.route.publicLookup===true}:a,chat)
        return this.start(chat,first.text,this.device,undefined,sel,unlocked,{...input,resumeQueue:first.id})
      }
      check(typeof a.text==='string'&&a.text.trim()&&a.text.length<=4000&&!hasSecret(a.text))
      if(['turn.queue','turn.steer'].includes(a.op)){
        check((a.op==='turn.queue'?queue.canQueue:queue.canSteer)&&e&&mine&&!a.selection&&!a.handoff&&!a.permission&&!a.searchConfirmed)
        if(menu)check(menu.selection?.model===last.model&&menu.selection.effort===last.effort&&
          (routeOf(chat)==='local'||addressed(a,menu.selection)))
        if(a.lookup!==undefined)check(a.lookup==='auto'&&a.op==='turn.queue'&&last.chatOnly&&!a.upload)
        jobs.followBound(chat.id,last.id,a.op==='turn.queue'?'queue':'insert',a.text,undefined,undefined,this.device,a.omitMemory===true,a.lookup)
        return
      }
      check(canStart&&a.op==='turn.start')
      const choice=a.selection===undefined?menu?.selection:a.selection
      if(menu)check(permitted(menu,choice)&&(choice.provider==='local'||(addressed(a,choice)&&unlocked?.provider===choice.provider)))
      else check(!a.selection)
      const input=this.input(a,chat)
      try{return this.start(chat,a.text.trim(),this.device,undefined,choice,unlocked,input)}
      catch(e){if(input.workPermit)this.lease.end();throw e}
    })
  }
}
