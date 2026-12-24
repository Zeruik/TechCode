import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {put,read} from './store.mjs'
import {hasSecret} from './providers.mjs'
import {zoneName} from './weather-plan.mjs'

function reason(text){
  return typeof text==='string'&&/[\u3400-\u9fff]/.test(text)&&!hasSecret(text)?text.slice(0,300):'任务未能启动，请核对模型和网络。'
}

export function future(rule,time,now){
  if(rule==='once')return null
  if(rule==='hour')return time+(Math.floor((now-time)/3600000)+1)*3600000
  const d=new Date(time)
  do{
    d.setDate(d.getDate()+(rule==='week'?7:1))
  }while(d.getTime()<=now||rule==='work'&&[0,6].includes(d.getDay()))
  return d.getTime()
}
export class Timers{
  constructor(dir,launch,emit,lookup=()=>null){
    this.file=path.join(dir,'schedules.json')
    this.rows=read(this.file,[])
    Object.assign(this,{launch,emit,lookup})
    for(const r of this.rows){
      r.history??=[]
      for(const h of r.history)if(h.status==='running'){
        const status=h.chat&&lookup(h.chat,h,r)
        h.status=['done','error','stopped'].includes(status)?status:'stopped'
        if(h.status==='stopped')h.error='上次退出时未完成，未自动重试。'
      }
    }
  }
  save(){put(this.file,this.rows);this.emit({type:'timers',timers:this.rows})}
  create({title,prompt,rule,time,id},config,now=Date.now(),origin='desktop'){
    const prior=id&&this.rows.find(r=>r.id===id)
    if(id&&(!prior||prior.history.some(h=>h.status==='running')))throw Error('任务正在运行或已删除，无法编辑。')
    if(!id&&this.rows.length>=120||!['once','day','hour','week','work'].includes(rule)||!Number.isSafeInteger(time)||time<=now||time>now+5*366*86400000)throw Error('请选择未来五年内的时间和有效频率。')
    if(!title?.trim()||title.length>56||!prompt?.trim()||prompt.length>18000||hasSecret(title)||hasSecret(prompt))throw Error('请检查任务名称和内容，不要填写密钥。')
    if(rule==='work'&&[0,6].includes(new Date(time).getDay()))time=future(rule,time,time)
    // Preserve a paused schedule across edits. An expired one-shot has no
    // next occurrence, so rescheduling that one is an explicit new start.
    const enabled=prior?.next?prior.enabled:true
    const r={id:prior?.id||randomUUID(),title:title.trim(),prompt:prompt.trim(),rule,config,next:time,enabled,zone:zoneName(),history:prior?.history||[]}
    if(!prior)r.createdBy={origin,provider:config.provider,model:config.model,at:now}
    if(prior)Object.assign(prior,r,{note:''})
    else this.rows.push(r)
    this.save();return r.id
  }
  change(id,op,now=Date.now()){
    const row=this.rows.find(r=>r.id===id)
    if(!row)throw Error('任务不存在。')
    if(op==='remove'){
      if(row.history.some(h=>h.status==='running'))throw Error('请先结束正在运行的任务。')
      this.rows=this.rows.filter(r=>r!==row)
    }
    else if(op==='toggle'){
      if(!row.enabled&&row.zone&&row.zone!==zoneName())throw Error('电脑时区已改变，请编辑任务以重新确认时间。')
      if(!row.enabled&&(!row.next||row.next<=now)){
        if(row.rule==='once')throw Error('一次性任务已过期，请新建或点击立即运行。')
        row.next=future(row.rule,row.next,now)
      }
      row.enabled=!row.enabled
    }else throw Error()
    this.save()
  }
  detach(chat){
    const targets=this.rows.filter(r=>r.config.chat===chat)
    for(const row of targets){row.enabled=false;row.note='目标对话已移除，请编辑任务重新绑定。'}
    if(targets.length)this.save()
  }
  done(chat,status,turn){
    let dirty=false
    for(const row of this.rows)for(const h of row.history)if(h.chat===chat&&h.status==='running'&&(!h.turn||h.turn===turn?.id)){
      h.status=status
      if(status==='error')h.error=reason(turn?.error)
      dirty=true
    }
    if(dirty)this.save()
  }
  claim(row,now,startup,manual){
    if(row.zone&&row.zone!==zoneName()){
      row.enabled=false
      row.note='电脑时区已改变，任务已暂停。请编辑任务重新确认时间。'
      this.save()
      if(manual)throw Error(row.note)
      return
    }
    const overlap=row.history.some(h=>h.status==='running')
    if(manual&&overlap)throw Error('上轮任务仍在运行，请等待完成。')
    const missed=!manual&&(startup||now-row.next>60000)
    if(!manual||row.enabled&&row.next&&row.next<=now){
      row.next=future(row.rule,row.next,now)
      if(!row.next)row.enabled=false
    }
    if(overlap||missed){
      row.note=overlap?'上轮尚未完成，已跳过':'应用离线或休眠，已跳过'
      this.save();return
    }
    row.note=''
    const h={time:now,status:'running',manual:!!manual}
    row.history=[h,...row.history.slice(0,19)]
    // Persist the claim before contacting the model to avoid duplicate paid calls.
    this.save()
    return h
  }
  async launchClaim(row,h){
    try{
      const result=await this.launch(row)
      h.chat=result?.chat??result
      if(result?.turn)h.turn=result.turn
      if(result?.permission)h.permission=result.permission
      h.status=this.lookup(h.chat,h,row)||'running'
    }
    catch(e){
      h.status='error';h.error=reason(e.message)
      // There is no chat turn to notify from when e.g. the model is offline.
      if(!h.chat&&!h.turn&&row.config?.chat)h.failedStart=randomUUID()
    }
    this.save()
    // A missing notice must never cause a repeat launch or invalidate a claim.
    if(h.failedStart)try{this.onStartFailure?.(row.config.chat,h.failedStart)}catch{}
  }
  // The phone receipt acknowledges only a durably recorded start. The result
  // is delivered separately in this chat and may be a failure or interruption.
  startNow(id,now=Date.now()){
    const row=this.rows.find(r=>r.id===id)
    if(!row||this.busy)throw Error('正在安排任务，请稍后重试。')
    this.busy=true
    try{
      const h=this.claim(row,now,false,true)
      return this.launchClaim(row,h).finally(()=>{this.busy=false})
    }catch(error){
      this.busy=false
      throw error
    }
  }
  async tick(now=Date.now(),startup=false,manual){
    if(this.busy){if(manual)throw Error('正在安排任务，请稍后重试。');return}
    if(manual&&!this.rows.some(r=>r.id===manual))throw Error('定时任务已移除。')
    this.busy=true
    try{
      for(const row of this.rows){
        if(manual?row.id!==manual:!row.enabled||row.next>now||!row.next)continue
        const h=this.claim(row,now,startup,!!manual)
        if(h)await this.launchClaim(row,h)
      }
    }finally{this.busy=false}
  }
}
