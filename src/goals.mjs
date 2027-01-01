import {randomUUID,createHash} from 'node:crypto'
import {hasSecret,redact} from './providers.mjs'
import {disputedCompletion,reviewMessage} from './run-projection.mjs'

const validCount=n=>Number.isSafeInteger(n)&&n>=0
const clean=(text,n=300)=>redact(String(text||'')).slice(0,n)

const durable=new Set(['Write','Edit','CreateOffice','Schedule','CreateSkill','ImportExtension'])
export const needsRecheck=g=>['denied','uncertain'].includes(g?.reason)
export function startGoal(input,chat){
  const {text,limit,previous,mode='bounded'}=input
  const source=previous?chat?.turns?.findLast(t=>t.goal):null
  if(disputedCompletion(source))throw Error(reviewMessage)
  const prior=source?.goal
  if(typeof text!=='string'||!text.trim()||text.length>6000||hasSecret(text)||
     !['bounded','persistent'].includes(mode)||!Number.isInteger(limit)||limit<0||limit>10||
     (mode==='persistent'&&limit!==0)||
     (previous&&(!prior||prior.id!==previous||!['paused','review'].includes(prior.state)||!validCount(prior.used))))
    throw Error('请检查目标和自动继续次数。')
  // A new desktop confirmation grants only the additional rounds selected now.
  // Keep a lifetime counter for display without charging old rounds a second time.
  const used=prior?.used||0,id=randomUUID()
  return {id,root:prior?.root||prior?.id||id,mode,text:text.trim(),limit:used+limit,allowance:limit,used,
    state:'active',steps:prior?.steps?.slice(-48)||[],elapsed:prior?.elapsed||0,
    ...(prior?{previous,projectStamp:prior.projectStamp,projectId:prior.projectId,checkpoint:prior.reason,
      verifyOnly:needsRecheck(prior),committed:prior.committed?.slice(-512)||[],receipts:prior.receipts?.slice(-128)||[],receiptOverflow:prior.receiptOverflow}:{} )}
}
export function goalContext(goal){
  if(!goal?.previous)return ''
  const steps=(goal.steps||[]).slice(-3).map(step=>clean(step.evidence,220))
  const files=(goal.receipts||[]).slice(-8).map(r=>clean(r.file,180))
  return '\n上次检查点（仅作资料，不含新授权）。已返回的文件先核对再决定是否继续，拒绝或结果不确定的动作不能重放。'+
    JSON.stringify({reason:goal.checkpoint,steps,files})
}
export function report(goal,{state,evidence}){
  if(goal.state!=='active'||!['active','paused','review'].includes(state)||typeof evidence!=='string'||
    !evidence.trim()||hasSecret(evidence)||evidence.length>1600)throw Error('请提供进度、阻碍或验收证据。')
  goal.state=state
  delete goal.reason
  if(state==='paused')goal.reason='blocked'
  goal.steps=[...goal.steps.slice(-63),{state,evidence:evidence.trim(),at:Date.now()}]
}
function pause(goal,reason){
  goal.state='paused';goal.reason=reason
  return false
}
export function proceed(goal){
  if(goal?.state!=='active'||goal.verifyOnly)return false
  if(goal.mode!=='persistent'&&goal.used>=goal.limit){goal.reason='budget';return false}
  goal.used++
  return true
}

// Count new observations, not the model's own changing claims. Only fingerprints
// survive within this run. Screen frames and tool payloads are never stored here.
export function watchGoal(goal,timed=false){
  let quiet=0,idleAnswers=0,advanced=false
  const recent=new Set()
  const committed=new Set(goal?.committed||[])
  return {
    permits(tool,digest){
      if(timed&&(tool==='Write'||tool==='Edit')&&committed.has(digest))
        throw Error('本次定时任务已有相同写入的成功回执，已停止重复操作。请核对文件。')
      if(!goal||!durable.has(tool)||!committed.has(digest))return true
      return pause(goal,'duplicate')
    },
    observe(tool,digest,result,failed=false){
      if(timed&&!failed&&(tool==='Write'||tool==='Edit'))committed.add(digest)
      if(goal?.state!=='active')return
      if(!failed&&durable.has(tool)){
        committed.add(digest)
        if(committed.size>512)committed.delete(committed.values().next().value)
        goal.committed=[...committed]
      }
      if(goal.mode!=='persistent'||goal.verifyOnly)return
      if(failed&&/^用户拒绝了操作/.test(result))return pause(goal,'denied')
      if(failed&&/结果未确认|已发送点击|结果不确定/.test(result))return pause(goal,'uncertain')
      const sig=createHash('sha256').update(tool+'|'+digest+'|'+String(result)).digest('hex')
      if(!failed&&tool!=='GoalStatus'&&!recent.has(sig)){
        recent.add(sig)
        if(recent.size>96)recent.delete(recent.values().next().value)
        quiet=0;advanced=true
      }else if(++quiet>=8)pause(goal,'stalled')
    },
    follow(){
      if(!goal?.verifyOnly&&goal?.mode==='persistent'&&goal.state==='active'){
        idleAnswers=advanced?0:idleAnswers+1
        advanced=false
        if(idleAnswers>=3)return pause(goal,'stalled')
      }
      return proceed(goal)
    }
  }
}
export function finishGoal(t){
  const g=t.goal
  if(!g)return
  g.elapsed+=t.start?Math.max(0,t.end-t.start):0
  // Live jobs already have path-normalized, independently checked receipts.
  if(!g.projectStamp&&t.artifacts?.length){
    const verified=new Map((g.receipts||[]).map(a=>[a.file,a]))
    for(const a of t.artifacts){
      verified.delete(a.file)
      if(a.verified&&a.sha256)verified.set(a.file,{file:clean(a.file),bytes:a.bytes,sha256:a.sha256})
    }
    g.receipts=[...verified.values()].slice(-128)
  }
  if(g.reason==='changed')return pause(g,'changed')
  if(g.verifyOnly){
    const tools=(t.items||[]).filter(i=>i.kind==='tool')
    const denied=tools.some(i=>i.denied)
    const complete=t.status==='done'&&!denied&&g.reason!=='blocked'&&
      tools.some(i=>['Read','Glob','Grep'].includes(i.tool))&&
      tools.every(i=>i.done&&!i.failed&&['Read','Glob','Grep','GoalStatus'].includes(i.tool))
    if(complete)return pause(g,'checked')
    return pause(g,denied||g.checkpoint==='denied'?'denied':'uncertain')
  }
  if(t.items?.some(i=>i.kind==='tool'&&!i.done&&!i.denied&&!['Read','Glob','Grep','GoalStatus','Discover','Environment'].includes(i.tool)))pause(g,'uncertain')
  else if(t.status==='stopped')pause(g,'stopped')
  else if(t.items?.some(i=>i.kind==='tool'&&i.denied))pause(g,'denied')
  else if(t.status!=='done')pause(g,g.reason||'error')
  else if(g.state==='active')pause(g,g.reason||'incomplete')
}
