import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {inside} from './paths.mjs'
import {read,put} from './store.mjs'
import {IssueClient} from './repair-issue.mjs'
import {accountTools,methodFor,accountCall} from './account-tools.mjs'
import {denied,json,ghapi,githubDevice,githubFinish,googleConnect,refreshMail} from './account-auth.mjs'
import {tr} from './i18n.mjs'

const storageError='系统加密存储不可用，未保存账号。'
const ids=['github','google']
function provider(id){if(!ids.includes(id))throw Error(denied);return id}
export class IdentityVault{
  constructor(dir,protect){this.dir=dir;this.protect=protect}
  file(id){return inside(this.dir,'account-'+provider(id)+'.json',true)}
  has(id){return fs.existsSync(this.file(id))}
  async check(){
    if(!await this.protect.isAsyncEncryptionAvailable()||process.platform==='linux'&&!/^(gnome_libsecret|kwallet[56]?|gnome_keyring)$/.test(this.protect.getSelectedStorageBackend?.()||''))throw Error(storageError)
  }
  async get(id){
    if(!this.has(id))throw Error(denied)
    try{
      await this.check()
      const encrypted=read(this.file(id),null)
      if(typeof encrypted!=='string'||encrypted.length>64000)throw Error()
      const {result}=await this.protect.decryptStringAsync(Buffer.from(encrypted,'base64'))
      const row=JSON.parse(result)
      if(row.id!==id||row.purpose!=='TechCode-account-v1'||!row.data?.login)throw Error()
      return row.data
    }catch{throw Error(storageError)}
  }
  async save(id,data,signal){
    provider(id);await this.check()
    const bytes=await this.protect.encryptStringAsync(JSON.stringify({purpose:'TechCode-account-v1',id,data}))
    signal.throwIfAborted()
    put(this.file(id),bytes.toString('base64'))
  }
  remove(id){if(this.has(id))fs.unlinkSync(this.file(id))}
}
const manage={github:'https://github.com/settings/applications',google:'https://myaccount.google.com/connections'}
const docs={github:'https://github.com/settings/developers',google:'https://console.cloud.google.com/auth/clients'}
export class Accounts{
  constructor({vault,open,isolated,request=json,cli=new IssueClient({isolated})}){
    Object.assign(this,{vault,open,isolated,request,cli})
    this.epochs=Object.fromEntries(ids.map(id=>[id,new AbortController()]))
  }
  cancel(){this.pending?.controller.abort();this.pending=null}
  close(){this.cancel();for(const id of ids)this.epochs[id].abort()}
  async status(){
    const result={cli:this.cli.available()}
    for(const id of ids){
      if(this.vault.has(id)){
        try{const {login,method}=await this.vault.get(id);result[id]={login,method}}
        catch{result[id]={invalid:true}}
      }
    }
    return result
  }
  async page(id,settings){
    if(this.isolated)throw Error(denied)
    await this.open((settings?docs:manage)[provider(id)])
    return true
  }
  async start(id,method,client,secret){
    provider(id)
    if(this.isolated||this.pending||this.vault.has(id)||!['cli','oauth'].includes(method)||id==='google'&&method!=='oauth')throw Error(denied)
    const pending={controller:new AbortController(),id,nonce:randomUUID()}
    this.pending=pending
    const signal=AbortSignal.any([pending.controller.signal,AbortSignal.timeout(id==='github'?1800000:300000)])
    signal.addEventListener('abort',()=>{if(this.pending===pending)this.pending=null},{once:true})
    pending.signal=signal
    try{
      await this.vault.check();signal.throwIfAborted()
      if(method==='cli'){
        const {name}=await this.cli.account()
        return await this.bind(pending,{login:name,method})
      }
      if(id==='google')return await this.bind(pending,await googleConnect(client,secret,this.open,signal,this.request))
      pending.grant=await githubDevice(client,signal,this.request)
      signal.throwIfAborted()
      return {code:pending.grant.user,nonce:pending.nonce}
    }catch(e){if(this.pending===pending)this.cancel();throw e}
  }
  async finish(nonce){
    const p=this.pending
    if(this.isolated||!p?.grant||p.nonce!==nonce||p.polling)throw Error(denied)
    p.polling=true
    try{
      await this.open('https://github.com/login/device')
      return await this.bind(p,await githubFinish(p.grant,p.signal,this.request))
    }finally{if(this.pending===p)this.cancel()}
  }
  async bind(p,data){
    p.signal.throwIfAborted()
    await this.vault.save(p.id,data,p.signal)
    this.cancel()
    return {bound:true}
  }
  disconnect(id,confirmed){
    provider(id)
    if(confirmed!==true)throw Error(denied)
    if(this.pending?.id===id)this.cancel()
    this.epochs[id].abort();this.epochs[id]=new AbortController()
    if(id==='google')this.refreshing=null
    this.vault.remove(id)
    return true
  }
  tools(){return accountTools(id=>!this.isolated&&this.vault.has(id))}
  async validMail(data){
    if(data.expires>Date.now()+90000)return data
    if(!this.refreshing){
      const {signal}=this.epochs.google
      const p=refreshMail(data,signal,this.request).then(async next=>{await this.vault.save('google',next,signal);return next})
      this.refreshing=p
      try{return await p}finally{if(this.refreshing===p)this.refreshing=null}
    }
    return this.refreshing
  }
  async run(c,tool,args,ask){
    if(this.isolated||c.worker||c.timer||c.plan||c.mode!=='review'||c.readOnly?.())throw Error(denied)
    const {id,label}=methodFor(tool,args)
    const signal=AbortSignal.any([c.signal,this.epochs[id].signal])
    let data=await this.vault.get(id)
    signal.throwIfAborted()
    await ask((id==='google'?'Gmail':'GitHub')+' · '+tr(label)+(args.repository?' · '+args.repository:''),undefined,false,{account:data.login})
    signal.throwIfAborted()
    // Never call a connected service under a changed identity or after unlinking.
    const approved=data.login
    data=await this.vault.get(id);signal.throwIfAborted()
    if(data.login!==approved||c.readOnly?.())throw Error(denied)
    if(id==='google')data=await this.validMail(data)
    else{
      const login=data.method==='cli'?(await this.cli.account()).name:(await this.request(ghapi+'user',{token:data.token,signal})).login
      if(login!==data.login)throw Error(denied)
    }
    signal.throwIfAborted()
    const text=await accountCall(this.request,tool,args,data,signal)
    signal.throwIfAborted()
    if(c.readOnly?.())throw Error(denied)
    return text
  }
}
