import fs from 'node:fs'
import path from 'node:path'
import {secure,sameFolder} from './companion-scope.mjs'
import {endpoint} from '../companion/channel.mjs'
import {roomIdentity} from './companion-identity.mjs'
import {digest,TaskLedger} from './task-ledger.mjs'

const resumeFile=host=>path.join(host.data,host.resumeId?'mobile-upgrade-once-'+host.resumeId+'.dat':'mobile-upgrade-once.dat')
const windowMs=15*60000
export function prepareUpgrade(host,version){
  const s=host.session
  if(!host.active(s)||!s.confirmed||!s.automatic||!s.leaseUntil||!secure(host.storage))return false
  try{
    const {signSeed,boxSeed,peer,entries,all,mode,grants,leaseUntil,room,fresh}=s
    const record={version,resumeId:host.resumeId||null,noticeSince:s.noticeSince,noticeSeq:s.noticeSeq,at:Date.now(),signSeed,boxSeed,peer,entries,all,mode,leaseUntil,room,fresh,trustedPhone:s.trustedPhone===true,
      grants:host.models.handoff?.(grants),
      ledger:host.store.ledger.id,counters:s.channel.counters(),tokens:grants.map(g=>g.token)}
    const blob=host.storage.encryptString(JSON.stringify(record))
    if(blob.length>1024*1024)return false
    fs.writeFileSync(resumeFile(host),blob,{flag:'wx',mode:0o600})
    host.stop(true)
    return true
  }catch{return false}
}
export function restoreUpgrade(host,version,origin){
  if(host.session||!fs.existsSync(resumeFile(host)))return false
  try{
    const file=resumeFile(host),stat=fs.lstatSync(file)
    if(!stat.isFile()||stat.nlink!==1||stat.size>1024*1024)return false
    const blob=fs.readFileSync(file)
    fs.unlinkSync(file)
    if(!secure(host.storage)||host.store.ledgerFailed)return false
    const r=JSON.parse(host.storage.decryptString(blob)),now=Date.now()
    if((r.resumeId||null)!==(host.resumeId||null)||r.version!==version||r.at>now||r.at+windowMs<=now||r.leaseUntil<=now||
       r.leaseUntil>now+7*86400000||!r.entries.every(e=>sameFolder(host.store,e)))return false
    host.store.ledger??=new TaskLedger(path.join(host.data,'task-index.sqlite'))
    if(r.ledger!==host.store.ledger.id)return false
    const grants=r.grants?host.models.reclaim(r.grants):host.models.connections().filter(g=>r.tokens.includes(g.token))
    if(!r.grants&&grants.length!==r.tokens.length)return false
    const signer=roomIdentity(r.signSeed),key=endpoint(r.boxSeed)
    if(signer.publicId!==r.room)return false
    const channel=key.connect(r.peer,r.room,'host',r.counters)
    const s=host.session={...r,origin,device:digest(r.peer),root:r.entries[0]?.root,signer,key,channel,
      control:!!grants.length,automatic:true,supportsLease:true,grants,confirmed:true,state:'offline',end:null}
    host.attach(s)
    return true
  }catch{host.stop();return false}
}
