import path from 'node:path'
import {put,read} from './store.mjs'
import {localItems,verifyLocal,checkCloud} from './models.mjs'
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
    this.busy=new Map();this.localLevels=new Map();this.epochs={}
    try{this.catalog=read(this.file,{})}catch{this.catalog={}}
    this.verified=Object.fromEntries(Object.entries(this.catalog).filter(([,v])=>v.time&&!v.error).map(([id])=>[id,true]))
  }
  view(){
    const list=id=>(this.catalog[id]?.items||[]).map(x=>x.id)
    return {catalog:this.catalog,verified:this.verified,saved:this.vault.status(),
      local:list('local'),cloudLists:{openai:list('openai'),deepseek:list('deepseek')}}
  }
  publish(){
    const persisted={}
    for(const [id,type] of Object.entries(this.vault.status())){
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
    if(this.busy.has(id))return this.busy.get(id)
    const epoch=this.epochs[id]
    const pending=this.load(id,epoch).finally(()=>{if(this.busy.get(id)===pending)this.busy.delete(id)})
    this.busy.set(id,pending)
    return pending
  }
  async load(id,epoch){
    try{
      let items
      if(id==='local'){
        items=await localItems()
        const name=this.store.prefs.models.local
        if(items.some(m=>m.id===name))this.localLevels.set(name,await verifyLocal(name,new AbortController().signal))
        for(const m of items)if(this.localLevels.has(m.id))m.levels=this.localLevels.get(m.id)
      }else items=await checkCloud(id,await this.vault.key(id),this.request)
      if(epoch!==this.epochs[id])return
      this.verified[id]=true
      this.catalog[id]={items,time:Date.now()}
    }catch(e){
      if(epoch!==this.epochs[id])return
      const error=/[\u4e00-\u9fa5]/.test(e.message)&&!hasSecret(e.message)?e.message:'无法连接 '+providers[id].brand+'。'
      this.verified[id]=false
      this.catalog[id]={items:[],...(id==='local'?{}:this.catalog[id]),error,failedAt:Date.now()}
      throw Error(error)
    }finally{
      if(epoch===this.epochs[id])this.publish()
    }
  }
  auto(){
    const ids=['local']
    if(this.store.prefs.autoModels)ids.push(...Object.entries(this.vault.status()).filter(([id,state])=>state&&due(this.catalog[id])).map(([k])=>k))
    return Promise.allSettled(ids.map(k=>this.refresh(k)))
  }
}
