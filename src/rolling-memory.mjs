import {omitNotes,availableNotes} from './turn-privacy.mjs'
import {hasSecret,providers,relayURL} from './providers.mjs'
import {endpointKey} from './local-profile.mjs'
import {disputedCompletion,completedRun} from './run-projection.mjs'

// Filter at the point of use. The historical note and the user's manual
// memories remain intact. Only replay turns referenced by current notes.
function usableNotes(chat){
  const notes=availableNotes(chat)
  if(!notes.length)return notes
  const ids=new Set(notes.map(n=>n.turn))
  for(const t of chat.turns||[])if(ids.has(t.id)&&disputedCompletion(t))ids.delete(t.id)
  return notes.filter(n=>ids.has(n.turn))
}

const bindings=new WeakMap()
function target(provider,connection){
  try{
    if(provider==='local')return connection?.localService?endpointKey(connection.localService):null
    if(provider==='relay')return relayURL(connection?.relay)
    return typeof provider==='string'&&Object.hasOwn(providers,provider)?provider:null
  }catch{return null}
}
// Resolve each note against its originating turn, including after a restart.
// Do not put endpoints into history rows, saved notes or renderer payloads.
export function indexNotes(chat){
  const notes=usableNotes(chat)
  if(notes.length&&(chat.provider==='local'||chat.provider==='relay')){
    const byId=new Map(notes.map(n=>[n.turn,n]))
    for(const n of notes)bindings.delete(n)
    for(const turn of chat.turns){
      const n=byId.get(turn.id)
      if(!n?.shared||turn.transferred||turn.borrowed||turn.chatOnly||turn.status!=='done')continue
      const key=target(chat.provider,turn)
      if(key)bindings.set(n,key)
    }
  }
  return notes
}

// Extractive notes only. No second model request and no attachment/tool bodies.
function excerpt(value,n){
  if(typeof value!=='string'||hasSecret(value)||/密码|口令|密钥|验证码|令牌|私钥|隐私|私密|不(?:要)?(?:记住|记录|共享)|仅(?:限)?(?:本|当前)对话|password|secret|bearer|api[_ -]?key|token|authorization|cookie|https?:\/\/|[\w.-]+@[\w.-]+|[a-z]:[\\/]|[a-z0-9+/=_-]{28,}|\d{10,}/i.test(value))return ''
  const text=value.replace(/[\s\u0000-\u001f]+/g,' ').trim()
  return text.length<=n?text:text.slice(0,n-1).replace(/[\ud800-\udbff]$/,'')+'…'
}
function bounded(lines,max){
  const result=[]
  let left=max
  for(const line of new Set(lines.filter(Boolean))){
    if(line.length>left)continue
    result.push(line);left-=line.length+1
  }
  return result.join('\n')
}
export function updateNotes(chat,t,prefs){
  if(t.borrowed||omitNotes(t)||prefs?.autoNotes===false||t.timer||t.originProject||!completedRun(t))return
  const prompt=excerpt(t.prompt,120).replace(/(?:^|[，,。；;\n])\s*(?:请)?(?:这次|本次|本轮)?(?:只需?|仅需?)?(?:回复|回答|输出|返回|reply only|respond only).*/iu,'').trim()
  if(!prompt||/^(?:谢谢|好的?|继续|你好|ok|thanks)[!！。]*$/i.test(prompt))return
  const reply=excerpt(t.items.findLast(i=>i.kind==='text')?.content,180)
  const files=t.items.filter(i=>i.kind==='tool'&&i.done&&!i.failed&&['Write','Edit','CreateOffice','CreateVideo'].includes(i.tool))
    .map(i=>excerpt(i.summary,100)).filter(Boolean).slice(-3)
  const topic='任务：'+prompt+(files.length?' · 写入记录：'+files.join('、'):'')
  const share=files.length||!/[?？]$/.test(prompt)
  const local=topic+(reply?' · 回复摘要：'+reply:'')
  const prev=(chat.notes||[]).filter(r=>r.turn!==t.id&&r.local!==local)
  const next=[{turn:t.id,at:t.end,local,shared:t.chatOnly||chat.fork?.schema===1||chat.citations?.length||chat.standalone||!share?'':topic,root:chat.standalone?null:chat.project},...prev]
  let left=4000
  chat.notes=next.filter(r=>{if(r.local.length>left)return false;left-=r.local.length+1;return true})
}
export function effectiveNotes(store,chat){
  const p=store.prefs,root=chat?.project??p.project,solo=chat?.fork?.schema===1||(chat?.standalone??p.standalone)
  const manual=chat?.memory||'',project=solo?'':p.memories?.[root]||''
  const recent=[]
  const local=usableNotes(chat).filter(r=>p.noteBlocks?.[chat?.id]?.[r.turn]!=='all')
  const own=new Set(local.map(r=>r.turn))
  // A project may have conversations with many hosts. The executing turn,
  // not the foreground tab, determines which automatic excerpts it may see.
  const provider=chat?.provider??p.provider,last=chat?.turns?.at(-1)
  const profile=last&&!last.transferred?last:chat?.options
  const receiver=target(provider,chat?.provider?profile:p)
  const custom=provider==='local'||provider==='relay'
  if(!solo&&receiver&&p.autoNotes!==false)for(const row of store.history.values()){
    if(row.provider!==provider||row.standalone||row.project!==root||row.archived)continue
    for(const note of store.notes?.get(row.id)||[]){
      // A cached copy cannot reintroduce a rejected excerpt from the active
      // chat under project memory while its index is catching up.
      if(row.id===chat?.id&&!own.has(note.turn))continue
      if(custom&&bindings.get(note)!==receiver)continue
      if(note.root===root&&note.shared&&!p.noteBlocks?.[row.id]?.[note.turn])recent.push(note)
    }
  }
  const roll=(fixed,lines)=>bounded(lines,4000-fixed.length-(fixed?1:0))
  const shared=roll(project,recent.sort((a,b)=>b.at-a.at).map(r=>r.shared))
  const imported=(chat?.citations||[]).filter(r=>r.excerpt).map(r=>'已确认引用：'+r.excerpt)
  const personal=roll(manual,[...imported,...(p.autoNotes===false?[]:local.map(r=>r.local))])
  const others=roll(project,recent.filter(r=>!own.has(r.turn)).map(r=>r.shared))
  return {shared,personal,memory:[project,others].filter(Boolean).join('\n'),chatMemory:[manual,personal].filter(Boolean).join('\n')}
}
