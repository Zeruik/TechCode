import {createHash,randomUUID} from 'node:crypto'
import {suggest,system,localName,unsafe} from './repair-local.mjs'
import {cases,options,validList} from './repair-options.mjs'
import {IssueClient,publicIssue} from './repair-issue.mjs'
import {sem} from './update-feed.mjs'

const invalid='请重新预览并确认。'
const policy=createHash('sha256').update(JSON.stringify([1,cases,options,system])).digest('hex')
function fields(o,allowed){
  if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!allowed.includes(k)))throw Error(unsafe)
}
const has=(map,key)=>typeof key==='string'&&Object.hasOwn(map,key)
export class RepairDesk{
  constructor({version,settings,save,open,isolated=false,advisor=suggest,advisorInfo=()=>null,reporter=new IssueClient({open,isolated}),now=Date.now}){
    if(!sem.test(version))throw Error(invalid)
    Object.assign(this,{version,settings,save,isolated,advisor,advisorInfo,reporter,now})
  }
  engineKey(){
    const s=this.settings(),p=s.provider
    return JSON.stringify([p,p==='local'?localName(s):s.models?.[p]||'',s.relay||'',s.localService?.url||''])
  }
  state(){
    const r=this.settings().displayRepairs
    const valid=r?.version===this.version&&r.policy===policy&&validList(r.ids)
    return {version:this.version,ids:valid?[...r.ids]:[],expired:!!r&&!valid,local:localName(this.settings()),ai:this.advisorInfo()}
  }
  cancel(){
    this.pending?.abort();this.pending=null;this.candidate=null
  }
  offer(privateData,publicData){
    const nonce=randomUUID()
    this.candidate={nonce,expires:this.now()+300000,version:this.version,...privateData}
    return {nonce,...publicData}
  }
  take({nonce,confirmed},mode){
    const plan=this.candidate
    if(!plan||plan.nonce!==nonce||plan.mode!==mode||confirmed!==true||plan.version!==this.version||plan.expires<this.now())throw Error(invalid)
    this.candidate=null
    return plan
  }
  async preview(a){
    fields(a,['kind','id','ai','narrow','overflow'])
    if(!has(cases,a.kind)||!cases[a.kind].variants.length||typeof a.ai!=='boolean')throw Error(unsafe)
    this.cancel()
    const ac=new AbortController()
    this.pending=ac
    const {ids}=this.state(),item=cases[a.kind],engine=this.engineKey()
    try{
      if(this.isolated&&a.ai)throw Error(unsafe)
      const id=a.ai?await this.advisor(this.settings(),{kind:a.kind,narrow:a.narrow===true,overflow:a.overflow===true},
        AbortSignal.any([ac.signal,AbortSignal.timeout(60000)])):a.id
      if(ac.signal.aborted||a.ai&&this.engineKey()!==engine||!item.variants.includes(id))throw Error(unsafe)
      const next=[...ids.filter(i=>!item.variants.includes(i)),id]
      return this.offer({mode:'repair',prior:ids.join(),next},{id,kind:a.kind})
    }finally{if(this.pending===ac)this.pending=null}
  }
  persist(ids){
    if(!validList(ids))throw Error(unsafe)
    this.save(ids.length?{version:this.version,policy,ids}:null)
  }
  apply(a){
    fields(a,['nonce','confirmed'])
    const plan=this.take(a,'repair')
    if(plan.prior!==this.state().ids.join())throw Error(invalid)
    this.persist(plan.next)
  }
  revoke(a){
    fields(a,['kind'])
    if(!has(cases,a.kind))throw Error(invalid)
    this.cancel()
    this.persist(this.state().ids.filter(id=>!cases[a.kind].variants.includes(id)))
  }
  async issue(a){
    fields(a,['kind','frequency','direct','detail'])
    const detail=a.detail===undefined?'':a.detail
    if(typeof a.direct!=='boolean'||typeof detail!=='string')throw Error(invalid)
    this.cancel()
    const ac=new AbortController()
    this.pending=ac
    try{
      const message=publicIssue(this.version,process.platform,process.arch,a.kind,a.frequency,detail)
      const account=a.direct?await this.reporter.account():null
      if(ac.signal.aborted)throw Error(invalid)
      return this.offer({mode:'issue',message,direct:a.direct,account},{...message,login:account?.name,direct:a.direct})
    }finally{if(this.pending===ac)this.pending=null}
  }
  async submit(a){
    fields(a,['nonce','confirmed'])
    const plan=this.take(a,'issue')
    if(this.sending)throw Error(invalid)
    this.sending=true
    try{return await this.reporter.send(plan)}
    finally{this.sending=false}
  }
}
