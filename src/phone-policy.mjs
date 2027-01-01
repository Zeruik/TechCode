import {randomUUID} from 'node:crypto'
import {ordinaryWrite} from './ordinary-write.mjs'
import {completedRun} from './run-projection.mjs'
import {omitNotes} from './turn-privacy.mjs'
import {hasSecret,redact} from './providers.mjs'

const sensitive=/(?:password|passwd|密码|口令|token|authorization|api[_ -]?key|secret(?:[_ -]?key)?|private[_ -]?key|密钥|cookie)[\\'"”’\s]*[:：=]|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i
export function safe(value,length=500){
  const text=String(value||''),at=text.search(sensitive)
  return redact(at<0?text:text.slice(0,at)+'[隐藏]').slice(0,length).replace(/[\ud800-\udbff]$/,'')
}
export const writable=q=>q&&!q.linked&&!q.worker&&['Write','Edit'].includes(q.tool)&&q.patch&&
  ordinaryWrite(q.summary,q.patch)&&safe(q.summary)===q.summary&&/\.(txt|md|csv|tsv|rst)$/i.test(q.summary)&&
  JSON.stringify(q.patch).length<6000&&!hasSecret(JSON.stringify(q.patch))&&
  [q.patch.before,q.patch.after].every(v=>v==null||safe(v,6000)===v)

// An interrupted worker may have consumed an insert before its last disk
// checkpoint. Recover uncertain text for review, without a resumable route.
export function holdInserts(chat,turn,uncertain=false){
  if(!turn.companion||!Array.isArray(turn.inserts))return
  const held=turn.inserts.filter(i=>!i.used&&i.device===turn.companion)
  if(!held.length)return
  turn.inserts=turn.inserts.filter(i=>!held.includes(i))
  for(const row of held){
    if(uncertain){delete row.route;row.review=true}
    else row.unusedInsert=true
  }
  chat.followups=[...held,...(chat.followups||[])]
  chat.paused=true
}

export function mobileMode(chat){
  // A background run may be read-only even when the inbox allows documents.
  // It may also have a write grant of its own. Neither changes later sends.
  const last=chat.turns.findLast(t=>!t.timer)
  return (chat.options?.mode??last?.mobileWorkMode??last?.mode)==='review'?'review':'read'
}
// Desktop and phone consent intersect. Neither grants a shell, remote control,
// arbitrary file access or permission to approve a different device's turns.
export function phonePolicy(chat,trusted,device){
  const mode=mobileMode(chat)
  const choices=['read']
  if(mode==='review'){
    choices.push('ask')
    if(trusted)choices.push('assist','auto')
  }
  // Keep the last work selection even after intervening read-only chats.
  // The dedicated thread can start at the highest scope approved on this PC.
  const prior=chat.turns.findLast(t=>!t.transferred&&!t.timer&&
    (chat.phoneHome?t.companion===device&&(!t.chatOnly||t.phoneAuto===1):!t.chatOnly))
  const saved=prior?.companion===device&&prior.phoneTrusted===trusted?prior.phoneAccess:
    chat.phoneHome&&trusted&&!chat.handoff?'auto':undefined
  return {choices,current:choices.includes(saved)?saved:mode==='read'?'read':'ask',trusted}
}
export function phoneIdentity(chat,t){
  return JSON.stringify([t.companion,chat.id,chat.project,t.sourceProvider||chat.provider,t.model,t.relay,t.localService?.url])
}
export function mayRemember(chat,t,q){
  return !!(t.companion&&t.phoneTrusted&&!t.chatOnly&&!t.plan&&t.mode==='review'&&
    chat.options?.mode!=='read'&&writable(q))
}
// Copy only text already shared with this phone. Never import an older task's
// capabilities, filenames, attachments, role instructions or tool output.
const eligible=t=>!t.borrowed&&!omitNotes(t)&&!t.timer&&!t.originProject&&completedRun(t)
export const canHandoff=chat=>chat.turns.slice(-8).some(eligible)
export function handoffTurns(chat){
  return chat.turns.slice(-8).filter(eligible).map(t=>({
    id:randomUUID(),at:t.at,status:'done',model:t.model,effort:t.effort,mode:'read',
    sourceProvider:t.sourceProvider||chat.provider,transferred:true,
    prompt:safe(t.prompt,1600),files:[],media:[],
    items:[{kind:'text',content:safe((t.items||[]).filter(i=>i.kind==='text'&&!i.worker).map(i=>i.content).join('\n'),4200)}]
  }))
}
export function phoneNotes(chat,prefs){
  if(prefs.autoNotes===false||!chat.notes?.length)return ''
  const current=chat.turns.at(-1)
  const scope=t=>!chat.phoneHome||!current?.phoneAuto||t.companion===current.companion&&
    (t.sourceProvider||chat.provider)===(current.sourceProvider||chat.provider)
  const noted=new Set(chat.notes.map(n=>n.turn))
  const ids=new Set(chat.turns.filter(t=>noted.has(t.id)&&scope(t)&&!omitNotes(t)&&t.chatOnly&&
    t.companion&&!t.originProject&&!t.chatSearch&&completedRun(t)).map(t=>t.id))
  return chat.notes.filter(n=>ids.has(n.turn)&&prefs.noteBlocks?.[chat.id]?.[n.turn]!=='all'&&n.local&&!hasSecret(n.local)).map(n=>safe(n.local,500)).join('\n').slice(0,4000)
}
