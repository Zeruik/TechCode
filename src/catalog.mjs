import path from 'node:path'
import {put,read} from './store.mjs'
import {checkCloud,sortModels} from './models.mjs'
import {inspectModel,localItems} from './local-transport.mjs'
import {localProfile,localStamp} from './local-profile.mjs'
import {hasSecret,providers} from './providers.mjs'
const week=7*86400000
export function due(row,now=Date.now()){
  if(row?.error&&row.failedAt&&now>=row.failedAt&&now-row.failedAt<6*3600000)return false
  return !!row?.error||!row?.time||now<row.time||now-row.time>=week
}
export class Catalog{
  constructor(dir,store,vault,request,emit){
    this.store=store;this.vault=vault;this.request=request;this.emit=emit
    this.file=path.join(dir,'catalog.json')
    this.busy=new Map();this.epochs={}
    try{this.catalog=read(this.file,{})}catch{this.catalog={}}
    if(this.catalog.openai?.items)sortModels('openai',this.catalog.openai.items)
    this.verified=Object.fromEntries(Object.entries(this.catalog).filter(([,v])=>v.time&&!v.error).map(([id])=>[id,true]))
  }
  view(){
    const catalog={...this.catalog},verified={...this.verified}
    if(this.localStamp!==localStamp(this.store.prefs)){delete catalog.local;delete verified.local}
    if(catalog.relay?.relay!==this.store.prefs.relay){delete catalog.relay;delete verified.relay}
    const list=id=>(catalog[id]?.items||[]).map(x=>x.id)
    return {catalog,verified,saved:this.vault.status(this.store.prefs.relay),
      relayStates:this.vault.relayStates?.(),relays:this.vault.relays?.()||[],local:list('local'),cloudLists:Object.fromEntries(Object.keys(providers).filter(id=>id!=='local').map(id=>[id,list(id)]))}
  }
  publish(){
    const persisted={}
    for(const [id,type] of Object.entries(this.vault.status(this.store.prefs.relay))){
      if(type==='stored'&&this.catalog[id])persisted[id]=this.catalog[id]
    }
    put(this.file,persisted)
    this.emit({type:'catalog',info:this.view()})
  }
  invalidate(id){
    this.epochs[id]=(this.epochs[id]||0)+1
    this.busy.delete(id)
    delete this.catalog[id];delete this.verified[id]
    this.publish()
  }
  refresh(id){
    if(!Object.hasOwn(providers,id))throw Error('未知服务商。')
    if(id==='local'&&this.localStamp!==localStamp(this.store.prefs)){
      this.localStamp=localStamp(this.store.prefs)
      this.invalidate(id)
    }
    if(id==='relay'&&this.relay!==this.store.prefs.relay){
      this.relay=this.store.prefs.relay
      if(this.catalog.relay?.relay!==this.relay||this.busy.has(id))this.invalidate(id)
    }
    if(this.busy.has(id))return this.busy.get(id)
    const epoch=this.epochs[id]
    const pending=this.load(id,epoch).finally(()=>{if(this.busy.get(id)===pending)this.busy.delete(id)})
    this.busy.set(id,pending)
    return pending
  }
  async load(id,epoch){
    const relay=id==='relay'?this.store.prefs.relay:undefined
    try{
      let items
      if(id==='local'){
        items=await this.localData(this.store.prefs.localService,this.store.prefs.models.local,false)
        // Empty installs have no assumed model. Adopt only a verified local entry.
        const p=this.store.prefs
        if(!p.models.local&&items.length){
          const m=items[0].id
          items[0]=await inspectModel(m,p.localService,undefined,items)
          if(epoch!==this.epochs[id]||this.store.prefs.models.local)return
          this.store.change({models:{...this.store.prefs.models,local:m}})
          this.localStamp=localStamp(this.store.prefs)
          this.emit({type:'reload'})
        }
      }else items=await checkCloud(id,await this.vault.key(id,relay),this.request,relay)
      if(epoch!==this.epochs[id])return
      this.verified[id]=true
      this.catalog[id]={items,time:Date.now(),...(relay?{relay}:{})}
    }catch(e){
      if(epoch!==this.epochs[id])return
      const error=/[\u4e00-\u9fa5]/.test(e.message)&&!hasSecret(e.message)?e.message:'无法连接 '+providers[id].brand+'。'
      this.verified[id]=false
      this.catalog[id]={items:[],...(id==='local'?{}:this.catalog[id]),...(relay?{relay}:{}),error,failedAt:Date.now()}
      throw Error(error)
    }finally{
      if(epoch===this.epochs[id])this.publish()
    }
  }
  async localData(service,model,required=true){
    const items=await localItems(service)
    const index=items.findIndex(item=>item.id===model)
    if(required||index>=0)items[index]=await inspectModel(model,service,undefined,items)
    return items
  }
  async activate(service,model){
    const profile=localProfile(service,model)
    const items=await this.localData(profile,model)
    const max=items.find(item=>item.id===model)?.maxContext
    if(max&&profile.context>max)throw Error('此模型报告的上下文上限为 '+max+' Token。请降低设置或选择其他模型。')
    this.store.select('local',model,profile)
    this.busy.delete('local')
    this.epochs.local=(this.epochs.local||0)+1
    this.localStamp=localStamp(this.store.prefs)
    this.catalog.local={items,time:Date.now()}
    this.verified.local=true
    this.publish()
  }
  auto(){
    const ids=['local']
    if(this.store.prefs.autoModels)ids.push(...Object.entries(this.vault.status(this.store.prefs.relay)).filter(([id,state])=>state&&due(this.view().catalog[id])).map(([k])=>k))
    return Promise.allSettled(ids.map(k=>this.refresh(k)))
  }
}
