import {homeProfile,routeOf} from './phone-route.mjs'
import {displayModel,effortFor,providers,validateModel,visionFor} from './providers.mjs'
import {chatLocal,endpointKey,localEndpoint,savedLocalProfile} from './local-profile.mjs'
import {inspectModel} from './local-transport.mjs'
import {windowFor} from './context.mjs'
import {digest} from './task-ledger.mjs'
import {excludedOnTransfer,continuationTitle} from './model-transfer.mjs'
import {handoffTurns,mobileMode} from './phone-policy.mjs'
import {startGoal} from './goals.mjs'

const reject=()=>{throw Error('电脑上的模型或配对授权已改变，请重新核对。')}
const defaultStamp=chat=>digest([chat.options?.model,chat.options?.effort,chat.options?.localService,chat.options?.relay])
const mobileId=(id,value)=>{
  const model=validateModel(id,value)
  if(model.includes('//')||model.split('/').includes('..'))reject()
  return model
}
const allowedLevels=new Set(['none','enabled','auto','minimal','low','medium','high','xhigh','max','ultra'])

// The desktop owns all endpoints, secrets and model capabilities. A pairing
// authorizes specific connections; a changed credential needs a new pairing.
export class MobileModels{
  constructor(store,catalog,vault,inspect=inspectModel){
    Object.assign(this,{store,catalog,vault,inspect})
    this.scans=new WeakMap()
  }
  // The last catalog request can fail even though a key and a manually
  // chosen model work (for example on a proxy without a /models route).
  // Show these choices, but never turn an empty local install into a model.
  options(id,view){
    const p=this.store.prefs
    if(id==='local')return view.verified.local?view.catalog.local?.items||[]:[]
    if(!view.saved[id]||id==='relay'&&!p.relay)return []
    const items=new Map()
    for(const m of view.catalog[id]?.items||[]){
      try{items.set(mobileId(id,m.id),m)}catch{}
    }
    if(!items.size){
      try{
        const model=mobileId(id,p.models[id])
        if(!items.has(model))items.set(model,{id:model})
      }catch{}
    }
    return [...items.values()]
  }
  connections(view=this.catalog.view()){
    const p=this.store.prefs
    const rows=[]
    for(const [id,provider] of Object.entries(providers)){
      const local=id==='local'
      const items=this.options(id,view)
      if(local?!items.length:!view.saved[id])continue
      const target=local?endpointKey(p.localService):id==='relay'?p.relay:id
      const token=digest([id,target,local?0:this.catalog.epochs[id]||0])
      rows.push({id,name:local?(p.localService?.kind==='compatible'?'本机兼容接口':'本地 · Ollama'):provider.title,token,count:items.length,selectable:items.length>0,
        verified:!!(view.verified[id]&&view.catalog[id]?.items?.length),cached:!!view.catalog[id]?.items?.length})
    }
    return rows
  }
  binding(id){
    const p=this.store.prefs
    return id==='local'?digest([id,endpointKey(p.localService),0]):this.vault.binding(id,p.relay)
  }
  handoff(grants){
    const active=this.connections()
    return grants.flatMap(({id,token})=>{
      const stamp=this.binding(id)
      if(!stamp||!(id==='local'?stamp===token:active.some(row=>row.id===id&&row.token===token)))return []
      return [{id,stamp}]
    })
  }
  reclaim(records){
    const active=this.connections()
    return records.flatMap(({id,stamp})=>{
      if(!stamp||this.binding(id)!==stamp)return []
      const grant=active.find(g=>g.id===id)
      // Wait for local discovery. The menu still requires a live verified
      // model and an exact match on the same endpoint before any dispatch.
      return grant?[grant]:id==='local'?[{id,token:stamp,name:'本机模型'}]:[]
    })
  }
  authorize(control,tokens=[],localToken){
    const rows=this.connections().filter(r=>r.selectable)
    if(control&&localToken!==undefined&&!rows.some(r=>r.id==='local'&&r.token===localToken))reject()
    if(!Array.isArray(tokens)||tokens.some(t=>!rows.some(r=>r.id!=='local'&&r.token===t)))reject()
    const grants=rows.filter(r=>r.id==='local'?control===true:tokens.includes(r.token))
    if(control===true&&!grants.some(r=>r.id==='local'))reject()
    return grants
  }
  // Ollama /api/tags has no reliable thinking or context metadata. The
  // desktop catalog already inspects its selected model. Probe the other
  // models only for an authorized pairing, outside the status/IPC hot path.
  localStamp(p,entry){
    return digest([this.catalog.epochs.local,entry.time,p.models.local,p.localService,p.localContexts])
  }
  async prepareLocal(grants,signal){
    const grant=grants.find(g=>g.id==='local')
    if(!grant||signal.aborted)return
    const p=this.store.prefs,view=this.catalog.view(),entry=view.catalog.local
    if(localEndpoint(p.localService).kind!=='ollama'||
       !this.connections(view).some(g=>g.token===grant.token))return
    const stamp=this.localStamp(p,entry)
    if(this.scans.get(grant)?.stamp===stamp)return
    const scan={stamp,models:new Map(),signal}
    this.scans.set(grant,scan)
    const todo=entry.items.filter(m=>m.id!==p.models.local).slice(0,35)
    const current=()=>!signal.aborted&&this.scans.get(grant)===scan&&this.localStamp(this.store.prefs,entry)===stamp
    const worker=async()=>{
      while(todo.length&&current()){
        const {id}=todo.shift()
        try{
          validateModel('local',id)
          const profile=savedLocalProfile(p.localService,id,p.localContexts)
          const limit=AbortSignal.any([signal,AbortSignal.timeout(4000)])
          const info=await this.inspect(id,profile,limit,entry.items)
          if(current()&&!limit.aborted&&info.id===id&&Array.isArray(info.levels)&&info.levels.length&&
            Number.isSafeInteger(info.localContext)&&info.localContext>0)
            scan.models.set(id,info)
        }catch{/* Skip this model. A shallow listing cannot certify its capabilities. */}
      }
    }
    await Promise.all([worker(),worker()])
  }
  sessionView(grants){
    const view=this.catalog.view(),p=this.store.prefs,entry=view.catalog.local
    const grant=grants.find(g=>g.id==='local')
    if(!grant||!entry||localEndpoint(p.localService).kind!=='ollama')return view
    const scan=this.scans.get(grant)
    const ready=scan&&!scan.signal.aborted&&scan.stamp===this.localStamp(p,entry)
    const items=entry.items.map(m=>m.id===p.models.local?m:ready&&scan.models.get(m.id)).filter(Boolean)
    return {...view,catalog:{...view.catalog,local:{...entry,items}}}
  }
  menu(grants,chat,active,device){
    const p=this.store.prefs,view=this.sessionView(grants),s={...p,...view}
    const last=chat.turns.at(-1)||{},options=active?last:chat.options||last
    const list=[],bindings=[]
    let selection=null,computer=null
    for(const {id,name,token,verified,selectable} of this.connections(view)){
      if(!selectable)continue
      if(!grants.some(g=>g.token===token))continue
      const current=(active?routeOf(chat):chat.provider)===id
      const previous=chat.phoneHome?homeProfile(chat,id):null
      // Never route an old relay/local conversation to a different endpoint.
      if((current||previous)&&(id==='relay'&&(previous||last).relay!==p.relay||
        id==='local'&&endpointKey(previous?.localService||chatLocal(chat))!==endpointKey(p.localService)))continue
      const chosen=current?options.model:p.models[id]
      const items=this.options(id,view)
      const ids=new Set(items.map(m=>m.id))
      const models=[]
      // Bound the encrypted frame, retaining the configured model even on long catalogs.
      for(const model of new Set([chosen,p.models[id],...ids])){
        if(!ids.has(model))continue
        try{mobileId(id,model)}catch{continue}
        const {list:levels,value}=effortFor(s,id,model)
        const valid=[...new Set(levels.filter(l=>allowedLevels.has(l)))]
        if(!valid.length)continue
        if(id===p.provider&&p.models[id]===model)computer={provider:id,model,effort:valid.includes(value)?value:valid[0]}
        const effort=chosen===model&&current&&valid.includes(options.effort)?options.effort:
          valid.includes(value)?value:valid[0]
        if(chosen===model&&(current||(!chat.id&&id===p.provider)))selection={provider:id,model,effort}
        const info=items.find(m=>m.id===model)
        const limit=windowFor(id,model,info)
        const capabilities=id==='local'?{
          ...(info.vision?{vision:true}:{}),...(info.textOnly?{textOnly:true}:{}),
          ...(Number.isSafeInteger(info.maxContext)?{maxContext:info.maxContext}:{})
        }:visionFor(id,model,info)?{vision:true}:{}
        models.push({id:model,name:displayModel(model),levels:valid,effort,context:limit.size,source:limit.source,...capabilities})
        if(models.length>=36)break
      }
      if(models.length){bindings.push(token);list.push({id,name,models,...(!verified?{unverified:true}:{})})}
    }
    const menu={providers:list,selection,computer,binding:digest(bindings)}
    // A shared inbox is not a shared billing preference. Restore the last
    // deliberate choice of this device, not another phone's paid route.
    const own=!active&&device&&(chat.phoneHome?chat.turns.findLast(t=>t.companion===device&&!t.transferred&&!t.timer):
      last.companion===device?last:null)
    if(own&&own.mobileDefault===defaultStamp(chat)){
      const prior={provider:routeOf(chat,own),model:own.model,effort:own.effort}
      // Preserve an explicit phone choice across turns until the desktop changes it.
      // If it disappears, require a deliberate new selection, never a paid fallback.
      menu.desktopSelection=selection
      menu.selection=permitted(menu,prior)?prior:null
    }
    return menu
  }
  async unlock(grants,id){
    if(id==='local')return
    if(!this.connections().some(r=>r.selectable&&r.id===id&&grants.some(g=>g.token===r.token)))reject()
    const key=await this.vault.key(id,this.store.prefs.relay)
    return {provider:id,key}
  }
  start(jobs,grants,c,prompt,device,prior,choice,unlocked,{omitMemory=false,chatOnly=false,chatSearch=false,lookup,mediaInput=[],phoneHome=false,phoneAuto,limitToRead=false,disableLookup=false,carryText=false,handoff=false,phoneAccess,phoneTrusted=false,resumeQueue,workPermit}={}){
    const {provider,model}=choice,previous=c.turns.at(-1)||{}
    const continuous=phoneAuto===1&&!!(c.id?c.phoneHome:phoneHome)
    const destination=provider===c.provider||continuous?c.id:null
    if(continuous&&handoff)reject()
    let goal
    if(prior){
      if(!destination||provider!=='local'||prior!==previous.goal||prior.state!=='paused'||
        typeof prior.id!=='string'||!prior.id.trim())reject()
      // Retain the desktop goal's mode for presentation and the next explicit
      // confirmation. This phone request only buys a single read-only check.
      goal=startGoal({text:prior.text,previous:prior.id,limit:0,mode:prior.mode},c)
      goal.verifyOnly=true
    }
    jobs.capacity(destination)
    const target=this.target(grants,c,choice,unlocked)
    const workMode=mobileMode(c)
    // A request to inspect only narrows the current turn. Keep the next
    // turn's independently negotiated phone policy and desktop ceiling.
    const mode=!goal&&!chatOnly&&!limitToRead&&workMode==='review'&&phoneAccess!=='read'?'review':'read'
    const transfer=handoff&&!destination&&c.id?handoffTurns(c):null
    if(handoff&&!transfer?.length)reject()
    if(mediaInput.some(m=>m.image)){
      const entry=this.menu(grants,c,false).providers.find(p=>p.id===provider)?.models.find(m=>m.id===model)
      if(!entry?.vision)reject()
    }
    const extras={...target,...(phoneAuto?{phoneAuto:1,...(disableLookup?{disableLookup:true}:{})}:{}),...(continuous?{phoneRoute:1,sourceProvider:provider,carryText}:{}),...(omitMemory?{omitMemory:true}:{}),goal,companion:device,mobileDefault:defaultStamp(destination?c:{}),access:'ask',team:null,policy:{writes:false},
      mobileWorkMode:workMode,phoneAccess:phoneAccess||'ask',phoneTrusted,...(workPermit?{workPermit}:{}),
      ...(chatOnly?{chatOnly:true,...(chatSearch?{chatSearch:true}:lookup==='auto'?{lookup}:{})}:{}),...(mediaInput.length?{mediaInput}:{}),
      palette:previous.palette,lead:previous.lead||this.store.prefs.lead,compact:true}
    // Background begin leaves desktop navigation and its unsent draft alone.
    // Only a separately confirmed handoff includes a bounded text snapshot.
    const chat=this.store.begin(prompt,[],extras,
      {project:c.project,provider,mode,models:{[provider]:model},chat:destination,...(resumeQueue?{consume:true,resumeQueue}:{}),phoneHome:!!(phoneHome||transfer&&c.phoneHome),...(transfer?{transfer:{pdfExclusions:excludedOnTransfer(c),turns:transfer,from:c.provider,title:continuationTitle(c,transfer)}}:{}),...(c.standalone?{standalone:true}:{})})
    jobs.enqueue(chat,provider==='local'?undefined:unlocked.key,mediaInput.length?{mediaInput}:{})
    return destination?undefined:{thread:chat.id}
  }
  target(grants,chat,choice,unlocked){
    const {provider,model,effort}=choice
    if(!permitted(this.menu(grants,chat,false),choice))reject()
    if(provider!=='local'&&(!unlocked?.key||unlocked.provider!==provider))reject()
    const p=this.store.prefs
    const {meta}=effortFor({...p,...this.sessionView(grants)},provider,model)
    return {model,effort,modelName:meta?.name,window:windowFor(provider,model,meta),
      ...(provider==='local'?{localService:savedLocalProfile(p.localService,model,p.localContexts)}:{}),
      ...(provider==='relay'?{relay:p.relay}:{})}
  }
}

export function permitted(menu,selection){
  if(!selection||typeof selection!=='object'||Object.keys(selection).sort().join()!=='effort,model,provider')return false
  return !!menu.providers.find(p=>p.id===selection.provider)?.models
    .find(m=>m.id===selection.model)?.levels.includes(selection.effort)
}
