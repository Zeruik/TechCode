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
function draft(db,source,a){
  if(source?.fork?.schema!==1||source.archived)stop()
  const t=row(source,a.turn)
  if(!visible(t)||!['prompt','reply'].includes(a.part))stop()
  const value=refText(t,a.part),start=value.indexOf(a.text)
  if(typeof a.text!=='string'||!a.text.trim()||a.text.length>500||start<0)throw Error('请从这条消息原文中摘取 1–500 字。')
  const dest=db.get(a.target),base=anchors(source,dest)
  if(!['add','replace'].includes(a.mode))stop()
  const before=readDecisions(db,dest),replacing=a.mode==='replace'?before.find(v=>v.id===a.replace&&!v.expired):null
  if(a.mode==='replace'&&!replacing)stop()
  const event={source:source.id,epoch:source.fork.epoch,turn:t.id,stamp:stamp(t),part:a.part,
    start,length:a.text.length,hash:revision(a.text),destination:dest.id,scope:scope(dest),
    anchor:stamp(base),replace:replacing?.id||null}
  const same=e=>!e.revoked&&e.source===source.id&&e.turn===t.id&&e.part===a.part&&e.hash===event.hash&&e.stamp===event.stamp
  if(items(dest).some(same))throw Error('已引用这段内容。')
  if(items(dest).length>=200||before.length-(replacing?1:0)>=12||
    before.filter(v=>!v.expired&&v.id!==event.replace).reduce((n,v)=>n+v.excerpt.length+1,a.text.length)>1500)
    throw Error('本对话的引用已满。请先移除不用的引用。')
  const latest=dest.turns.findLast(visible)
  const receipt=revision([event,db.prefs.forkKeys?.[source.id],db.prefs.forkKeys?.[dest.id],source.updated,
    dest.updated,dest.title,dest.turns.at(-1)?.id,latest?stamp(latest):null,dest.memory,items(dest),before])
  return {dest,event,preview:{receipt,title:dest.title,anchor:refText(base,'reply').slice(0,300),
    current:latest?refText(latest,'reply').slice(0,300):'',before,excerpt:a.text}}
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
      if(seen.source!==here.id||seen.turn!==a.turn||seen.hash!==revision(a.text)||seen.part!==a.part||
        (seen.replace||null)!==(a.mode==='replace'?a.replace:null)||documentAt(db,dest,seen,new Map()).excerpt!==a.text)stop()
      return {id:seen.id,duplicate:true}
    }
  }
  const {dest,event,preview}=draft(db,here,a)
  idle(dest)
  if(a.action==='preview')return preview
  if(a.action!=='commit'||a.receipt!==preview.receipt)stop()
  const at=Date.now()
  if(event.replace)items(dest).find(e=>e.id===event.replace).revoked=at
  event.id=preview.receipt
  event.at=at
  event.epoch=db.prefs.forkKeys?.[here.id]
  event.targetEpoch=db.prefs.forkKeys?.[dest.id]
  if(!event.epoch||!event.targetEpoch)stop()
  dest.decisions=[...items(dest),event]
  dest.compression=null
  db.save(dest)
  return {id:event.id,duplicate:false}
}
