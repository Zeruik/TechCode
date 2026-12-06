import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {put,read} from './store.mjs'
import {hasSecret} from './providers.mjs'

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
      for(const h of r.history)if(h.status==='running')h.status=lookup(h.chat)||'stopped'
    }
  }
  save(){put(this.file,this.rows);this.emit({type:'timers',timers:this.rows})}
  create({title,prompt,rule,time,id},config,now=Date.now()){
    const prior=id&&this.rows.find(r=>r.id===id)
    if(id&&(!prior||prior.history.some(h=>h.status==='running')))throw Error('任务正在运行或已删除，无法编辑。')
    if(!id&&this.rows.length>=120||!['once','day','hour','week','work'].includes(rule)||!Number.isSafeInteger(time)||time<=now||time>now+5*366*86400000)throw Error('请选择未来五年内的时间和有效频率。')
    if(!title?.trim()||title.length>56||!prompt?.trim()||prompt.length>18000||hasSecret(title)||hasSecret(prompt))throw Error('请检查任务名称和内容，不要填写密钥。')
    if(rule==='work'&&[0,6].includes(new Date(time).getDay()))time=future(rule,time,time)
    const r={id:prior?.id||randomUUID(),title:title.trim(),prompt:prompt.trim(),rule,config,next:time,enabled:true,history:prior?.history||[]}
    if(prior)Object.assign(prior,r,{note:''})
    else this.rows.push(r)
    this.save();return r.id
  }
  change(id,op){
    const row=this.rows.find(r=>r.id===id)
    if(!row)throw Error('任务不存在。')
    if(op==='remove')this.rows=this.rows.filter(r=>r!==row)
    else if(op==='toggle'){
      if(!row.enabled&&(!row.next||row.next<=Date.now())){
        if(row.rule==='once')throw Error('一次性任务已过期，请新建或点击立即运行。')
        row.next=future(row.rule,row.next,Date.now())
      }
      row.enabled=!row.enabled
    }else throw Error()
    this.save()
  }
  done(chat,status){
    let dirty=false
    for(const row of this.rows)for(const h of row.history)if(h.chat===chat&&h.status==='running'){h.status=status;dirty=true}
    if(dirty)this.save()
  }
  async tick(now=Date.now(),startup=false,manual){
    if(this.busy){if(manual)throw Error('正在安排任务，请稍后重试。');return}
    this.busy=true
    try{
      for(const row of this.rows){
        if(manual?row.id!==manual:!row.enabled||row.next>now||!row.next)continue
        const overlap=row.history.some(h=>h.status==='running')
        const missed=!manual&&(startup||now-row.next>60000)
        if(!manual){
          row.next=future(row.rule,row.next,now)
          if(!row.next)row.enabled=false
        }
        if(overlap||missed){
          row.note=overlap?'上轮尚未完成，已跳过':'应用离线或休眠，已跳过'
          this.save();continue
        }
        row.note=''
        const h={time:now,status:'running'}
        row.history=[h,...row.history.slice(0,19)]
        // Persist the claim before contacting the model to avoid duplicate paid calls.
        this.save()
        try{h.chat=await this.launch(row);h.status=this.lookup(h.chat)||'running'}
        catch(e){h.status='error';h.error=/[\u3400-\u9fff]/.test(e.message)&&!hasSecret(e.message)?e.message:'任务未能启动。'}
        this.save()
      }
    }finally{this.busy=false}
  }
}
