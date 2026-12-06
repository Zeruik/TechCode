import {effortFor,displayModel,redact,toolName,providers} from './providers.mjs'
import {teamKey,policyFor,leadFor} from './team.mjs'

export const petSizes={small:70,normal:96,large:128}
export const petLabels={small:'小',normal:'中',large:'大'}
export function petOptions(raw={}){
  const point=raw.position
  const position=point&&[point.x,point.y].every(n=>Number.isInteger(n)&&Math.abs(n)<100000)?{x:point.x,y:point.y}:null
  return {enabled:raw.enabled!==false,top:raw.top!==false,stay:raw.stay!==false,
    preview:raw.preview===true,bar:raw.bar!==false,size:Object.hasOwn(petSizes,raw.size)?raw.size:'normal',position}
}
const fit=(value,min,max)=>Math.round(Math.max(min,Math.min(value,max)))
export function catBounds(area,point,size){
  const side=Math.min(petSizes[size],area.width,area.height)
  const width=Math.min(area.width,344),height=Math.min(area.height,side+122)
  const right=area.x+area.width-width,bottom=area.y+area.height-height
  return {x:fit(point?.x??right-12,area.x,right),y:fit(point?.y??bottom-22,area.y,bottom),width,height}
}
export function quickBounds(area,cat){
  const width=Math.min(414,area.width),height=Math.min(518,area.height)
  const xMax=area.x+area.width-width,yMax=area.y+area.height-height
  const left=cat.x-width-1,right=cat.x+cat.width+1
  const preferLeft=cat.x+cat.width/2>area.x+area.width/2
  let x=preferLeft?left:right,y=cat.y+cat.height-height+5
  if(left<area.x&&right>xMax){
    x=cat.x+(cat.width-width)/2
    y=cat.y+cat.height/2>area.y+area.height/2?cat.y-height:cat.y+cat.height
  }
  return {x:fit(x,area.x,xMax),y:fit(y,area.y,yMax),width,height}
}

// A versioned scope prevents a stale click in either window from sending into
// a different conversation, provider, project, permission mode, or turn.
export function scope(s){
  return {chat:s.chat,project:s.project,provider:s.provider,model:s.models[s.provider],
    mode:s.mode,access:s.access||'default',effort:effortFor(s).value,last:s.current?.turns.at(-1)?.id??null,
    options:JSON.stringify([s.teams?.[teamKey(s)],policyFor(s),leadFor(s)])}
}
export function matches(expected,received){
  return !!received&&Object.keys(expected).every(k=>expected[k]===received[k])
}
const clip=(str,n)=>redact(str).slice(0,n)+(str?.length>n?'\n… 在主窗口查看完整内容':'')
export function briefTurn(t){
  const lastTool=t.items.findLast(x=>x.kind==='tool')
  const reply=t.items.filter(x=>x.kind==='text').map(x=>x.content).join('\n\n')
  return {id:t.id,prompt:clip(t.prompt,3500),reply:clip(reply,22000),status:t.status,error:t.error?clip(t.error,400):'',
    tool:lastTool?toolName(lastTool.tool):null,files:t.files?.length||0,extensions:t.extensions?.length||0}
}
export function quickPool(pool,chat){
  const own=pool.find(j=>j.id===chat)
  const requests=pool.filter(j=>j.status==='approval')
  return {status:own?.status||'',reason:own?.reason||'',count:requests.length,
    target:own?.status==='approval'?chat:requests[0]?.id}
}
export function favorites(s){
  return Object.keys(providers).flatMap(id=>{
    const current=s.models[id],items=s.catalog?.[id]?.items||[]
    if(!current)return []
    const extra=id==='deepseek'&&s.saved?.[id]?items.slice(0,3).map(m=>m.id):[]
    return [...new Set([current,...extra])].map(model=>({id,model,
      ready:id==='local'?s.local.includes(model):!!s.saved?.[id],
      title:displayModel(model,items.find(m=>m.id===model))}))
  })
}
export function brief(s){
  const curr=scope(s),turns=s.current?.turns||[],{meta,list}=effortFor(s)
  return {scope:curr,projectTitle:s.standalone?'独立对话':s.projectTitles?.[s.project]?.title,theme:s.theme,voice:s.voice,lead:leadFor(s),title:s.current?.title||'新对话',engine:!!s.engine,
    display:displayModel(curr.model,meta),choices:favorites(s),efforts:list,
    connected:curr.provider==='local'?s.local.includes(curr.model):!!s.saved[curr.provider],
    more:turns.length>8,turns:turns.slice(-8).map(briefTurn),pool:quickPool(s.pool,curr.chat)}
}
