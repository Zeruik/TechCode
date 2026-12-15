// Developer fixture only. No provider, networking, credential, file picker or send API.
// The synthetic outbox and our command receipts live in distinct stores.
import {randomUUID,createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {digest,TaskLedger} from '../src/task-ledger.mjs'

function assert(condition,reason='invalid test envelope'){
  if(!condition)throw Error(reason)
}
const id=s=>typeof s==='string'&&/^[a-z0-9-]{1,64}$/.test(s)
function envelope(form){
  const {to,cc,bcc,subject,body,files}=form
  assert(Object.keys(form).length===6&&Array.isArray(to)&&to.length>0)
  for(const group of [to,cc,bcc]){
    assert(Array.isArray(group)&&group.length<=4)
    for(const addr of group)assert(typeof addr==='string'&&/^[A-Za-z0-9_.-]{1,40}@example\.invalid$/.test(addr))
  }
  assert(typeof subject==='string'&&subject.length<=256&&!/[\r\n]/.test(subject)&&typeof body==='string'&&body.length<=8192)
  assert(Array.isArray(files)&&files.length<=3)
  return {to:[...to],cc:[...cc],bcc:[...bcc],subject,body,files:files.map(({name,bytes})=>{
    assert(typeof name==='string'&&/^[\p{L}\d _.-]{1,64}$/u.test(name)&&bytes instanceof Uint8Array&&bytes.length<=65536)
    return {name,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
  })}
}
function identity(scope){
  const {device,session,tab,draft,revision,grant}=scope
  for(const value of [device,session,tab,draft,grant])assert(id(value),'invalid owner')
  assert(Number.isSafeInteger(revision)&&revision>0)
  return {device,session,tab,draft,revision,grant}
}

// One explicit draft per rehearsal. Editing, reauthorizing or navigating invalidates review.
export class MailRehearsal {
  #review
  #ledger
  #outbox
  #claims
  constructor(file=':memory:',outbox=':memory:'){
    this.#ledger=new TaskLedger(file)
    try{
      this.#outbox=new DatabaseSync(outbox)
      this.#outbox.exec('CREATE TABLE IF NOT EXISTS simulated(draft TEXT PRIMARY KEY, id TEXT UNIQUE, fingerprint TEXT, proof TEXT)')
      // Synthetic mailbox claims must never change the versioned task index.
      this.#claims=new DatabaseSync(file===':memory:'?file:file+'.mail-claims')
      this.#claims.exec("CREATE TABLE IF NOT EXISTS attempts(draft TEXT PRIMARY KEY, id TEXT UNIQUE, fingerprint TEXT, owner TEXT, state TEXT)")
    }catch(error){this.close();throw error}
  }
  close(){this.#review=null;this.#ledger.close();this.#claims?.close();this.#outbox?.close()}
  invalidate(){this.#review=null}
  review(scope,wanted,readback,now=Date.now()){
    this.invalidate()
    const owner=identity(scope),form=envelope(readback)
    assert(digest(envelope(wanted))===digest(form),'form did not match request')
    assert(this.lookup(scope).state==='draft','check previous attempt first')
    const ticket={id:randomUUID(),fingerprint:digest([owner,form]),expires:now+60000}
    this.#review={...ticket,confirmed:false}
    // Display is ephemeral. No mail content or recipient is stored.
    return {...ticket,form}
  }
  #check(scope,ticket,readback,confirmed,now){
    const active=this.#review
    this.invalidate()
    assert(active&&active.id===ticket.id&&active.confirmed===confirmed&&now<active.expires&&now>=active.expires-60000,'stale review')
    const owner=identity(scope)
    assert(ticket.fingerprint===active.fingerprint&&digest([owner,ticket.form])===active.fingerprint
      &&digest([owner,envelope(readback)])===active.fingerprint,'review changed')
    return active
  }
  approve(scope,ticket,readback,now=Date.now()){
    const checked=this.#check(scope,ticket,readback,false,now)
    this.#review={...checked,confirmed:true}
  }
  exercise(scope,ticket,readback,failAt='',now=Date.now()){
    const {id,fingerprint}=this.#check(scope,ticket,readback,true,now)
    const draft=this.#draft(scope)
    const claim=this.#claims.prepare("INSERT OR IGNORE INTO attempts VALUES (?,?,?,?,'unknown')").run(draft,id,fingerprint,this.#owner(scope))
    if(!claim.changes)return this.lookup(scope)
    this.#ledger.once(scope.device,id,{project:'local-rehearsal',thread:draft,fingerprint},()=>{
      if(failAt==='before')throw Error('offline')
      this.#outbox.prepare('INSERT INTO simulated VALUES (?,?,?,?)').run(draft,id,fingerprint,randomUUID())
      if(failAt==='after')throw Error('reply lost')
      return {thread:draft}
    })
    return this.lookup(scope)
  }
  #draft(scope){
    // This lab has exactly one synthetic mailbox. The effect belongs to the mailbox, not the requesting device.
    return digest(['fixture',identity(scope).draft])
  }
  #owner(scope){
    const {session,device,grant}=identity(scope)
    return digest([session,device,grant])
  }
  lookup(scope){
    const draft=this.#draft(scope)
    const attempt=this.#claims.prepare('SELECT * FROM attempts WHERE draft=?').get(draft)
    if(!attempt)return {state:'draft'}
    if(attempt.owner!==this.#owner(scope))return {state:'conflict'}
    const row=this.#outbox.prepare('SELECT proof FROM simulated WHERE draft=? AND id=? AND fingerprint=?')
      .get(draft,attempt.id,attempt.fingerprint)
    if(!row?.proof)return {state:'unknown',id:attempt.id}
    if(attempt.state!=='verified')this.#claims.prepare("UPDATE attempts SET state='verified' WHERE draft=?").run(draft)
    return {state:'verified',id:attempt.id,entry:row.proof,fingerprint:attempt.fingerprint}
  }
}
