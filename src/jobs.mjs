import path from 'node:path'
import {runAgent} from './framework.mjs'
import {Slots} from './slots.mjs'
import {redact,hasSecret} from './providers.mjs'
import {randomUUID} from 'node:crypto'
import {inside} from './paths.mjs'

export class Jobs{
  constructor(store,send,request){
    this.store=store;this.send=send;this.request=request
    this.pending=new Map()
    this.controls=new Map()
  }
  get running(){return Boolean(this.controller)}
  get requests(){return Array.from(this.pending.values(),x=>x.question)}
  stop(){
    this.controller?.abort()
    this.deny()
  }
  deny(){for(const {answer} of this.pending.values())answer(false)}
  launch(chat,key,attachments={},agent=runAgent){
    this.chat=chat
    this.controller=new AbortController()
    const controller=this.controller,t=chat.turns.at(-1)
    let timer
    const flush=()=>{
      clearTimeout(timer)
      timer=null
      this.send({type:'turn',chatId:chat.id,turn:t,pending:this.requests})
    }
    const find=id=>t.items.find(x=>x.kind==='tool'&&x.id===id)
    const emit=e=>{
      if(controller.signal.aborted)return
      if(e.type==='session'){chat.session=e.session;this.store.save(chat)}
      else if(e.type==='text'){
        let item=t.items.at(-1)
        if(item?.kind!=='text'||item?.id!==e.part){
          item={kind:'text',id:e.part,content:''}
          t.items.push(item)
        }
        item.content=redact(item.content+e.delta)
      }else if(e.type==='context')t.context={...t.context,...e.info,reduced:(t.context?.reduced||0)+(e.info.reduced||0)}
      else if(e.type==='lead')t.lead=e.person
      else if(e.type==='delegating')t.delegating=e.value
      else if(e.type==='usage'){
        attachments.record?.(e)
        t.tokens??={input:0,output:0}
        t.tokens.input+=Number(e.input)||0;t.tokens.output+=Number(e.output)||0
        if(!e.worker&&e.input)t.context={...t.context,actual:e.input}
      }
      else if(e.type==='worker'){
        t.workers??=[]
        const prev=t.workers.find(w=>w.name===e.worker.name)
        if(prev){
          if(prev.round!==e.worker.round)(prev.past??=[]).push({task:prev.task,result:prev.result,status:prev.status})
          Object.assign(prev,e.worker)
        }else t.workers.push(e.worker)
        this.changed=true
      }
      else if(e.type==='automatic')Object.assign(find(e.callId),{patch:e.patch,automatic:true})
      else if(e.type==='tool')t.items.push({kind:'tool',id:e.callId,worker:e.worker,tool:e.tool,summary:e.summary})
      else if(e.type==='toolResult'){
        const item=find(e.callId)
        if(item){
          item.failed=e.failed;item.done=true
          item.text=!e.failed&&item.tool==='Write'?'文件已写入。':
            !e.failed&&item.tool==='Edit'?'文件已修改。':
            e.text==='No files found'?'未找到匹配文件。':e.text
        }
        this.store.save(chat)
      }
      if(!timer)timer=setTimeout(flush,60)
    }
    const ask=(question,signal)=>new Promise(resolve=>{
      const id=question.callId
      if(!id||signal.aborted||this.pending.has(id))return resolve(false)
      const cancel=()=>answer(false)
      let deadline
      const answer=accepted=>{
        clearTimeout(deadline)
        this.pending.delete(id)
        signal.removeEventListener('abort',cancel)
        const item=find(id)
        if(item){
          item.denied=!accepted
          if(accepted&&question.patch)item.patch=question.patch
        }
        flush()
        resolve(accepted)
      }
      this.pending.set(id,{answer,question})
      if(question.tool==='AskUser'&&question.until)deadline=setTimeout(()=>answer({choice:0,auto:true}),Math.max(0,question.until-Date.now()))
      signal.addEventListener('abort',cancel,{once:true})
      flush()
    })
    t.status='running'
    t.start=Date.now()
    this.done=Promise.resolve().then(()=>{
      controller.signal.throwIfAborted()
      inside(chat.project,'.')
      this.store.save(chat)
      const pending=()=>t.inserts?.filter(i=>!i.used)||[]
      return agent({...chat,chatId:chat.id,...t,...attachments,controller,key,emit,ask,request:this.request,controls:this.controls,
        hasInserts:()=>pending().length>0,steer:()=>{
          const active=pending()
          active.forEach(x=>x.used=true)
          return active.map(x=>'用户补充指令\n'+x.text).join('\n')
        }})
    })
      .then(({session})=>{chat.session=session;t.status='done'})
      .catch(e=>{t.status=controller.signal.aborted?'stopped':'error';if(t.status==='error')t.error=e.message})
      .finally(()=>{
        this.deny()
        if(controller.signal.aborted)t.status='stopped'
        t.delegating=false
        for(const w of t.workers||[])if(['running','queued','approval'].includes(w.status))w.status='stopped'
        t.end=Date.now()
        try{this.store.save(chat)}catch{t.status='error';t.error='对话未保存，请检查磁盘空间。'}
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
const conflict=(a,b)=>overlaps(a.chat.project,b.chat.project)&&(a.mode!=='read'||b.mode!=='read')

export class Scheduler{
  constructor(store,send,request,agent=runAgent){
    this.store=store;this.send=send;this.request=request;this.agent=agent
    this.entries=new Map()
    this.slots=new Slots(()=>this.store.prefs.parallel,used=>this.send({type:'capacity',used}))
  }
  get running(){return this.entries.size>0}
  get(id){return this.entries.get(id)}
  summary(){
    return [...this.entries.values()].map(({chat,job,reason})=>({
      id:chat.id,title:chat.title,project:chat.project,provider:chat.provider,reason,model:chat.turns.at(-1).model,
      workers:(chat.turns.at(-1).workers||[]).map(({name,avatar,status,model,effort,round})=>({name,avatar,status,model,effort,round})),
      waiting:chat.followups?.length||0,
      status:!job?'queued':job.controller?.signal.aborted?'stopping':job.pending.size?'approval':'running'
    }))
  }
  announce(){this.send({type:'pool',pool:this.summary()})}
  capacity(id){
    if(this.closing)throw Error('正在退出。')
    if(this.get(id))throw Error('这个对话有任务尚未完成。可另建对话并行执行。')
    if(this.entries.size>=250)throw Error('任务队列已满，请先完成或停止部分任务。')
  }
  enqueue(chat,key,attachments){
    this.capacity(chat.id)
    const entry={chat,mode:chat.turns.at(-1).mode,attachments,key}
    this.entries.set(chat.id,entry)
    this.drain()
  }
  drain(){
    if(this.closing)return
    const all=[...this.entries.values()],active=all.filter(e=>e.job),wait=[]
    for(const entry of all){
      if(entry.job)continue
      const reason=active.length>=this.store.prefs.parallel?'等待空闲名额':
        [...active,...wait].some(other=>conflict(entry,other))?'等待同一项目的任务完成':''
      entry.reason=reason
      if(reason){wait.push(entry);continue}
      const {chat,key,attachments}=entry
      const job=new Jobs(this.store,e=>{
        // Nonselected transcripts are never streamed into the foreground conversation.
        if(this.store.prefs.chat===e.chatId)this.send(e)
        if(job.changed||entry.waiting!==e.pending.length){job.changed=false;entry.waiting=e.pending.length;this.announce()}
      },this.request)
      entry.job=job;active.push(entry)
      const t=chat.turns.at(-1)
      job.launch(chat,key,{...attachments,...this.runtime,slots:this.slots,
        allowFull:()=>t.mode==='review'&&!t.plan&&!t.timer&&t.access==='full'&&chat.options?.access==='full',
        allowWrite:()=>!['ask','full'].includes(t.access)&&(t.access==='auto'?chat.options?.access==='auto':t.policy?.writes&&this.store.prefs.policies?.[chat.project]?.writes===true),
        chatMemory:chat.memory||'',memory:chat.standalone?'':this.store.prefs.memories?.[chat.project]||''},this.agent)
      entry.key=undefined
      job.done.finally(()=>{
        this.entries.delete(chat.id)
        this.send({type:'finished',id:chat.id,title:chat.title,status:t.status})
        if(!this.closing&&t.status==='done'&&chat.followups?.length&&!chat.paused){
          try{
            const {palette,model,effort,modelName,lead,team,policy,window,compact,mode}=t
            const next=this.store.begin(chat.followups[0].text,[],{palette,effort,modelName,lead,team,policy,window,compact,access:t.access},
              {chat:chat.id,project:chat.project,provider:chat.provider,models:{[chat.provider]:model},mode,consume:true})
            this.enqueue(next,key,{})
            this.send({type:'reload'})
          }catch{this.send({type:'queue-error'})}
        }
        this.drain()
        if(!this.closing&&t.status==='done'&&t===chat.turns[0]&&!t.timer)this.nameChat?.(chat.id,key)
      })
    }
    this.announce()
  }
  permission(id,turn,call,yes,choice){
    const e=this.get(id)
    if(id!==this.store.prefs.chat||e?.chat.turns.at(-1).id!==turn||!e?.job?.pending.has(call))throw Error('审批请求已失效，请回到对应对话。')
    const {question,answer}=e.job.pending.get(call)
    if(question.tool==='AskUser'){
      if(!Number.isInteger(choice)||choice<0||choice>=question.options.length)throw Error('请选择一个有效方案。')
      answer({choice});return
    }
    if(choice!=null)throw Error('该操作需要明确授权。')
    answer(yes===true)
  }
  follow(id,last,kind,text,item){
    if(!id||id!==this.store.prefs.chat)throw Error('对话已切换。')
    const e=this.get(id),c=e?.chat||this.store.get(id),t=c.turns.at(-1)
    if(last!==t.id)throw Error('任务已变化，请重试。')
    c.followups??=[]
    if(kind==='remove')c.followups=c.followups.filter(i=>i.id!==item)
    else{
      if(!e||!['running','queued'].includes(t.status)||e.job?.controller?.signal.aborted)throw Error('任务已经结束，请直接发送。')
      if(typeof text!=='string'||!text.trim()||text.length>24000||hasSecret(text))throw Error('消息为空、过长或包含密钥。')
      const proposed={text:text.trim(),id:randomUUID()}
      if(kind==='queue'){
        if(c.followups.length>=24)throw Error('最多排队 24 条。')
        if(c.paused&&c.followups.length)throw Error('请先处理暂停的排队消息。')
        c.paused=false;c.followups.push(proposed)
      }else if(kind==='insert'){
        t.inserts??=[]
        if(t.inserts.length>=24)throw Error('本轮插入次数已满。')
        t.inserts.push(proposed)
        for(const {answer,question} of e.job?.pending.values()||[])if(!question.worker)answer(false)
      }else throw Error('未知操作。')
    }
    this.store.save(c);this.announce()
  }
  stop(id){
    const e=this.get(id)
    if(!e)return
    e.chat.paused=true
    if(e.job){e.job.stop();this.announce();return}
    const t=e.chat.turns.at(-1)
    t.status='stopped';t.end=Date.now()
    this.store.save(e.chat);this.entries.delete(id)
    this.send({type:'turn',chatId:id,turn:t,pending:[]})
    this.send({type:'finished',id,title:e.chat.title,status:'stopped'})
    this.drain()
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
