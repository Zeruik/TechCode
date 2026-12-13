import {displayModel,effortFor,providers,validateModel} from './providers.mjs'
import {chatLocal,endpointKey,savedLocalProfile} from './local-profile.mjs'
import {windowFor} from './context.mjs'
import {digest} from './task-ledger.mjs'

const reject=()=>{throw Error('电脑上的模型或配对授权已改变，请重新核对。')}
const defaultStamp=chat=>digest([chat.options?.model,chat.options?.effort,chat.options?.localService,chat.options?.relay])
const allowedLevels=new Set(['none','enabled','auto','minimal','low','medium','high','xhigh','max','ultra'])

// The desktop owns all endpoints, secrets and model capabilities. A pairing
// authorizes specific connections; a changed credential needs a new pairing.
export class MobileModels{
  constructor(store,catalog,vault){Object.assign(this,{store,catalog,vault})}
  connections(view=this.catalog.view()){
    const p=this.store.prefs
    const rows=[]
    for(const [id,provider] of Object.entries(providers)){
      const local=id==='local'
      if(!view.verified[id]||!view.catalog[id]?.items?.length||(!local&&!view.saved[id]))continue
      const target=local?endpointKey(p.localService):id==='relay'?p.relay:id
      const token=digest([id,target,local?0:this.catalog.epochs[id]||0])
      rows.push({id,name:local?(p.localService?.kind==='compatible'?'本机兼容接口':'本地 · Ollama'):provider.title,token})
    }
    return rows
  }
  authorize(control,tokens=[]){
    const rows=this.connections()
    if(!Array.isArray(tokens)||tokens.some(t=>!rows.some(r=>r.id!=='local'&&r.token===t)))reject()
    const grants=rows.filter(r=>r.id==='local'?control===true:tokens.includes(r.token))
    if(control===true&&!grants.some(r=>r.id==='local'))reject()
    return grants
  }
  menu(grants,chat,active,device){
    const p=this.store.prefs,view=this.catalog.view(),s={...p,...view}
    const last=chat.turns.at(-1),options=active?last:chat.options||last
    const list=[],bindings=[]
    let selection=null
    for(const {id,name,token} of this.connections(view)){
      if(!grants.some(g=>g.token===token))continue
      const current=chat.provider===id
      // Never route an old relay/local conversation to a different endpoint.
      if(current&&(id==='relay'&&last.relay!==p.relay||
        id==='local'&&endpointKey(chatLocal(chat))!==endpointKey(p.localService)))continue
      const chosen=current?options.model:p.models[id]
      const ids=new Set(view.catalog[id].items.map(m=>m.id))
      const models=[]
      // Bound the encrypted frame, retaining the configured model even on long catalogs.
      for(const model of new Set([chosen,p.models[id],...ids])){
        if(!ids.has(model))continue
        try{validateModel(id,model)}catch{continue}
        const {list:levels,value}=effortFor(s,id,model)
        const valid=[...new Set(levels.filter(l=>allowedLevels.has(l)))]
        if(!valid.length)continue
        const effort=chosen===model&&current&&valid.includes(options.effort)?options.effort:
          valid.includes(value)?value:valid[0]
        if(chosen===model&&current)selection={provider:id,model,effort}
        models.push({id:model,name:displayModel(model),levels:valid,effort})
        if(models.length>=36)break
      }
      if(models.length){bindings.push(token);list.push({id,name,models})}
    }
    const menu={providers:list,selection,binding:digest(bindings)}
    if(!active&&device&&device===last.companion&&last.mobileDefault===defaultStamp(chat)){
      const prior={provider:chat.provider,model:last.model,effort:last.effort}
      // Preserve an explicit phone choice across turns until the desktop changes it.
      // If it disappears, require a deliberate new selection, never a paid fallback.
      menu.desktopSelection=selection
      menu.selection=permitted(menu,prior)?prior:null
    }
    return menu
  }
  async unlock(grants,id){
    if(id==='local')return
    if(!this.connections().some(r=>r.id===id&&grants.some(g=>g.token===r.token)))reject()
    const key=await this.vault.key(id,this.store.prefs.relay)
    return {provider:id,key}
  }
  start(jobs,grants,c,prompt,device,goal,choice,unlocked){
    const {provider,model}=choice,previous=c.turns.at(-1)
    const destination=provider===c.provider?c.id:null
    if(goal&&(!destination||provider!=='local'))reject()
    jobs.capacity(destination)
    const target=this.target(grants,c,choice,unlocked)
    const mode=!goal&&(c.options||previous).mode==='review'?'review':'read'
    const extras={...target,goal,companion:device,mobileDefault:defaultStamp(destination?c:{}),access:'ask',team:null,policy:{writes:false},
      palette:previous.palette,lead:previous.lead,compact:true}
    // Background begin leaves desktop navigation and its unsent draft alone.
    // Provider boundaries are never crossed by copying a transcript.
    const chat=this.store.begin(prompt,[],extras,
      {project:c.project,provider,mode,models:{[provider]:model},chat:destination})
    jobs.enqueue(chat,provider==='local'?undefined:unlocked.key,{})
    return destination?undefined:{thread:chat.id}
  }
  target(grants,chat,choice,unlocked){
    const {provider,model,effort}=choice
    if(!permitted(this.menu(grants,chat,false),choice))reject()
    if(provider!=='local'&&(!unlocked?.key||unlocked.provider!==provider))reject()
    const p=this.store.prefs
    const {meta}=effortFor({...p,...this.catalog.view()},provider,model)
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
