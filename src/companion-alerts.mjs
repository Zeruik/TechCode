import {digest} from './task-ledger.mjs'
import {destinationMatches} from './phone-route.mjs'

// Opaque identifiers stay inside the authenticated channel. The OS notification
// uses a fixed category, never an assistant response, path, screenshot or title.
const terminal=new Set(['done','error'])
const maxBatch=16
export function startNotices(host,s){
  if(!s.notices||!s.confirmed||s.noticeSince)return
  try{
    const cursor=host.store.ledger.head()
    if(!Number.isSafeInteger(cursor))return
    s.noticeSince=Date.now()
    s.noticeSeq=cursor
  }catch{/* Notifications cannot block pairing or chat. */}
}

export function acceptNotices(s,ack){
  const batch=s.noticeBatch
  if(!batch||ack!==batch.via)return
  s.noticeSeq=batch.cursor
  s.noticeBatch=null
  s.noticeSeen??=new Set()
  for(const n of batch.items)s.noticeSeen.add(n.key)
  while(s.noticeSeen.size>256)s.noticeSeen.delete(s.noticeSeen.values().next().value)
}

function resolve(host,s,id){
  const row=host.store.history.get(id)
  if(!row||row.archived||host.store.uncommitted?.has(id))return
  const p=[...s.ports.values()].find(p=>p.allowed(id)&&p.valid())
  if(!p)return
  const c=host.jobs.get(id)?.chat||host.store.get(id)
  if(!c||c.archived||c.project!==p.root||!!c.standalone!==!!p.standalone)return
  return {c,p}
}

function notice(s,view,t,kind,detail=''){
  const {c,p}=view
  return {kind,key:digest(['notice-v1',s.device,c.id,t.id,kind,detail]),thread:c.id,project:p.project,home:!!c.phoneHome}
}

// Failures before dispatch never have a turn. Match the exact persisted
// occurrence, not the most recent message or a plan with a similar title.
function failedStart(host,view,run){
  const c=view?.c
  return !!(c&&host.timers?.rows?.some(({history,config})=>{
    const h=history?.[0]
    return h?.failedStart===run&&h.status==='error'&&!h.chat&&!h.turn&&
      config.chat===c.id&&config.project===c.project&&destinationMatches(c,config)
  }))
}

function newBatch(host,s){
  const cached=new Map()
  const get=id=>{
    if(!cached.has(id))cached.set(id,resolve(host,s,id))
    return cached.get(id)
  }
  const {events,cursor,reset}=host.store.ledger.list(s.noticeSeq,id=>{
    const row=host.store.history.get(id)
    return row&&!row.archived
  })
  const items=[],batchKeys=new Set(),starts=[]
  let through=cursor
  if(!reset){
    for(const event of events){
      const before=event.state==='schedule-failed'
      if(event.at<s.noticeSince||!before&&!terminal.has(event.state))continue
      const view=get(event.thread)
      if(!view)continue
      let n
      if(before){
        if(!failedStart(host,view,event.turn))continue
        starts.push({thread:event.thread,run:event.turn})
        n={...notice(s,view,{id:event.turn},'failed','schedule'),scheduled:true,beforeStart:true}
      }else{
        const t=view.c.turns.findLast(r=>r.id===event.turn)
        if(!t||t.status!==event.state||t.transferred||t.borrowed||!Number.isSafeInteger(t.end)||
            t.end<s.noticeSince||t.end>event.at||event.at-t.end>120000||
            !(t.timer||view.c.phoneHome||t.companion===s.device))continue
        n=notice(s,view,t,t.status==='error'?'failed':t.timer?'scheduled':'message')
        if(t.timer&&t.status==='error')n.scheduled=true
      }
      if(batchKeys.has(n.key)||s.noticeSeen?.has(n.key))continue
      batchKeys.add(n.key);items.push(n)
      if(items.length===maxBatch){through=event.seq;break}
    }
  }
  if(!items.length&&!reset){s.noticeSeq=cursor;return}
  const via=digest(['notify-v1',s.device,s.noticeSince,s.noticeSeq,through,items.map(n=>n.key)])
  return {via,items,cursor:through,starts,...(reset?{sync:true}:{})}
}

export function notices(host,s){
  if(!s.notices||!s.confirmed||!host.active(s)||!s.noticeSince)return
  try{
    // Never reuse cached addresses after a scope change or deletion.
    if(s.noticeBatch?.items.some(n=>resolve(host,s,n.thread)?.p.project!==n.project)||
        s.noticeBatch?.starts?.some(n=>!failedStart(host,resolve(host,s,n.thread),n.run)))s.noticeBatch=null
    if(!s.noticeBatch&&host.store.ledger.head()!==s.noticeSeq)s.noticeBatch=newBatch(host,s)
    const live=[]
    if(s.control)for(const [id,entry] of host.jobs.entries){
      const t=entry.chat.turns.at(-1)
      if(t?.companion!==s.device||t.timer||entry.job?.controller?.signal.aborted||
         !['queued','running','approval'].includes(t.status))continue
      const view=resolve(host,s,id)
      if(!view)continue
      const request=entry.job?.requests?.[0]
      live.push(notice(s,view,t,request?'approval':'running',request?.callId||''))
      if(live.length>=8)break
    }
    const batch=s.noticeBatch
    return {v:1,live,...(batch?{via:batch.via,items:batch.items,...(batch.sync?{sync:true}:{})}:{})}
  }catch{return}
}
