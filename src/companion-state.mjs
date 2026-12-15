import {petRequest} from './pet-request.mjs'
import {effortFor,displayModel,redact,toolName,providers} from './providers.mjs'
import {teamKey,policyFor,leadFor} from './team.mjs'
import {localStamp} from './local-profile.mjs'

export const petSizes={small:70,normal:96,large:128}
export const petLabels={small:'小',normal:'中',large:'大'}
export function petOptions(raw={}){
  const point=raw.position
  const position=point&&[point.x,point.y].every(n=>Number.isInteger(n)&&Math.abs(n)<100000)?{x:point.x,y:point.y}:null
  return {enabled:raw.enabled!==false,top:raw.top!==false,stay:raw.stay!==false,
    preview:raw.preview===true,bar:raw.bar!==false,size:Object.hasOwn(petSizes,raw.size)?raw.size:'normal',position}
}
const fit=(value,min,max)=>Math.round(Math.max(min,Math.min(value,max)))
export function catBounds(area,point,size,loose=false){
  const side=Math.min(petSizes[size],area.width,area.height)
  const width=Math.min(area.width,344),height=Math.min(area.height,side+122)
  const right=area.x+area.width-width,bottom=area.y+area.height-height
  // The 344px window reserves room for bubbles, but the avatar is centered and
  // much narrower. Allow the window to overhang by that empty margin so the
  // visible cat can actually touch the screen edge instead of an invisible wall.
  const pad=loose?Math.floor((width-side)/2):0
  return {x:fit(point?.x??right-12,area.x-pad,right+pad),y:fit(point?.y??bottom-22,area.y,bottom),width,height}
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
    ...(s.provider==='relay'?{relay:s.relay}:{}),...(s.provider==='local'?{localStamp:localStamp(s)}:{}),
    mode:s.mode,access:s.access||'default',effort:effortFor(s).value,last:s.current?.turns.at(-1)?.id??null,
    options:JSON.stringify([s.teams?.[teamKey(s)],policyFor(s),leadFor(s),s.folders?.[s.project]||[]])}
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
  return {status:own?.status||'',reason:own?.reason||'',start:own?.start,waiting:own?.waiting||0,count:requests.length,
    target:own?.status==='approval'?chat:requests[0]?.id}
}
export function taskNotices(pool,last,preview){
  const tasks=pool.slice().sort((a,b)=>Number(b.status==='approval')-Number(a.status==='approval'))
  if(last&&!tasks.some(t=>t.id===last.id))tasks.push(last)
  return tasks.map(t=>({id:t.id,turn:t.turn,start:t.start,end:t.end,status:t.status,
    title:preview?redact(t.title).slice(0,70):'',text:preview?redact(t.reply).slice(0,90):''}))
}
export function clockText(start,end=Date.now()){
  if(!Number.isFinite(start)||!Number.isFinite(end))return ''
  const sec=Math.max(0,Math.floor((end-start)/1000)),pad=n=>String(n).padStart(2,'0')
  return (sec>=3600?Math.floor(sec/3600)+':':'')+pad(Math.floor(sec/60)%60)+':'+pad(sec%60)
}
export function favorites(s){
  return Object.keys(providers).flatMap(id=>{
    const current=s.models[id],items=s.catalog?.[id]?.items||[]
    if(!current||id!=='local'&&s.provider!==id&&!s.saved?.[id]&&!['openai','deepseek'].includes(id))return []
    const extra=id==='deepseek'&&s.saved?.[id]?items.slice(0,3).map(m=>m.id):[]
    return [...new Set([current,...extra])].map(model=>({id,model,
      ready:id==='local'?s.local.includes(model):!!s.saved?.[id],
      title:displayModel(model,items.find(m=>m.id===model))}))
  })
}
export function brief(s){
  const curr=scope(s),turns=s.current?.turns||[],{meta,list,defaultValue}=effortFor(s)
  return {scope:curr,request:petRequest(s.pending?.[0]),language:s.language,standalone:!!s.standalone,projectTitle:s.standalone?'独立对话':s.projectTitles?.[s.project]?.title,theme:s.theme,palette:s.palette,voice:s.voice,lead:leadFor(s),title:s.current?.title||'新对话',engine:!!s.engine,
    display:displayModel(curr.model,meta),choices:favorites(s),efforts:list,defaultEffort:defaultValue,
    connected:curr.provider==='local'?s.local.includes(curr.model):!!s.saved[curr.provider],
    more:turns.length>8,turns:turns.slice(-8).map(briefTurn),pool:quickPool(s.pool,curr.chat)}
}

// A synchronous tool can notify the renderer before the original send()
// promise resolves. Merge the reply, retaining a later stop or phase change.
function showTurn(state,delta){
  if(!state?.current||delta.chatId!==state.chat||state.current.turns.at(-1)?.id!==delta.turn.id)return state
  const current={...state.current,turns:[...state.current.turns.slice(0,-1),delta.turn]}
  if('compression' in delta)current.compression=delta.compression
  return {...state,current,pending:delta.pending}
}
export function reconcileWindowState(previous,change){
  if(change?.type==='turn'){
    if(!previous||previous.taskSeq>=change.taskSeq)return previous
    // A direct action can already be awaiting approval while a new chat's
    // first snapshot is in flight. Keep one delta until a snapshot catches up.
    return {...showTurn(previous,change),taskSeq:change.taskSeq,latestTurn:change}
  }
  let next=typeof change==='function'?change(previous):change
  if(!next||next===previous)return next
  if(previous?.snapshotSeq>next.snapshotSeq)return previous
  if(previous?.computerRevision>next.computerRevision)
    next={...next,computerRevision:previous.computerRevision,computerActive:previous.computerActive}
  if(previous?.latestTurn?.taskSeq>next.taskSeq){
    const delta=previous.latestTurn
    next={...showTurn(next,delta),taskSeq:delta.taskSeq,latestTurn:delta}
  }
  return next
}
