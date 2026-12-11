import {randomUUID} from 'node:crypto'
import {hasSecret} from './providers.mjs'

export function startGoal(input,chat){
  const {text,limit,previous}=input
  const prior=chat?.turns?.findLast(t=>t.goal)?.goal
  if(typeof text!=='string'||!text.trim()||text.length>6000||hasSecret(text)||
     !Number.isInteger(limit)||limit<0||limit>10||
     previous&&(!prior||prior.id!==previous||!['paused','review'].includes(prior.state)))throw Error('请检查目标和自动继续次数。')
  return {id:randomUUID(),text:text.trim(),limit:previous?Math.max(limit,prior.used):limit,used:previous?prior.used:0,state:'active',steps:previous?prior.steps.slice(-48):[],elapsed:previous?prior.elapsed:0}
}
export function report(goal,{state,evidence}){
  if(goal.state!=='active'||!['active','paused','review'].includes(state)||typeof evidence!=='string'||
    !evidence.trim()||hasSecret(evidence)||evidence.length>1600)throw Error('请提供进度、阻碍或验收证据。')
  goal.state=state
  goal.steps=[...goal.steps.slice(-63),{state,evidence,at:Date.now()}]
}
export function proceed(goal){
  if(goal?.state!=='active'||goal.used>=goal.limit)return false
  goal.used++
  return true
}
export function finishGoal(t){
  if(!t.goal)return
  t.goal.elapsed+=t.start?Math.max(0,t.end-t.start):0
  if(t.status!=='done'||t.goal.state==='active')t.goal.state='paused'
}
