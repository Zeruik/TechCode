import fs from 'node:fs'
import path from 'node:path'
import {ordinaryWrite} from './ordinary-write.mjs'
import {digest} from './task-ledger.mjs'
import {hasSecret,redact} from './providers.mjs'
import {permitted} from './mobile-models.mjs'
import {inside} from './paths.mjs'

const safe=(value,length=500)=>redact(String(value||'')).replace(/(?:password|密码|口令|token|authorization|api[_-]?key|密钥|cookie)\s*[:=].*/gi,'[隐藏]').slice(0,length)
function check(value){if(!value)throw Error('Stale or unavailable operation')}
const writable=q=>q&&!q.linked&&!q.worker&&['Write','Edit'].includes(q.tool)&&q.patch&&
  ordinaryWrite(q.summary,q.patch)&&/\.(txt|md|csv|tsv|rst)$/i.test(q.summary)&&
  JSON.stringify(q.patch).length<6000&&!hasSecret(JSON.stringify(q.patch))&&
  [q.patch.before,q.patch.after].every(v=>v==null||safe(v,6000)===v)
const ticket=(q,t)=>digest([t.id,q.callId,q.tool,q.summary,q.patch,t.access,t.model])
export class TaskPort{
  constructor({store,jobs,ledger,root,device,control,start,valid,menu,unlock}){
    Object.assign(this,{store,jobs,ledger,root,device,control,start,valid,menu,unlock})
    this.project=digest([ledger.id,root])
  }
  allowed(id){
    const c=this.store.history.get(id)
    return !!c&&!c.standalone&&c.project===this.root
  }
  async submit(a){
    // Vault access can yield. Revalidate the session, chat, capabilities and
    // submitted revision synchronously after it resolves, before any mutation.
    let unlocked
    if(a.op==='turn.start'&&a.selection&&a.selection.provider!=='local'){
      check(this.control&&this.valid()&&a.v===1&&a.device===this.device&&a.cloudConfirmed===true&&
        a.project===this.project&&this.allowed(a.thread))
      unlocked=await this.unlock(a.selection.provider)
    }
    return this.handle(a,unlocked)
  }
  handle(a,unlocked){
    check(this.valid()&&a.v===1&&a.device===this.device&&this.store.prefs.projects.includes(this.root))
    const {store,jobs,root,ledger}=this
    const project={id:this.project,name:safe(store.prefs.projectTitles?.[root]?.title||path.basename(root),80)}
    if(a.op==='device.status')return {id:ledger.id,control:this.control,project}
    if(a.op==='project.list')return [project]
    if(a.op==='events.subscribe'){
      check(Number.isSafeInteger(a.cursor)&&a.cursor>=0)
      return ledger.list(a.cursor,id=>this.allowed(id))
    }
    const page=Number.isSafeInteger(a.page)&&a.page>=0?a.page:0
    if(a.op==='thread.list'){
      const rows=[...store.history.values()].filter(c=>this.allowed(c.id)).sort((a,b)=>b.updated-a.updated)
      return {project,control:this.control,total:rows.length,rows:rows.slice(page*30,page*30+30).map(c=>{
        const e=jobs.get(c.id)
        return {id:c.id,title:safe(c.title,100),archived:!!c.archived,active:!!e,waiting:!!e?.job?.requests?.length,provider:c.provider}
      })}
    }
    check(a.project===this.project&&this.allowed(a.thread))
    const e=jobs.get(a.thread),chat=e?.chat||store.get(a.thread),last=chat?.turns.at(-1)
    check(last&&chat.project===root&&!chat.standalone)
    const options=chat.options||last
    const menu=this.menu?.(chat,!!e)
    const revision=digest([menu,chat.id,last.id,last.status,chat.archived,options.model,options.mode,options.access,options.effort,last.goal,chat.provider,options.localService,chat.followups?.map(x=>x.id)])
    const mine=last.companion===this.device
    const canStart=this.control&&!chat.archived&&(menu?menu.providers.length>0:chat.provider==='local')&&!e&&!chat.followups?.length
    // Resuming is a new, read-only turn. Never copy a draft, attachment, approval
    // or automatic continuation allowance into a phone operation.
    const goal=last.goal
    const resume=canStart&&chat.provider==='local'&&(!menu||menu.selection)&&goal?.state==='paused'&&goal.steps?.length&&
      ['done','stopped','error'].includes(last.status)&&!last.workers?.length&&
      !(last.items||[]).some(i=>i.kind==='tool'&&(!i.done||i.failed||i.denied||
        !['Read','Glob','Grep','GoalStatus','TextStats','JsonCheck'].includes(i.tool)))?
      {id:goal.id,text:safe(goal.text,400),step:safe(goal.steps.at(-1).evidence,300)}:null
    if(a.op==='thread.history'){
      const end=Math.max(0,chat.turns.length-page*4)
      const items=chat.turns.slice(Math.max(end-4,0),end).map(t=>({
        id:t.id,state:t.status,model:safe(t.model),effort:safe(t.effort),prompt:safe(t.prompt,1600),
        answer:safe((t.items||[]).filter(i=>i.kind==='text').map(i=>i.content).join('\n'),4200),
        error:safe(t.error,250),workers:(t.workers||[]).slice(-10).map(w=>[safe(w.name,30),w.status]),
        tools:(t.items||[]).filter(i=>i.kind==='tool').slice(-12).map(i=>[safe(i.tool,40),i.failed?'失败':i.done?'完成':'进行中']),
        files:(t.artifacts||[]).slice(-8).map((x,i)=>({i:t.artifacts.length-Math.min(8,t.artifacts.length)+i,name:safe(path.basename(x.file),80),verified:x.verified}))
      }))
      const q=e?.job?.requests?.[0]
      const approval=this.control&&mine&&options.mode!=='read'&&writable(q)?{call:q.callId,token:ticket(q,last),file:safe(q.summary),before:q.patch.before,after:q.patch.after}:null
      const reason=!this.control?'仅可查看，请在电脑配对时勾选可用连接。':chat.archived?'已归档的对话仅可查看。':
        !e&&chat.followups?.length?'请先在电脑处理排队消息。':!e&&!canStart?'没有可用的授权连接，请在电脑上验证模型或重新配对。':undefined
      return {items,revision,resume,provider:chat.provider,...(menu?{providers:menu.providers,selection:menu.selection,desktopSelection:menu.desktopSelection,reason}:{}),more:end>4,active:!!e,canStart,mine,turn:last.id,waiting:!!q,approval,
        queue:(chat.followups||[]).slice(0,6).map(x=>safe(x.text,120))}
    }
    if(a.op==='artifact.preview'){
      const entry=chat.turns.find(t=>t.id===a.turn)?.artifacts?.[a.index]
      check(entry?.verified&&/\.(txt|md|csv|tsv|rst)$/i.test(entry.file))
      const file=inside(root,entry.file)
      check(fs.statSync(file).size<=128*1024)
      const txt=fs.readFileSync(file,'utf8')
      check(entry.hash===digest(txt)&&!hasSecret(txt))
      return {text:safe(txt,12000)}
    }
    check(this.control&&!chat.archived)
    return ledger.once(this.device,a.id,a,()=>{
      check(a.turn===last.id&&(a.op==='turn.interrupt'||a.revision===revision))
      if(a.op==='turn.interrupt'){check(e&&mine);jobs.stop(chat.id);return}
      if(a.op==='approval.respond'){
        check(e&&mine&&options.mode!=='read'&&typeof a.yes==='boolean')
        const {question:q}=jobs.activeRequest(chat.id,last.id,a.call)
        check(writable(q)&&ticket(q,last)===a.token)
        jobs.permission(chat.id,last.id,a.call,a.yes)
        return
      }
      if(a.op==='goal.resume'){
        check(resume&&a.goal===goal.id)
        this.start(chat,'继续核对上次目标（仅查看，禁止写入）：'+goal.text+'\n上次进度：'+goal.steps.at(-1).evidence,this.device,goal,menu?.selection)
        return
      }
      check(typeof a.text==='string'&&a.text.trim()&&a.text.length<=4000&&!hasSecret(a.text))
      if(['turn.queue','turn.steer'].includes(a.op)){
        check(e&&mine&&!a.selection)
        if(menu)check(menu.selection?.model===last.model&&menu.selection.effort===last.effort&&
          (chat.provider==='local'||a.cloudConfirmed===true))
        jobs.followBound(chat.id,last.id,a.op==='turn.queue'?'queue':'insert',a.text,undefined,undefined,this.device)
        return
      }
      check(canStart&&a.op==='turn.start')
      const choice=a.selection===undefined?menu?.selection:a.selection
      if(menu)check(permitted(menu,choice)&&(choice.provider==='local'||(a.cloudConfirmed===true&&unlocked?.provider===choice.provider)))
      else check(!a.selection)
      return this.start(chat,a.text.trim(),this.device,undefined,choice,unlocked)
    })
  }
}
