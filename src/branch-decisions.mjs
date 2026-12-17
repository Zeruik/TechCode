import {reusable,revision,scope} from './fork-lineage.mjs'

// Source content never becomes another stored message or a replayable tool.
// All resolution stays one hop deep, including sibling-to-sibling references.
const expired='来源、范围或目标版本已变化，请重新预览。'
const stop=()=>{throw Error(expired)}
const visible=t=>reusable(t)&&!t.borrowed
const row=(chat,id)=>chat.turns.find(t=>t.id===id)
const refText=(t,part)=>part==='prompt'?t.prompt:
  (t.items||[]).filter(i=>i.kind==='text'&&!i.worker).map(i=>i.content).join('\n')
const stamp=t=>revision([t.id,t.at,refText(t,'prompt'),refText(t,'reply')])
const items=c=>c.decisions||[]
function anchors(source,dest){
  const f=source?.fork
  if(!dest||!f||f.schema!==1||source.id===dest.id||source.archived||dest.archived||
     scope(source)!==f.scope||scope(dest)!==f.scope)stop()
  const base=row(source,f.turn),other=row(dest,f.turn)
  if(dest.id!==f.chat&&!(dest.fork?.schema===1&&dest.fork.chat===f.chat&&dest.fork.turn===f.turn&&dest.fork.epoch===f.epoch))stop()
  if(!base?.borrowed||!reusable(base)||!reusable(other)||stamp(base)!==stamp(other))stop()
  return base
}
function documentAt(db,dest,event,cache){
  if(event.revoked||!event.epoch||db.prefs.forkKeys?.[event.source]!==event.epoch||
    event.destination!==dest.id||event.scope!==scope(dest)||event.targetEpoch!==db.prefs.forkKeys?.[dest.id])stop()
  if(!cache.has(event.source))cache.set(event.source,db.get(event.source,0,true))
  const source=cache.get(event.source),base=anchors(source,dest),t=row(source,event.turn)
  if(!visible(t)||stamp(t)!==event.stamp||stamp(base)!==event.anchor)stop()
  const excerpt=refText(t,event.part).slice(event.start,event.start+event.length)
  if(!excerpt||revision(excerpt)!==event.hash)stop()
  return {id:event.id,at:event.at,source:source.id,turn:t.id,part:event.part,excerpt}
}
export function readDecisions(db,dest){
  const cache=new Map(),current=[]
  for(const e of items(dest)){
    if(e.revoked)continue
    try{current.push(documentAt(db,dest,e,cache))}catch{current.push({id:e.id,expired:true})}
  }
  return current
}
// Only exact, non-overlapping excerpts of the chosen turn are eligible.
// A batch stores offsets and fingerprints and commits in one transcript save.
function selection(t,a){
  if(!['add','replace'].includes(a.mode)||!visible(t))stop()
  const extra=a.extra===undefined?[]:a.extra
  if(!Array.isArray(extra)||extra.length>3||extra.length&&a.mode!=='add')stop()
  const result=[]
  for(const pick of [a,...extra]){
    if(!pick||!['prompt','reply'].includes(pick.part))stop()
    const {part,text}=pick
    const start=typeof text==='string'&&text.trim()&&text.length<=500?refText(t,part).indexOf(text):-1
    if(start<0)throw Error('请从这条消息原文中摘取 1–500 字。')
    if(result.some(p=>p.part===part&&p.start<start+text.length&&start<p.start+p.text.length))
      throw Error('两段引用有重叠，请重新选择。')
    result.push({part,text,start})
  }
  return result
}
function draft(db,source,a){
  if(source?.fork?.schema!==1||source.archived)stop()
  const t=row(source,a.turn),quotes=selection(t,a)
  const dest=db.get(a.target),base=anchors(source,dest)
  const before=readDecisions(db,dest),replacing=a.mode==='replace'?before.find(v=>v.id===a.replace&&!v.expired):null
  if(a.mode==='replace'&&!replacing)stop()
  const common={source:source.id,epoch:source.fork.epoch,turn:t.id,stamp:stamp(t),
    destination:dest.id,scope:scope(dest),anchor:stamp(base),replace:replacing?.id||null}
  const events=quotes.map(({part,text,start})=>({...common,part,start,length:text.length,hash:revision(text)}))
  const same=e=>!e.revoked&&e.source===source.id&&e.turn===t.id&&e.stamp===common.stamp&&
    events.some(item=>e.part===item.part&&e.hash===item.hash)
  if(items(dest).some(same))throw Error('已引用这段内容。')
  const kept=before.filter(v=>v.id!==common.replace)
  const characters=kept.filter(v=>!v.expired).map(v=>v.excerpt).concat(quotes.map(q=>q.text)).join('\n').length
  if(kept.length+quotes.length>12||characters>1500)
    throw Error('本对话的引用已满。请先移除不用的引用。')
  const latest=dest.turns.findLast(visible)
  const receipt=revision([events,db.prefs.forkKeys?.[source.id],db.prefs.forkKeys?.[dest.id],source.updated,
    dest.updated,dest.title,dest.turns.at(-1)?.id,latest?stamp(latest):null,dest.memory,items(dest),before])
  return {dest,events,preview:{receipt,title:dest.title,anchor:refText(base,'reply').slice(0,300),
    current:latest?refText(latest,'reply').slice(0,300):'',before,excerpt:a.text,selection:quotes.map(({part,text})=>({part,text}))}}
}
export function decisionAction(db,a,busy=()=>false){
  const here=db.get(db.prefs.chat)
  if(!here||here.id!==a.chat||here.archived)stop()
  const idle=c=>{
    if(busy(c.id)||c.followups?.length||['running','queued'].includes(c.turns.at(-1)?.status))
      throw Error('请等两边的任务和排队消息处理完毕。')
  }
  if(a.action==='remove'){
    idle(here)
    const e=items(here).find(e=>e.id===a.id)
    if(!e)stop()
    if(!e.revoked){e.revoked=Date.now();here.compression=null;db.save(here)}
    return {removed:true}
  }
  const f=here.fork
  if(f?.schema!==1||!visible(row(here,a.turn)))stop()
  if(a.action==='targets'){
    const results=[]
    for(const r of db.history.values()){
      if(r.project!==here.project||!!r.standalone!==!!here.standalone||r.archived||r.id===here.id||
        (r.id!==f.chat&&r.parent!==f.chat))continue
      try{
        const c=db.get(r.id,0,true)
        anchors(here,c)
        results.push({id:c.id,title:c.title,parent:c.id===f.chat,refs:readDecisions(db,c).filter(v=>!v.expired)})
      }catch{}
    }
    return results.sort((x,y)=>Number(y.parent)-Number(x.parent))
  }
  idle(here)
  if(a.action==='commit'){
    const dest=db.get(a.target)
    anchors(here,dest)
    const seen=items(dest).find(e=>e.id===a.receipt)
    if(seen){
      const quotes=selection(row(here,a.turn),a),cache=new Map()
      if((seen.batchSize||1)!==quotes.length)stop()
      for(const [i,{part,text}] of quotes.entries()){
        const e=i?items(dest).find(v=>v.id===revision([a.receipt,i])):seen
        if(!e||e.source!==here.id||e.turn!==a.turn||e.hash!==revision(text)||e.part!==part||
          (e.replace||null)!==(a.mode==='replace'?a.replace:null)||documentAt(db,dest,e,cache).excerpt!==text)stop()
      }
      return {id:seen.id,duplicate:true}
    }
  }
  const {dest,events,preview}=draft(db,here,a)
  idle(dest)
  if(a.action==='preview')return preview
  if(a.action!=='commit'||a.receipt!==preview.receipt)stop()
  const at=Date.now()
  for(const [i,event] of events.entries()){
    if(event.replace)items(dest).find(e=>e.id===event.replace).revoked=at
    event.id=i?revision([preview.receipt,i]):preview.receipt
    if(events.length>1)event.batchSize=events.length
    event.at=at
    event.epoch=db.prefs.forkKeys?.[here.id]
    event.targetEpoch=db.prefs.forkKeys?.[dest.id]
    if(!event.epoch||!event.targetEpoch)stop()
  }
  // Keep a bounded set of tombstones. A receipt hashes the pre-commit list,
  // so late requests for an evicted tombstone still fail the revision check.
  let discard=Math.max(0,items(dest).length+events.length-200)
  dest.decisions=items(dest).filter(e=>!e.revoked||discard--<=0).concat(events)
  dest.compression=null
  db.save(dest)
  return {id:preview.receipt,duplicate:false}
}
