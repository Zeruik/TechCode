import {routeOf,executionView} from './phone-continuity.mjs'
import {omitNotes,requestsPrivacy} from './turn-privacy.mjs'
import {phoneIdentity,mayRemember,phoneNotes,holdInserts} from './phone-policy.mjs'
import {updateNotes,effectiveNotes} from './rolling-memory.mjs'
import {digest} from './task-ledger.mjs'
import {finishGoal} from './goals.mjs'
import {recordGoalFiles} from './goal-receipts.mjs'
import {prepareWrite} from './write-evidence.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {atStart} from './expression.mjs'
import {runAgent} from './framework.mjs'
import {pluginEvidence,pluginRuntime} from './mcp-host.mjs'
import {Slots} from './slots.mjs'
import {redact,hasSecret} from './providers.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {inside} from './paths.mjs'
import {grantKey,rememberGrant} from './grants.mjs'
import {approvedPatch} from './word-review.mjs'
import {fullConsent,timerMayWrite} from './full-consent.mjs'
import {sensitive} from './extensions.mjs'
import {editorContext} from './editor.mjs'
import {editorHint} from './context.mjs'
import {createRun,advanceRun,startRun,mayCommit,replayRun,uncertainEffect,mayAffect,markStorageFailure} from './run-state.mjs'
import {reviewMessage} from './run-projection.mjs'

// An adapter can yield no visible follow-up after an approved document was written.
// Keep the incomplete-turn status, but distinguish the file from the missing reply.
const officeFileExists=(project,item)=>{
  if(item.kind!=='tool'||item.tool!=='CreateOffice'||!item.done||item.failed||!item.patch||!/\.(?:docx|xlsx|pptx)$/i.test(item.summary||''))return false
  try{return fs.statSync(inside(project,item.summary)).isFile()}catch{return false}
}

const writtenTextMatches=(project,item)=>{
  if(item.kind!=='tool'||!['Write','Edit'].includes(item.tool)||!item.done||item.failed||
    typeof item.patch?.after!=='string')return false
  try{
    const file=inside(project,item.summary),stat=fs.statSync(file)
    return stat.isFile()&&stat.size<=700000&&stat.size===Buffer.byteLength(item.patch.after)&&
      fs.readFileSync(file,'utf8')===item.patch.after
  }catch{return false}
}

function saveFailed(store,chat){
  markStorageFailure(chat)
  const t=chat.turns.at(-1)
  store.uncommitted?.set(chat.id,{turn:t.id,end:t.end})
}

function holdUnconfirmed(chat,t){
  chat.paused=true
  t.runNeedsReview=true
  if(t.status!=='stopped'){
    t.status='error'
    t.error=reviewMessage
  }
  if(t.goal){t.goal.state='paused';t.goal.reason='uncertain'}
}

export class Jobs{
  constructor(store,send,request){
    this.store=store;this.send=send;this.request=request
    this.pending=new Map()
    this.controls=new Map()
  }
  get running(){return Boolean(this.controller)}
  get requests(){return Array.from(this.pending.values(),x=>x.question)}
  stop(){
    if(this.controller&&!this.controller.signal.aborted){
      const t=this.chat.turns.at(-1)
      advanceRun(t,'stop','cancel')
    }
    this.controller?.abort()
    this.deny()
    if(this.chat)try{this.store.save(this.chat)}catch{} // The final flush reports disk errors.
  }
  deny(){for(const {answer} of this.pending.values())answer(false)}
  launch(chat,key,attachments={},agent=runAgent){
    this.chat=chat
    this.controller=new AbortController()
    const controller=this.controller,t=chat.turns.at(-1)
    if(!t.execution)createRun(t)
    const lease=startRun(t)
    if(!lease){
      // A broken queue head must not occupy a scheduler slot forever.
      holdUnconfirmed(chat,t)
      t.end=Date.now()
      this.controller=null
      this.chat=null
      this.done=Promise.resolve()
      try{this.store.save(chat)}catch{saveFailed(this.store,chat)}
      this.send({type:'turn',chatId:chat.id,turn:t,pending:[]})
      return
    }
    const current=()=>this.controller===controller&&!controller.signal.aborted&&chat.turns.at(-1)===t&&mayCommit(t,lease)
    const live=attachments.phoneLive
    const checkDevice=()=>{
      controller.signal.throwIfAborted()
      if(!current())throw new DOMException('The operation was aborted','AbortError')
      if(live&&!live()){
        this.stop()
        controller.signal.throwIfAborted()
      }
    }
    // A request can wait for a model slot or retry after the initial dispatch.
    const request=live?(...args)=>{checkDevice();return (this.request||fetch)(...args)}:this.request
    let timer, checkpointTimer, nextWorkers
    const checkpointVisible=()=>{
      if(checkpointTimer)return
      checkpointTimer=setTimeout(()=>{
        checkpointTimer=null
        if(t.status==='running'&&!controller.signal.aborted){
          try{this.store.save(chat)}catch{} // A later chunk or final save can retry.
        }
      },1200)
    }
    const flush=()=>{
      clearTimeout(timer)
      timer=null
      this.send({type:'turn',chatId:chat.id,turn:t,compression:chat.compression,pending:this.requests})
    }
    const find=id=>t.items.find(x=>x.kind==='tool'&&x.id===id)
    const child=e=>e.round&&t.workers?.find(w=>w.round===e.round)
    const emit=e=>{
      if(!current())return
      if(e.type==='session'){chat.session=e.session;this.store.save(chat)}
      else if(e.type==='goalCheckpoint'&&t.goal){this.store.save(chat)}
      else if(e.type==='text'){
        let item=t.items.at(-1)
        if(item?.kind!=='text'||item?.id!==e.part){
          item={kind:'text',id:e.part,content:''}
          t.items.push(item)
        }
        item.content=redact(item.content+e.delta)
        checkpointVisible()
      }else if(e.type==='context'&&!e.worker){
        const {summary,...info}=e.info
        t.context={...t.context,...info,reduced:(t.context?.reduced||0)+(info.reduced||0)}
        if(info.used!=null){
          // The next request has its own usage. Never display an older response as its measurement.
          delete t.context.actual
          delete t.context.output
          if(info.reduced)t.context.toolCut={before:info.before,after:info.used}
        }
        if(e.compression!==undefined&&chat.compression!==e.compression){
          chat.compression=e.compression
          this.store.save(chat)
        }
      }
      else if(e.type==='wordProgress'&&!e.worker)t.wordProgress=e.wordProgress
      else if(e.type==='studioProgress'&&!e.worker)t.studioProgress={stage:e.stage,total:e.total,index:e.index}
      else if(e.type==='studioQuestion'&&!e.worker&&!t.companion&&!t.timer)t.studioQuestion=true
      else if(e.type==='intentDraft'&&!e.worker){
        t.intentDraft=true
        if(e.needsSource)t.intentSourceMissing=true
      }
      else if(e.type==='awaitCity'&&t.companion&&t.chatOnly&&t.lookup==='auto')t.awaitCity=true
      else if(e.type==='lookupSelected'&&t.companion&&t.chatOnly&&t.lookup==='auto')t.chatSearch=true
      else if(e.type==='lead')t.lead=e.person
      else if(e.type==='loadedSkill'){(t.usedSkills??=[]).push(e.ref);this.store.save(chat)}
      else if(e.type==='delegating')t.delegating=e.value
      else if(e.type==='usage'){
        attachments.record?.(e)
        if(!e.worker){
          t.requests=(t.requests||0)+1
          if(e.reported){
            t.reported??=[]
            if(t.reported.length<4&&!t.reported.includes(e.reported))t.reported.push(e.reported)
          }
        }
        t.tokens??={input:0,output:0}
        t.tokens.input+=Number(e.input)||0;t.tokens.output+=Number(e.output)||0
        if(!e.worker&&e.input>0)t.context={...t.context,actual:e.input,output:e.output||0}
      }
      else if(e.type==='worker'){
        t.workers??=[]
        const index=t.workers.findIndex(w=>w.name===e.worker.name)
        let w=t.workers[index]
        if(!w||w.round!==e.worker.round){
          const {past=[],...old}=w||{}
          if(w)past.push(old)
          w={start:Date.now(),past,trace:[],steps:0,chars:0}
          t.workers[index<0?t.workers.length:index]=w
        }
        Object.assign(w,e.worker)
        if(w.status==='running')w.runAt??=Date.now()
        if(['done','stopped','error'].includes(w.status)){
          w.end=Date.now()
          for(const item of t.items)if(item.round===w.round&&!item.end)item.end=w.end
        }
        this.store.save(chat)
        this.changed=true
      }
      else if(e.type==='workerStep'){
        const w=child(e)
        if(w)w.steps++
      }
      else if(e.type==='workerText'){
        const w=child(e)
        if(!w)return
        // Store visible text only, apart from parent output. Never record private reasoning.
        const room=64000-w.chars
        if(e.delta.length>room)w.truncated=true
        if(room<=0)return
        if(w.trace.at(-1)?.id!==e.part)w.trace.push({kind:'text',id:e.part,start:Date.now(),content:''})
        const message=w.trace.at(-1),delta=e.delta.slice(0,room)
        w.chars+=delta.length
        message.content=redact(message.content+delta)
      }
      else if(e.type==='workerMemory'){
        // Wait for the last steering message before promoting role history.
        // Private inserts may arrive even after worker output.
        if(!omitNotes(t)&&Array.isArray(e.workers)&&e.workers.length)nextWorkers=e.workers.slice(0,10)
      }
      else if(e.type==='automatic')Object.assign(find(e.callId),{patch:e.patch,automatic:true,assisted:!!e.assisted})
      else if(e.type==='tool'){
        t.items.push({kind:'tool',id:e.callId,worker:e.worker,round:e.round,start:Date.now(),tool:e.tool,summary:e.summary})
        if(e.round)child(e)?.trace.push({kind:'tool',id:e.callId})
        if(mayAffect(e.tool))this.store.save(chat)
      }
      else if(e.type==='writeIntent'){
        const item=find(e.callId)
        const intent=prepareWrite(chat.project,t,item,e.name,e.after)
        if(intent){
          item.writeIntent=intent
          this.store.save(chat)
        }
      }
      else if(e.type==='desktopUncertain'){
        const item=find(e.callId)
        if(item?.tool==='Computer'&&!item.done)item.unconfirmed=true
      }
      else if(e.type==='toolResult'){
        const item=find(e.callId)
        if(item){
          if(e.office&&(t.goal||(!e.failed&&(e.verifiedParagraphs||e.verifiedSlides))))item.office=e.office
          if(!e.failed&&e.verifiedSlides)item.verifiedSlides=e.verifiedSlides
          if(!e.failed&&e.video)item.video=e.video
          if(!e.failed&&e.verifiedParagraphs)item.verifiedParagraphs=e.verifiedParagraphs
          if(!e.failed&&e.wordProgress&&!item.worker)t.wordProgress=e.wordProgress
          if(e.unconfirmed&&item.tool?.startsWith('mcp__'))item.unconfirmed=true
          item.failed=e.failed;item.done=true;item.end=Date.now()
          if(!e.failed&&t.chatSearch&&item.tool==='Search'&&['Open-Meteo','Open-Meteo + Bing'].includes(e.directSource))
            item.directSource=e.directSource
          item.text=!e.failed&&item.tool==='Write'?'文件已写入。':
            !e.failed&&item.tool==='Edit'?'文件已修改。':
            e.text==='No files found'?'未找到匹配文件。':e.text
          // The model may disconnect on the next request, after the tool
          // succeeded. Keep its verified receipt even in an interrupted turn.
          if(!e.failed&&item.mcpTask?.status==='completed'&&item.mcpTask.receipt)
            Object.assign(item.mcpTask,{checked:true,checkedAt:item.end,preview:digest(item.text)})
        }
        this.store.save(chat)
      }
      if(!timer)timer=setTimeout(flush,60)
    }
    const ask=(question,signal)=>new Promise(resolve=>{
      const id=question.callId
      if(!current()||!id||signal.aborted||this.pending.has(id))return resolve(false)
      if(t.companion&&attachments.phoneApproval?.(question)){
        const item=find(id)
        if(item)Object.assign(item,{granted:true,automatic:true,assisted:t.phoneAccess==='assist',patch:approvedPatch(question.patch)})
        return resolve(true)
      }
      const hash=t.companion?null:grantKey(chat,t,question)
      if(hash&&chat.options?.mode==='review'&&chat.options.model===t.model&&chat.grants?.some(g=>g.hash===hash)){
        const item=find(id)
        if(item)Object.assign(item,{granted:true,patch:question.patch})
        return resolve(true)
      }
      question.rememberable=!!hash
      const cancel=()=>answer(false)
      let deadline
      const answer=accepted=>{
        if(this.pending.get(id)!==pending)return
        if(!current())accepted=false
        clearTimeout(deadline)
        this.pending.delete(id)
        if(!this.pending.size&&current()&&!advanceRun(t,'resume','review')){
          holdUnconfirmed(chat,t)
          accepted=false
        }
        signal.removeEventListener('abort',cancel)
        const item=find(id)
        if(item){
          item.denied=!accepted
          if(accepted&&question.patch)item.patch=approvedPatch(question.patch)
        }
        flush()
        resolve(accepted)
      }
      const pending={answer,question,valid:()=>{
        if(!current()||signal.aborted)return false
        try{return replayRun(t.execution).phase==='waiting'}catch{return false}
      }}
      if(!this.pending.size&&!advanceRun(t,'wait','review')){
        holdUnconfirmed(chat,t)
        return resolve(false)
      }
      this.pending.set(id,pending)
      const awaiting=find(id)
      if(awaiting)awaiting.askedAt=Date.now()
      if(question.tool==='AskUser'){
        const arm=()=>{
          if(question.until)deadline=setTimeout(()=>answer({choice:0,auto:true}),Math.max(0,question.until-Date.now()))
        }
        pending.compose=editing=>{
          if(editing===!!question.editing)return
          question.editing=editing
          if(editing&&question.until){
            clearTimeout(deadline)
            question.remaining=Math.max(0,question.until-Date.now())
            question.until=null
          }else if(!editing&&question.remaining!=null){
            question.until=Date.now()+question.remaining
            delete question.remaining
            arm()
          }
          flush()
        }
        arm()
      }
      signal.addEventListener('abort',cancel,{once:true})
      flush()
    })
    t.status='running'
    t.start=Date.now()
    this.done=Promise.resolve().then(()=>{
      checkDevice()
      inside(chat.project,'.')
      this.store.save(chat)
      const pending=()=>t.inserts?.filter(i=>!i.used)||[]
      return agent({...chat,chatId:chat.id,...t,...attachments,enableWordSections:true,workerMemory:chat.workers||[],...executionView(chat),controller,key,emit,ask,request,controls:this.controls,
        pluginTasks:pluginRuntime(this.store,chat,t,current,attachments),
        pluginEvidence:()=>current()&&pluginEvidence(this.store,chat,t,attachments),
        phoneLive:live&&(()=>current()&&live()),
        canRemember:()=>current()&&!omitNotes(t),
        priorPdf:(turn,item)=>this.store.mediaPreview(chat.id,turn,item),
        hasInserts:()=>pending().length>0,steer:()=>{
          const active=pending()
          active.forEach(x=>x.used=true)
          return active.map(x=>'用户补充指令\n'+editorHint(x.editor)+x.text).join('\n')
        }})
    })
      .then(({session,suggestion})=>{
        checkDevice()
        if(this.pending.size||!advanceRun(t,'verify','result'))throw Error('操作尚未确认，请核对任务状态。')
        chat.session=session
        t.status='done'
        if(!omitNotes(t)&&suggestion)t.suggestion=suggestion
      })
      .catch(e=>{
        t.status=controller.signal.aborted?'stopped':'error'
        if(t.status!=='error')return
        t.error=e.message
        const replyMissing=/^(?:模型未返回可显示的内容|模型响应不完整或工具参数无效|本地模型的回复流中断|OpenAI 的回复流中断|回复未完成，没有执行工具)/u.test(e.message)
        if(replyMissing&&t.items.some(item=>officeFileExists(chat.project,item)))
          t.error='文档已生成，但模型没有给出后续回复。请先打开成品核对，再继续未完成的工作。'
        else if(replyMissing&&t.items.some(item=>writtenTextMatches(chat.project,item)))
          t.error='已核实有文件写入，但模型未给出收尾回复。请先核对已写入的文件，再继续未完成的步骤，不要重复执行写入。'
      })
      .finally(()=>{
        clearTimeout(checkpointTimer)
        this.deny()
        if(controller.signal.aborted)t.status='stopped'
        const pendingEffect=uncertainEffect(t)
        if(pendingEffect){
          t.runNeedsReview=true
          if(t.status==='done'){
            t.status='error'
            t.error='部分操作没有收到回执，请先核对结果。'
          }
        }
        const writes=new Map()
        for(const i of t.items)if(i.done&&!i.failed&&i.patch&&typeof i.summary==='string'&&
          ['Write','Edit'].includes(i.tool)&&typeof i.patch.after==='string'&&!path.isAbsolute(i.summary)&&!i.summary.includes(' · '))
          writes.set(i.summary,i)
        if(writes.size){
          t.artifacts=[...writes.values()].map(i=>{
            const verified=writtenTextMatches(chat.project,i)
            const extra=verified?{sha256:createHash('sha256').update(i.patch.after).digest('hex'),bytes:Buffer.byteLength(i.patch.after)}:{}
            return {file:i.summary,callId:i.id,hash:digest(i.patch.after),verified,...extra}
          })
          if(t.status==='done'&&t.artifacts.some(x=>!x.verified)){
            t.status='error';t.error='部分写入的文件已变化或无法读回，请核对结果后再继续。'
          }
        }
        t.delegating=false
        t.end=Date.now()
        // This readback can demote a completed model response to a failed
        // turn when a checkpoint changed. Decide the terminal event afterwards.
        recordGoalFiles(chat.project,t)
        const state=t.status==='stopped'?'cancelled':t.status==='done'?'pass':'fail'
        const proof=t.artifacts?.filter(r=>r.verified).map(r=>r.sha256)
        if(!advanceRun(t,state,pendingEffect?'pending-effect':state==='pass'?'verified':state==='fail'?'error':'cancel',t.end,proof?.length?digest(proof):undefined))
          holdUnconfirmed(chat,t)
        finishGoal(t)
        holdInserts(chat,t)
        if((pendingEffect||t.goal?.state==='paused')&&chat.followups?.length)chat.paused=true
        // Persist the hold with this terminal turn. A separate write could
        // leave a mobile queue runnable across a crash after a failed job.
        if(t.companion&&chat.followups?.length&&(t.status!=='done'||chat.followups[0].device!==t.companion))
          chat.paused=true
        for(const w of t.workers||[])if(['running','queued','approval'].includes(w.status)){w.status='stopped';w.end=t.end}
        for(const item of t.items)if(item.kind==='tool')item.end??=t.end
        if(!omitNotes(t)&&nextWorkers)chat.workers=nextWorkers
        try{updateNotes(chat,t,this.store.prefs);this.store.save(chat)}catch{saveFailed(this.store,chat)}
        this.controller=null
        this.chat=null
        flush()
      })
    flush()
  }
}

const overlaps=(a,b)=>{
  const x=path.resolve(a).toLowerCase()+path.sep,y=path.resolve(b).toLowerCase()+path.sep
  return x.startsWith(y)||y.startsWith(x)
}
// Two tasks that may write into overlapping roots must serialize. A read-only
// task can run alongside them; it never changes the files the writer sees.
const conflict=(a,b)=>a.roots.some(x=>b.roots.some(y=>overlaps(x,y)))&&a.mode!=='read'&&b.mode!=='read'

export class Scheduler{
  constructor(store,send,request,agent=runAgent){
    this.store=store;this.send=send;this.request=request;this.agent=agent
    this.entries=new Map()
    this.phoneFiles=new Map()
    this.workerSlots=new Slots(()=>this.store.prefs.agentLimit??10)
    this.slots=new Slots(()=>this.store.prefs.parallel,used=>this.send({type:'capacity',used}))
    store.onSourceChange=id=>this.reviewSources(id)
  }
  reviewSources(id){
    if(this.reviewing)return
    this.reviewing=true
    try{
      for(const {chat} of [...this.entries.values()]){
        if(chat.id===id||(!chat.citations?.length&&chat.fork?.schema!==1))continue
        let fresh
        try{fresh=this.store.get(chat.id)}catch{}
        const visible=(fresh?.turns||[]).filter(t=>t.borrowed)
        const links=(fresh?.citations||[]).filter(v=>!v.expired)
        const lost=chat.turns.some(t=>t.borrowed&&!t.omitMemory&&!visible.some(v=>v.id===t.id&&!v.omitMemory))||
          chat.citations?.some(r=>!r.expired&&!links.some(v=>v.id===r.id))||
          chat.fork?.memory&&chat.memory&&!fresh?.memory
        if(!lost)continue
        chat.turns=[...visible,...chat.turns.filter(t=>!t.borrowed)]
        chat.citations=fresh?.citations||[]
        if(chat.fork?.memory)chat.memory=fresh?.memory||''
        chat.compression=null
        delete chat.workers
        this.stop(chat.id,true)
      }
    }finally{this.reviewing=false}
  }
  get running(){return this.entries.size>0}
  get(id){return this.entries.get(id)}
  summary(){
    return [...this.entries.values()].map(({chat,job,reason})=>({
      id:chat.id,title:chat.title,project:chat.project,provider:routeOf(chat),reason,model:chat.turns.at(-1).model,
      start:chat.turns.at(-1).start||chat.turns.at(-1).at,
      workers:(chat.turns.at(-1).workers||[]).map(({name,avatar,status,model,effort,round,start,end})=>({name,avatar,status,model,effort,round,start,end})),
      waiting:chat.followups?.length||0,
      status:!job?'queued':job.controller?.signal.aborted?'stopping':job.pending.size?'approval':'running'
    }))
  }
  announce(){this.send({type:'pool',pool:this.summary()})}
  refreshPausedQueue(chat){
    // A stop response may precede holdInserts(). The last turn delta alone
    // cannot replace the queue. Reload once after saving the selected chat.
    if(!this.closing&&chat.id===this.store.prefs.chat&&chat.paused&&chat.followups?.length)
      this.send({type:'reload'})
  }
  clearPhoneGrants(device,chatId){
    for(const [id,grant] of this.phoneFiles)if((!device||grant.device===device)&&(!chatId||chatId===id))this.phoneFiles.delete(id)
  }
  allowPhoneFile(chat,t,q){
    if(!mayRemember(chat,t,q))throw Error('无法记住此授权。')
    const key=phoneIdentity(chat,t)
    let record=this.phoneFiles.get(chat.id)
    if(record?.key!==key){
      record={device:t.companion,key,files:new Set()}
      this.phoneFiles.set(chat.id,record)
    }
    record.files.add(q.summary)
  }
  approvedPhoneFile(chat,t,q){
    if(!mayRemember(chat,t,q)||!this.mobileAllowed?.(chat))return false
    if(t.workPermit)return true
    const grant=this.phoneFiles.get(chat.id)
    if(grant?.key===phoneIdentity(chat,t)&&grant.files.has(q.summary))return true
    if(t.phoneAccess==='auto')return true
    // Assist can only create a new plain document. Existing text still needs review.
    return t.phoneAccess==='assist'&&q.patch.before==null&&q.tool==='Write'&&!t.items.some(i=>i.denied)
  }
  capacity(id){
    if(this.closing)throw Error('正在退出。')
    if(this.get(id))throw Error('这个对话有任务尚未完成。可另建对话并行执行。')
    if(this.entries.size>=250)throw Error('任务队列已满，请先完成或停止部分任务。')
  }
  enqueue(chat,key,attachments){
    this.capacity(chat.id)
    const last=chat.turns.at(-1),grant=this.phoneFiles.get(chat.id)
    if(last?.execution&&['done','error','stopped'].includes(last.status))throw Error('此任务已启动或结束，请核对执行记录。')
    if(grant&&(!last.phoneTrusted||last.phoneAccess==='read'||grant.key!==phoneIdentity(chat,last)))this.phoneFiles.delete(chat.id)
    const folders=chat.turns.at(-1).timer||chat.turns.at(-1).companion?[]:this.store.prefs.folders?.[chat.project]||[]
    const entry={chat,roots:[chat.project,...folders],mode:chat.turns.at(-1).mode,attachments,key}
    this.entries.set(chat.id,entry)
    this.drain()
  }
  drain(){
    if(this.closing)return
    this.reviewSources()
    const all=[...this.entries.values()],active=all.filter(e=>e.job),wait=[]
    for(const entry of all){
      if(entry.job)continue
      const phone=entry.chat.turns.at(-1)
      const samePhone=phone.chatOnly&&phone.companion&&active.some(({chat})=>{
        const t=chat.turns.at(-1)
        return t.chatOnly&&t.companion===phone.companion
      })
      const reason=samePhone?'等待这台手机的上一条对话完成':active.length>=this.store.prefs.parallel?'等待空闲名额':
        [...active,...wait].some(other=>conflict(entry,other))?'等待同一项目的任务完成':''
      entry.reason=reason
      if(reason){wait.push(entry);continue}
      const {chat,key,attachments}=entry
      const phoneLive=phone.companion?()=>!!this.mobileAllowed?.(chat):phone.phonePlan?()=>!!this.planAllowed?.(phone,chat):undefined
      if(phoneLive&&!phoneLive()){
        this.stop(chat.id,true)
        continue
      }
      const job=new Jobs(this.store,e=>{
        // Nonselected transcripts are never streamed into the foreground conversation.
        if(this.store.prefs.chat===e.chatId)this.send(e)
        if(job.changed||entry.waiting!==e.pending.length){job.changed=false;entry.waiting=e.pending.length;this.announce()}
      },this.request)
      entry.job=job;active.push(entry)
      const t=chat.turns.at(-1)
      const extended=()=>!t.companion&&t.mode==='review'&&!t.plan&&!t.timer&&t.access==='full'&&chat.options?.access==='full'&&
        chat.options.fullGrant===fullConsent(this.store.prefs,chat.project,chat.provider,t.relay,t.localService)&&
        JSON.stringify([...entry.roots.slice(1)].sort())===JSON.stringify([...(this.store.prefs.folders?.[chat.project]||[])].sort())
      job.launch(chat,key,{...attachments,...this.runtime,slots:this.slots,workerSlots:this.workerSlots,
        allowExpanded:extended,
        phoneApproval:q=>this.approvedPhoneFile(chat,t,q),
        phoneLive,
        phoneNotes:t.companion&&t.chatOnly&&!t.chatSearch?phoneNotes(chat,this.store.prefs):undefined,
        persona:t.companion||t.phonePlan?undefined:this.store.prefs.persona,
        deliveryStyle:atStart(this.store.prefs,chat),
        readOnly:()=>t.plan||t.mode==='read'||((!t.timer||t.chat)&&chat.options?.mode==='read'),
        liveAccess:access=>!!access&&!t.companion&&!t.plan&&!t.timer&&!t.phonePlan&&t.mode==='review'&&chat.options?.mode==='review'&&t.access===access&&chat.options.access===access,
        allowNamed:()=>!t.companion&&!t.plan&&!t.timer&&t.mode==='review'&&chat.options?.mode==='review'&&t.access==='auto'&&chat.options.access==='auto',
        allowFull:()=>!t.companion&&t.mode==='review'&&!t.plan&&!t.timer&&t.access==='full'&&chat.options?.access==='full',
        allowAssist:()=>!t.companion&&t.access==='assist'&&chat.options?.access==='assist'&&!t.items.some(i=>i.denied)&&t.items.filter(i=>i.assisted).length<8,
        allowWrite:()=>t.timer?(!t.phonePlan||this.planAllowed?.(t,chat))&&timerMayWrite(this.store.prefs,t,chat):!t.companion&&!t.plan&&!['ask','full','assist'].includes(t.access)&&(t.access==='auto'?chat.options?.access==='auto':t.policy?.writes&&this.store.prefs.policies?.[chat.project]?.writes===true),
        folders:entry.roots.slice(1),
        projectTitle:!chat.standalone&&this.store.prefs.projectTitles?.[chat.project]?.title,
        ...(t.companion||t.phonePlan?{memory:undefined,chatMemory:undefined}:effectiveNotes(this.store,chat))},this.agent)
      entry.key=undefined
      job.done.finally(()=>{
        this.entries.delete(chat.id)
        this.send({type:'finished',id:chat.id,title:chat.title,status:t.status,...(t.intentDraft&&t.status==='done'?{intentDraft:true}:{})})
        if(t.companion&&!chat.paused&&chat.followups?.length&&!this.mobileAllowed?.(chat)){
          chat.paused=true
          try{this.store.save(chat)}catch{this.send({type:'queue-error'})}
        }
        this.refreshPausedQueue(chat)
        if(!this.closing&&t.status==='done'&&chat.followups?.length&&!chat.paused){
          try{
            const {palette,model,effort,modelName,lead,team,policy,window,compact,mode}=t
            const editor=editorContext(chat.project,chat.followups[0].editor)
            const next=this.store.begin(chat.followups[0].text,[],{companion:t.companion,mobileDefault:t.mobileDefault,chatOnly:t.chatOnly,
                ...(t.phoneAuto?{phoneAuto:1,disableLookup:t.disableLookup}:{}),...(t.phoneRoute?{phoneRoute:1,sourceProvider:routeOf(chat),carryText:t.carryText}:{}),mobileWorkMode:t.mobileWorkMode,phoneTrusted:t.phoneTrusted,phoneAccess:t.phoneAccess,editor,palette,effort,modelName,lead,team,policy,window,compact,access:t.access,relay:t.relay,localService:t.localService},
              {chat:chat.id,project:chat.project,provider:routeOf(chat),models:{[routeOf(chat)]:model},mode:t.companion?mode:chat.options?.mode||mode,consume:true})
            this.enqueue(next,key,{workerKey:attachments?.workerKey})
            this.send({type:'reload'})
          }catch{this.send({type:'queue-error'})}
        }
        this.drain()
        if(!this.closing&&t.status==='done'&&t===chat.turns[0]&&!t.timer&&!t.companion&&!omitNotes(t))this.nameChat?.(chat.id,key)
      })
    }
    this.announce()
  }
  activeRequest(id,turn,call){
    const e=this.get(id)
    // Approving from another window (the pet quick panel) or right after switching
    // conversations is safe: the request must still belong to the live turn of that
    // conversation and still be pending. A stale snapshot cannot resurrect it.
    const pending=e?.job?.pending.get(call)
    if(!pending||e.chat.turns.at(-1).id!==turn)throw Error('审批请求已失效，请回到对应对话。')
    // Remembering a decision can write a grant before answer() is called.
    // Reject a stale card before either desktop or phone records that choice.
    if(!pending.valid()){
      pending.answer(false)
      throw Error('审批请求已失效，请回到对应对话。')
    }
    return {e,...pending}
  }
  // Re-send the selected conversation's authoritative pending snapshot so the
  // interface replaces stale approval cards instead of keeping expired ones.
  resync(){
    const e=this.get(this.store.prefs.chat)
    if(!e?.job)return
    const t=e.chat.turns.at(-1)
    this.send({type:'turn',chatId:e.chat.id,turn:t,compression:e.chat.compression,pending:e.job.requests})
  }
  replyQuestion(id,turn,call,kind,text){
    const {question,answer,compose}=this.activeRequest(id,turn,call)
    if(question.tool!=='AskUser'||!compose||question.worker)throw Error('该操作需要明确授权。')
    if(kind==='edit'||kind==='back'){compose(kind==='edit');return}
    if(kind!=='submit'||!question.editing||typeof text!=='string'||!text.trim()||text.length>2000||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]|(?:密码|口令|密钥)\s*[:：=]\s*\S+/i.test(text)||sensitive(text))
      throw Error('请填写有效答复，最多 2000 字，不含凭据。')
    answer({text:text.trim()})
  }
  permission(id,turn,call,yes,choice,grant){
    const {e,question,answer}=this.activeRequest(id,turn,call)
    if(grant!=null){
      if(!question.rememberable||yes!==true||choice!=null)throw Error('无法记住此授权。')
      rememberGrant(this.store,e.chat,e.chat.turns.at(-1),question,grant)
    }
    if(question.tool==='AskUser'){
      if(question.editing||yes!=null||!Number.isInteger(choice)||choice<0||choice>=question.options.length)throw Error('请选择一个有效方案。')
      answer({choice});return
    }
    if(choice!=null)throw Error('该操作需要明确授权。')
    answer(yes===true)
  }
  follow(id,last,kind,text,item,editor,omitMemory,expected){
    if(!id||id!==this.store.prefs.chat)throw Error('对话已切换。')
    return this.followBound(id,last,kind,text,item,editor,undefined,omitMemory,undefined,expected)
  }
  followBound(id,last,kind,text,item,editor,device,omitMemory,lookup,expected){
    const e=this.get(id),c=e?.chat||this.store.get(id),t=c.turns.at(-1)
    if(t.workPermit&&e&&kind!=='remove')throw Error('本次授权仅限原任务。请先停止或等待结束。')
    if(t.chatSearch&&(['insert','promote'].includes(kind)||device&&kind==='queue'))throw Error('联网查询不能中途插入新关键词，请等查询结束。')
    if(!device&&t.companion&&e&&kind!=='remove')throw Error('手机任务进行中，请在手机上追加要求，或停止后再从电脑发送。')
    if(device&&t.companion!==device)throw Error('当前设备不能修改此任务。')
    if(last!==t.id)throw Error('任务已变化，请重试。')
    if(device&&!['queue','insert','promote'].includes(kind))throw Error('手机操作不可用。')
    const previous={queue:c.followups,paused:c.paused,inserts:t.inserts,omitMemory:t.omitMemory}
    const hide=omitMemory===true||requestsPrivacy(text)
    c.followups??=[]
    const original=c.followups.find(i=>i.id===item)
    // A click refers to the version displayed, even when a later edit reused the ID.
    if(kind==='promote'&&(c.paused||e?.job?.pending.size))throw Error('任务已变化，请重试。')
    if(['edit','promote','remove'].includes(kind)&&(!original||expected!==undefined&&expected!==original.text))throw Error('任务已变化，请重试。')
    if(device&&(original&&original.device!==device||['insert','promote'].includes(kind)&&e?.job?.pending.size))
      throw Error('请核对设备或先完成当前审批。')
    if(kind==='edit'){
      if(typeof text!=='string'||!text.trim()||text.length>24000||hasSecret(text))throw Error('消息为空、过长或包含密钥。')
      // A locally edited instruction is no longer the phone's queued request.
      const {device:source,route,...edit}=original
      edit.text=text.trim()
      if(hide||requestsPrivacy(original.text))edit.omitMemory=true
      c.followups=c.followups.map(x=>x===original?edit:x)
    }else if(kind==='remove')c.followups=c.followups.filter(i=>i.id!==item)
    else{
      if(!e||!['running','queued'].includes(t.status)||e.job?.controller?.signal.aborted)throw Error('任务已经结束，请直接发送。')
      if(typeof text!=='string'||!text.trim()||text.length>24000||hasSecret(text))throw Error('消息为空、过长或包含密钥。')
      const proposed=kind==='promote'?original:{text:text.trim(),id:randomUUID(),editor,...(hide?{omitMemory:true}:{}),...(device?{device,route:{...(t.phoneRoute?{provider:t.sourceProvider}:{}),model:t.model,effort:t.effort,kind:t.phoneAuto?'auto':t.chatOnly?'chat':'work',
        ...(t.phoneAuto?{permission:t.phoneAccess,publicLookup:!t.disableLookup}:{}),
        ...(lookup==='auto'&&kind==='queue'&&t.chatOnly?{lookup:'auto'}:{})}}:{})}
      if(kind==='queue'){
        if(c.followups.length>=24)throw Error('最多排队 24 条。')
        if(c.paused&&c.followups.length)throw Error('请先处理暂停的排队消息。')
        c.paused=false;c.followups=[...c.followups,proposed]
      }else if(kind==='insert'||kind==='promote'){
        if(t.inserts?.length>=24)throw Error('本轮插入次数已满。')
        if(kind==='promote')c.followups=c.followups.filter(i=>i!==original)
        t.inserts=[...(t.inserts||[]),proposed]
        if(proposed.omitMemory||requestsPrivacy(proposed.text))t.omitMemory=true
      }else throw Error('未知操作。')
    }
    try{this.store.save(c)}
    catch(error){
      // The worker reads this live chat. Failed phone changes must not be
      // consumed on its next step or processed when the task ends.
      c.followups=previous.queue;c.paused=previous.paused;t.inserts=previous.inserts
      if(previous.omitMemory)t.omitMemory=true
      else delete t.omitMemory
      throw error
    }
    if(kind==='promote'||kind==='insert')
      for(const {answer,question} of e.job?.pending.values()||[])if(!question.worker)answer(false)
    this.announce()
  }
  stop(id,draining=false){
    const e=this.get(id)
    if(!e)return
    e.chat.paused=true
    if(e.job){e.job.stop();this.announce();return}
    const t=e.chat.turns.at(-1)
    holdInserts(e.chat,t)
    if(!t.execution)createRun(t)
    t.status='stopped'
    if(!advanceRun(t,'stop','cancel')||!advanceRun(t,'cancelled','cancel'))holdUnconfirmed(e.chat,t)
    t.end=Date.now();recordGoalFiles(e.chat.project,t);finishGoal(t)
    this.entries.delete(id)
    try{this.store.save(e.chat)}catch{saveFailed(this.store,e.chat)}
    this.send({type:'turn',chatId:id,turn:t,pending:[]})
    this.send({type:'finished',id,title:e.chat.title,status:t.status})
    this.refreshPausedQueue(e.chat)
    if(!draining)this.drain()
  }
  async stopAll(){
    this.closing=true
    const jobs=[...this.entries.values()]
    for(const e of jobs)this.stop(e.chat.id)
    await Promise.allSettled(jobs.map(e=>e.job?.done))
    this.closing=false
    this.announce()
  }
}
