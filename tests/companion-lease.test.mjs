import test from 'node:test'
import assert from 'node:assert/strict'
import {once,EventEmitter} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomBytes,randomUUID,createCipheriv,createDecipheriv} from 'node:crypto'
import {WebSocketServer} from 'ws'
import {MobileModels} from '../src/mobile-models.mjs'
import {CompanionHost} from '../src/companion-host.mjs'
import {restoreUpgrade} from '../src/companion-resume.mjs'
import {endpoint,random} from '../companion/channel.mjs'
import {digest,TaskLedger} from '../src/task-ledger.mjs'
import {draftSync} from '../src/draft-sync.mjs'

const day=86400000
// Session-only key, opaque authenticated fixture. No operating system
// keychain, model provider, account profile or remote relay is contacted.
function storeFixture(){
  const key=randomBytes(32)
  return {
    isEncryptionAvailable:()=>true,
    encryptString(text){
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
      const data=Buffer.concat([cipher.update(text,'utf8'),cipher.final()])
      return Buffer.concat([iv,cipher.getAuthTag(),data])
    },
    decryptString(data){
      const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
      decipher.setAuthTag(data.subarray(12,28))
      return Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString()
    }
  }
}
async function fixture(t,{days=3,all=true,control=true,old=false,loose=false,receipts=false,trustedPhone=false,unpaired=false}={}){
  const data=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'tc-lease-')))
  const [a,b,c]=['工作 A','B','Later'].map(name=>path.join(data,name))
  for(const root of [a,b,c])fs.mkdirSync(root)
  const stopped=[]
  const jobs={entries:new Map(),get(){},stop(id){stopped.push(id);this.entries.delete(id)}}
  const store={prefs:{project:a,projects:[a,b],mode:'review'},ledger:receipts?new TaskLedger(':memory:'):{id:random()},history:new Map()}
  for(const [id,root] of [['one',a],['two',b],['third',c]])store.history.set(id,{id,title:id,project:root})
  if(loose){
    store.prefs.projects=[]
    store.prefs.standalone=true
    store.isLoose=p=>p===a||p===b
    for(const id of ['one','two'])store.history.get(id).standalone=true
  }
  const grants=control?[{id:'local',name:'Synthetic',token:random(),selectable:true}]:[]
  const models={connections:()=>grants,authorize:()=>grants,prepareLocal:async()=>{}}
  const options={store,jobs,data,models,storage:storeFixture(),guard:run=>run()}
  const host=new CompanionHost(options),next=new CompanionHost(options)
  t.after(()=>{
    host.stop();next.stop();store.ledger?.close?.()
    fs.rmSync(data,{recursive:true,force:true})
  })
  let watches=0
  host.watch=()=>{watches++}
  await host.pair({automatic:true,days,all,project:a,trustedPhone})
  const s=host.session,phone=endpoint(),peer=phone.connect(s.key.pub,s.room,'phone')
  if(unpaired)return {host,s,peer,phone}
  Object.assign(s,{state:'pending',peer:phone.pub,channel:s.key.connect(phone.pub,s.room,'host'),
    device:digest(phone.pub),challenge:random(),supportsLease:!old,supportsProof:true})
  const screen=host.confirm(peer.code)
  assert.equal(screen.state,'proof')
  assert(!s.confirmed&&!s.ports)
  host.verifyPhone(s,{proofId:s.proof.id,challenge:s.challenge,code:screen.verificationCode})
  assert(s.confirmed)
  const dispatch=(op,args={})=>host.dispatch(s,{v:1,op,device:s.device,...args})
  return {host,next,store,s,peer,phone,data,a,b,c,jobs,stopped,grants,dispatch,watches:()=>watches,
    resume:path.join(data,'mobile-upgrade-once.dat')}
}

for(const days of [3,7])test(days+' day grants pause once per lock or sleep event, revoke at deadline and never auto-start a stopped job',async t=>{
  const {host,s,jobs,stopped,dispatch,watches}=await fixture(t,{days})
  const deadline=s.leaseUntil
  assert(deadline>Date.now()+days*day-5000&&deadline<=Date.now()+days*day)
  const job=id=>({chat:{turns:[{companion:id}]}})
  jobs.entries.set('desktop',job(undefined))
  jobs.entries.set('mobile',job(s.device))
  host.pause('lock-screen')
  host.pause('suspend')
  assert.deepEqual(stopped,['mobile'])
  assert.equal(host.status().state,'offline')
  await assert.rejects(dispatch('project.list'))
  host.resume('unlock-screen')
  assert.equal(watches(),1)
  await assert.rejects(dispatch('thread.list'))
  host.resume('resume')
  host.resume('resume')
  assert.equal(watches(),2)
  assert.equal(host.status().leaseUntil,deadline)
  assert.equal((await dispatch('project.list')).length,4)
  assert.deepEqual([...jobs.entries.keys()],['desktop'])
  host.pause('lock-screen')
  t.mock.timers.enable({apis:['Date'],now:deadline})
  host.resume('unlock-screen')
  assert.equal(host.status().state,'off')
  assert.equal(watches(),2)
  await assert.rejects(dispatch('device.status'))
})

test('Session-only pairing and older phones do not gain a multi-day authorization',async t=>{
  for(const options of [{days:0},{days:7,old:true}]){
    const {host}=await fixture(t,options)
    assert(!host.status().leaseUntil)
    assert.equal(host.prepareUpgrade('2.10.1'),false)
    host.pause('suspend')
    host.resume('resume')
    assert.equal(host.status().state,'off')
  }
})

for(const loose of [false,true])test('A QR-only phone opens '+(loose?'standalone':'project')+' history using the top-level project ID on a default desktop invitation',async t=>{
  const {host,store,dispatch}=await fixture(t,{days:7,old:true,loose})
  store.get=id=>({...store.history.get(id),provider:'local',turns:[{id:'reply',status:'done',
    items:[{kind:'text',content:'Reply for '+id}]}]})
  host.models.menu=()=>({providers:[]})
  const list=await dispatch('thread.list')
  assert.equal(host.status().all,false)
  assert.deepEqual(list.rows.map(row=>row.id),['one'])
  for(const {id} of list.rows){
    // Before mobile 2.10 the selected row carried no project field:
    // the phone always sent the project from the top-level listing.
    const history=await dispatch('thread.history',{project:list.project.id,thread:id})
    assert.equal(history.items.at(-1).answer,'Reply for '+id)
  }
  await assert.rejects(dispatch('thread.history',{project:list.project.id,thread:'two'}))
  await assert.rejects(dispatch('thread.history',{project:list.project.id,thread:'third'}))
  assert(!host.status().leaseUntil)
})

test('Project snapshots refuse cross-project drafts, later additions and changed folders',async t=>{
  const {dispatch,store,s,a,b,c}=await fixture(t)
  const [one,two]=[...s.ports.keys()]
  assert.equal((await dispatch('thread.list')).rows.length,2)
  store.prefs.projects.push(c)
  assert.equal((await dispatch('thread.list')).rows.length,2)
  const draft={thread:'one',project:one}
  const original=await dispatch('draft.get',draft)
  await dispatch('draft.put',{...draft,revision:original.revision,text:'Draft A'})
  await assert.rejects(dispatch('draft.get',{...draft,project:two}))
  await assert.rejects(dispatch('draft.get',{...draft,thread:'third'}))
  const other=await dispatch('draft.get',{thread:'two',project:two})
  assert.equal(other.text,'')
  store.prefs.projects=[a,c]
  await assert.rejects(dispatch('draft.get',{thread:'two',project:two}))
  store.prefs.projects=[a,b,c]
  fs.renameSync(b,b+'-old')
  fs.mkdirSync(b)
  await assert.rejects(dispatch('draft.get',{thread:'two',project:two}))
  assert.deepEqual((await dispatch('thread.list')).rows.map(r=>r.id),['one'])
})

test('Single-project access stops when its folder is removed, and read-only phones cannot read or write unsent drafts',async t=>{
  const {host,s,dispatch,store,b}=await fixture(t,{all:false,control:false})
  const draft={project:s.port.project,thread:'one'}
  await assert.rejects(dispatch('draft.get',draft))
  await assert.rejects(dispatch('draft.put',{...draft,revision:'empty',text:'draft'}))
  store.prefs.projects=[b]
  assert.equal(host.status().state,'off')
  await assert.rejects(dispatch('thread.list'))
})

test('Update receipt is encrypted, single use, deadline-bound, and rejects wrong app, changed grants, tampering and folder replacement',async t=>{
  for(const kind of ['wrong-version','expired','late','bad-data','changed','folder','wrong-ledger','no-vault']){
    const {host,next,s,store,resume,b,grants}=await fixture(t)
    assert(host.prepareUpgrade('2.10.1'))
    assert(!host.session)
    const bytes=fs.readFileSync(resume)
    assert(!bytes.includes(s.boxSeed)&&!bytes.includes(b)&&!bytes.includes(grants[0].token))
    if(kind==='expired')t.mock.method(Date,'now',()=>s.leaseUntil)
    if(kind==='late'){
      const now=Date.now()
      t.mock.method(Date,'now',()=>now+16*60000)
    }
    if(kind==='bad-data'){
      bytes[bytes.length-1]^=1
      fs.writeFileSync(resume,bytes)
    }
    if(kind==='changed')grants[0].token=random()
    if(kind==='folder')store.prefs.projects.pop()
    if(kind==='wrong-ledger')store.ledger.id=random()
    if(kind==='no-vault')next.storage.isEncryptionAvailable=()=>false
    let attempted=false
    next.watch=()=>{attempted=true}
    assert.equal(next.restoreUpgrade(kind==='wrong-version'?'2.10.2':'2.10.1'),false,kind)
    assert(!attempted,kind)
    assert(!next.session,kind)
    assert.equal(fs.existsSync(resume),false,kind)
    t.mock.restoreAll()
  }
})


test('A restored model grant waits for local discovery and only works on its original endpoint and credential',async t=>{
  const {host,next,s,store,resume}=await fixture(t)
  const model='qwen3.5:4b',url='http://127.0.0.1:11434'
  Object.assign(store.prefs,{provider:'local',localService:{url,kind:'ollama',model,context:16384},
    models:{local:model,deepseek:'deepseek-v4-pro'},effort:{['local/'+model]:'none'}})
  let online=true,stamp=random()
  const vault={binding:id=>id==='deepseek'?stamp:null}
  const catalog={epochs:{deepseek:4},view:()=>({
    verified:{local:online,deepseek:true},saved:{deepseek:'stored'},
    catalog:{
      local:{items:online?[{id:model,levels:['none','enabled'],localContext:16384}]:[]},
      deepseek:{items:[{id:'deepseek-v4-pro',levels:['high','max'],default:'high'}]}
    }
  })}
  const models=host.models=new MobileModels(store,catalog,vault)
  s.grants=models.connections()
  assert.equal(s.grants.length,2)
  const priorCloud=s.grants.find(g=>g.id==='deepseek').token
  assert(host.prepareUpgrade('2.10.1'))
  online=false
  catalog.epochs={deepseek:0}
  next.models=new MobileModels(store,catalog,vault)
  next.watch=()=>{}
  assert(next.restoreUpgrade('2.10.1'))
  assert(!fs.existsSync(resume))
  const grants=next.session.grants,chat={turns:[]}
  const menu=()=>next.models.menu(grants,chat,false)
  const choice={provider:'local',model,effort:'none'}
  assert.notEqual(grants.find(g=>g.id==='deepseek').token,priorCloud)
  assert.deepEqual(menu().providers.map(p=>p.id),['deepseek'])
  assert.equal(menu().selection,null)
  assert.throws(()=>next.models.target(grants,chat,choice))
  online=true
  assert.deepEqual(menu().selection,choice)
  assert.equal(next.models.target(grants,chat,choice).model,model)
  const handoff=next.models.handoff(grants)
  store.prefs.localService.url='http://127.0.0.1:11435'
  assert.throws(()=>next.models.target(grants,chat,choice))
  assert.deepEqual(next.models.reclaim(handoff).map(g=>g.id),['deepseek'])
  stamp=random()
  assert.deepEqual(next.models.reclaim(handoff),[])
})

test('An encrypted draft survives a verified update, stale writes cannot replace newer changes, and basic_text does not persist it',async t=>{
  const {host,next,s,dispatch,data}=await fixture(t)
  const draft={project:s.port.project,thread:'one'}
  const a=await dispatch('draft.put',{...draft,revision:'empty',text:'刚写好的草稿'})
  assert.equal(a.persistent,true)
  const dir=path.join(data,'mobile-drafts')
  const entries=fs.readdirSync(dir)
  assert.equal(entries.length,1)
  const bytes=fs.readFileSync(path.join(dir,entries[0]))
  assert(!bytes.includes(a.text))
  assert(host.prepareUpgrade('2.10.1'))
  next.watch=()=>{}
  assert(next.restoreUpgrade('2.10.1'))
  const send=(op,args={})=>next.dispatch(next.session,{op,v:1,...draft,...args})
  assert.deepEqual(await send('draft.get'),a)
  const b=await send('draft.put',{revision:a.revision,text:'新草稿'})
  assert.notEqual(b.revision,a.revision)
  const stale=await send('draft.put',{revision:a.revision,text:'离线内容'})
  assert(stale.conflict)
  assert.equal(stale.text,b.text)
  assert.deepEqual(await send('draft.get'),b)
  await send('draft.put',{revision:b.revision,text:''})
  assert.deepEqual(fs.readdirSync(dir),[])
  next.storage.getSelectedStorageBackend=()=>'basic_text'
  const c=await send('draft.put',{revision:(await send('draft.get')).revision,text:'本次会话'})
  assert.equal(c.persistent,false)
  assert.deepEqual(fs.readdirSync(dir),[])
  assert.equal(next.prepareUpgrade('2.10.2'),false)
})

for(const [op,thread] of [['thread.start',null],['turn.start','one'],['turn.queue','one'],['turn.steer','one']]){
  test(op+' retires the acknowledged draft revision, even before the final debounce',async t=>{
    const {host,s,dispatch,a,data}=await fixture(t)
    const scope={project:s.port.project,thread}
    if(thread)host.store.prefs.chat=thread
    const saved=await dispatch('draft.put',{...scope,revision:'empty',text:'写一份'})
    const editor=()=>host.desktopDraft({root:a,thread})
    assert.equal(editor().text,'写一份')
    s.port.submit=async()=>({accepted:true,thread:thread||'new'})
    const sent=await dispatch(op,{...scope,draftRevision:saved.revision,text:'写一份春季报告'})
    assert(sent.accepted)
    assert.equal(editor().text,'')
    assert.deepEqual(host.draftsList(),[])
    assert.deepEqual(fs.readdirSync(path.join(data,'mobile-drafts')),[])
    assert((await dispatch('draft.put',{...scope,revision:saved.revision,text:'写一份春季'})).conflict)
    assert.equal(editor().text,'')
  })
}
test('sending before a first draft write rejects a late write from the empty version',async t=>{
  const {s,dispatch}=await fixture(t)
  const scope={project:s.port.project,thread:null}
  s.port.submit=async()=>({accepted:true,thread:'new'})
  await dispatch('thread.start',{...scope,draftRevision:'empty',text:'新的报告'})
  const late=await dispatch('draft.put',{...scope,revision:'empty',text:'新的'})
  assert(late.conflict)
  assert.equal(late.text,'')
})

test('a later desktop edit, even identical to the submitted message, is not the phone draft',async t=>{
  const {host,s,dispatch,a}=await fixture(t)
  const scope={project:s.port.project,thread:null},text='写一份春季报告'
  const before=await dispatch('draft.put',{...scope,revision:'empty',text:'初稿'})
  const draftWrite=randomUUID()
  const writing=await dispatch('draft.put',{...scope,revision:before.revision,draftWrite,text:'初稿加一行'})
  const gate=Promise.withResolvers()
  s.port.submit=()=>gate.promise
  const sending=dispatch('thread.start',{...scope,draftRevision:before.revision,draftWrite,text})
  const desktop=host.desktopDraft({root:a,thread:null,revision:writing.revision,text,draftWrite})
  gate.resolve({accepted:true,thread:'new'})
  assert((await sending).accepted)
  const now=await dispatch('draft.get',scope)
  assert.equal(now.text,text)
  assert.equal(now.revision,desktop.revision)
  assert.equal(host.draftsList().length,1)
})

test('stale or unrelated write IDs, refused sends and non-send actions preserve the draft',async t=>{
  const {s,dispatch,host}=await fixture(t)
  const scope={project:s.port.project,thread:'one'}
  const saved=await dispatch('draft.put',{...scope,revision:'empty',draftWrite:randomUUID(),text:'工作区文字'})
  const args={...scope,draftRevision:saved.revision,text:'工作区文字已修改'}
  s.port.submit=async()=>{throw Error('rejected')}
  await assert.rejects(dispatch('turn.start',args))
  s.port.submit=async()=>({accepted:true})
  await dispatch('turn.interrupt',args)
  await dispatch('turn.start',{...args,draftRevision:'empty',draftWrite:randomUUID()})
  await dispatch('turn.start',{...scope,text:args.text})
  assert.deepEqual(await dispatch('draft.get',scope),saved)
  await dispatch('turn.start',{...scope,text:saved.text})
  assert.equal((await dispatch('draft.get',scope)).text,'','legacy exact match')
  const cleared=[]
  host.jobs.clearPhoneGrants=id=>cleared.push(id)
  host.stop()
  assert.deepEqual(cleared,[s.device])
  await assert.rejects(dispatch('draft.put',{...scope,revision:'empty',text:'撤销后'}))
})

test('trusted phone scope needs an explicit boolean and an authorized connection',async t=>{
  for(const [trustedPhone,control,expected] of [[true,true,true],[true,false,false],['true',true,false],[false,true,false]]){
    const {s}=await fixture(t,{trustedPhone,control})
    assert.equal(s.trustedPhone,expected)
    assert([...s.ports.values()].every(port=>port.trustedPhone===expected))
  }
})

async function relay(t){
  const server=new WebSocketServer({host:'127.0.0.1',port:0})
  await once(server,'listening')
  t.after(()=>{for(const ws of server.clients)ws.terminate();server.close()})
  return {server,origin:'http://127.0.0.1:'+server.address().port}
}
const wait=(ws,event)=>once(ws,event,{signal:AbortSignal.timeout(3500)})
async function newPair(t,legacy=false){
  const {host,s,peer}=await fixture(t,{unpaired:true})
  const {server,origin}=await relay(t)
  const connected=wait(server,'connection')
  s.origin=origin
  host.connect(s)
  const [socket]=await connected
  const reply=send=>{
    const response=wait(socket,'message')
    send()
    return response.then(([frame])=>peer.open(new Uint8Array(frame)))
  }
  const challenge=random()
  const hello=()=>reply(()=>socket.send(peer.seal({op:'hello',leaseVersion:1,challenge,...(legacy?{}:{pairVersion:1})})))
  const first=await hello()
  if(legacy)return {host,s,first}
  assert.deepEqual(first,{paired:false,pairVersion:1,challenge})
  assert(!host.status().verificationCode)
  assert(!s.ports&&!s.ticket&&!s.confirmed)
  const accepted=[]
  const approval=await reply(()=>host.confirm(peer.code,r=>accepted.push(r.state)))
  assert.equal(approval.paired,false)
  assert.deepEqual(Object.keys(approval.proof).sort(),['attemptsLeft','id','remainingMs'])
  assert(approval.proof.remainingMs>290000&&approval.proof.remainingMs<=300000)
  assert.equal(approval.proof.attemptsLeft,5)
  assert(!approval.ticket&&!approval.code&&!s.ports&&!s.confirmed&&!s.ticket&&!s.leaseUntil)
  const code=host.status().verificationCode
  assert(/^\d{4}$/.test(code))
  const wrong=code==='0000'?'0001':'0000'
  const attempt=(code,extra={})=>peer.seal({op:'pair.verify',proofId:approval.proof.id,challenge,code,...extra})
  const send=bytes=>reply(()=>socket.send(bytes))
  return {host,s,peer,socket,hello,accepted,attempt,code,wrong,send}
}

test('new pairing needs both approvals, ignores stale challenges and replay, then consumes the proof once',async t=>{
  const {host,s,peer,socket,hello,accepted,attempt,code,wrong,send}=await newPair(t)
  const expiry=s.end
  assert.throws(()=>host.confirm(peer.code))
  await assert.rejects(host.dispatch(s,{v:1,op:'project.list'}))
  socket.send(peer.seal({op:'project.list',request:random(),v:1}))
  socket.send(attempt(code,{challenge:random()}))
  socket.send(attempt(code,{proofId:random()}))
  assert.equal((await hello()).proof.attemptsLeft,5)
  const failed=attempt(wrong)
  assert.equal((await send(failed)).proof.attemptsLeft,4)
  socket.send(failed)
  assert.equal((await hello()).proof.attemptsLeft,4)
  assert(!s.ports&&!s.confirmed&&!s.ticket&&!s.leaseUntil)
  assert.equal(s.end,expiry)
  assert.deepEqual(accepted,[])
  const valid=attempt(code)
  const online=await send(valid)
  assert(online.paired&&online.ticket&&online.until)
  assert.deepEqual(accepted,['online'])
  assert(!s.proof&&!host.status().verificationCode)
  assert(s.confirmed&&s.ports.size>0)
  socket.send(valid)
  socket.send(attempt(code))
  assert((await hello()).paired)
  assert.deepEqual(accepted,['online'])
})

test('five wrong codes revoke the invitation, close the channel and invalidate the unused correct code',async t=>{
  const {host,s,attempt,wrong,code,send,accepted}=await newPair(t)
  const id=s.proof.id
  for(let left=4;left>0;left--){
    const response=await send(attempt(wrong))
    assert.equal(response.proof.attemptsLeft,left)
    assert.equal(host.status().attemptsLeft,left)
  }
  const closed=await send(attempt(wrong))
  assert.deepEqual(closed,{revoked:true,reason:'attempts'})
  assert.equal(host.status().issue,'attempts')
  assert(!s.proof&&!s.ports&&!s.confirmed&&!s.ticket&&!host.session)
  host.verifyPhone(s,{proofId:id,code,challenge:s.challenge})
  assert.deepEqual(accepted,[])
})

test('expired or cancelled approvals and old phones cannot authorize a new connection',async t=>{
  const legacy=await newPair(t,true)
  assert.deepEqual(legacy.first,{revoked:true,reason:'upgradePhone'})
  assert(!legacy.host.session&&!legacy.s.ticket&&!legacy.s.ports)
  const cancelled=await newPair(t)
  const stopped=await cancelled.send(cancelled.peer.seal({op:'disconnect'}))
  assert(stopped.revoked)
  assert(!cancelled.s.proof&&!cancelled.host.session)
  const {host,s,code,accepted}=await newPair(t)
  t.mock.method(Date,'now',()=>s.end)
  host.verifyPhone(s,{proofId:s.proof.id,code,challenge:s.challenge})
  assert(!host.session&&!s.proof&&!s.ports&&!s.ticket)
  assert.equal(host.status().issue,'expired')
  assert.deepEqual(accepted,[])
})

test('loopback: a delayed save reply and lost send receipt settle once across reconnection',async t=>{
  const {host,s,peer,store,a}=await fixture(t,{receipts:true})
  const {server,origin}=await relay(t)
  const scope={thread:null,project:s.port.project}
  const selection={provider:'local',model:'fixture',effort:'none'}
  host.models.menu=()=>({providers:[{id:'local',models:[{id:'fixture',levels:['none']}]}],selection})
  const prompts=[]
  host.start=(_grants,_chat,text)=>{
    prompts.push(text)
    store.history.set('new',{id:'new',project:a})
    return {thread:'new'}
  }
  s.origin=origin
  let socket
  const exchange=async packet=>{
    const response=wait(socket,'message')
    socket.send(peer.seal(packet))
    return new Uint8Array((await response)[0])
  }
  const connect=async()=>{
    const connected=wait(server,'connection')
    host.connect(s)
    socket=(await connected)[0]
    const challenge=random()
    assert.equal(peer.open(await exchange({op:'hello',leaseVersion:1,opening:true,challenge})).challenge,challenge)
  }
  const call=async(op,args={})=>{
    const response=peer.open(await exchange({op,request:random(),v:1,...scope,...args}))
    assert(!response.error,response.error)
    return response.data
  }
  await connect()
  const draft=await call('thread.draft')
  assert.equal(draft.phone.draftReceipts,true)
  let local='',desktop=''
  const held=Promise.withResolvers(),written=Promise.withResolvers()
  const phone=draftSync({read:()=>call('draft.get'),local:()=>local,notify(){},apply:text=>local=text,writeId:randomUUID,
    put:async(text,revision,draftWrite)=>{
      const reply=await call('draft.put',{text,revision,draftWrite})
      written.resolve()
      await held.promise
      return reply
    }})
  const cache={}
  const editor=()=>draftSync({cache,local:()=>desktop,apply:text=>desktop=text,notify(){},
    read:()=>host.desktopDraft({root:a}),put:()=>assert.fail('must not rewrite the old draft')})
  let pc=editor()
  t.after(()=>{pc.stop(false);phone.stop(false);held.resolve()})
  await phone.poll()
  local='写一份'
  const saving=phone.poll()
  await written.promise
  await pc.poll()
  assert.equal(desktop,local)
  pc.stop(false)
  local='重新起草一份报告'
  const send={id:randomUUID(),...phone.receipt(),selection,text:local,revision:draft.revision}
  assert(send.draftWrite)
  // Deliberately discard the send reply before opening the encrypted frame.
  await exchange({op:'thread.start',request:random(),v:1,...scope,...send})
  phone.stop(false)
  held.resolve();await saving
  host.pause('lock-screen');host.resume('unlock-screen')
  await connect()
  assert.deepEqual(await call('operation.status',{id:send.id}),{accepted:true,thread:'new'})
  assert.deepEqual(prompts,[send.text])
  pc=editor()
  await pc.poll()
  assert.equal(desktop,'')
  const restored=host.desktopDraft({root:a,revision:cache.base.revision,text:send.text})
  assert((await call('thread.start',send)).duplicate)
  assert.equal((await call('draft.get')).revision,restored.revision)
  assert.deepEqual(prompts,[send.text])
})

test('A real loopback socket after update answers the NEW mobile challenge and preserves both replay counters',async t=>{
  const {host,next,s,peer,resume}=await fixture(t,{days:7})
  const oldPhone=peer.seal({op:'hello',challenge:random()})
  s.channel.open(oldPhone)
  const oldDesktop=s.channel.seal({test:true})
  peer.open(oldDesktop)
  const {server,origin}=await relay(t)
  const connection=wait(server,'connection')
  assert(host.prepareUpgrade('2.10.1'))
  assert(restoreUpgrade(next,'2.10.1',origin))
  assert(!fs.existsSync(resume))
  const [socket]=await connection
  assert.equal(next.session.leaseUntil,s.leaseUntil)
  assert.throws(()=>next.session.channel.open(oldPhone))
  assert.throws(()=>peer.open(oldDesktop))
  const challenge=random()
  const response=wait(socket,'message')
  socket.send(peer.seal({op:'hello',leaseVersion:1,opening:true,challenge}))
  const [frame]=await response
  const answer=peer.open(new Uint8Array(frame))
  assert.equal(answer.paired,true)
  assert.equal(answer.until,s.leaseUntil)
  assert(answer.challenge===challenge,'A restored phone ignores a missing or old challenge')
  next.stop()
  assert.equal(next.restoreUpgrade('2.10.1'),false)
})

test('Locking invalidates a pending mutating operation even if the desktop unlocks before the guard runs',{timeout:5000},async t=>{
  const {host,s,peer,dispatch}=await fixture(t)
  const {server,origin}=await relay(t)
  const connection=wait(server,'connection')
  s.origin=origin
  host.connect(s)
  const [socket]=await connection
  const hello=wait(socket,'message')
  socket.send(peer.seal({op:'hello',leaseVersion:1,opening:true,challenge:random()}))
  peer.open(new Uint8Array((await hello)[0]))
  const draft={project:s.port.project,thread:'one'}
  const before=await dispatch('draft.get',draft)
  let entered,release,done
  const waiting=new Promise(resolve=>{entered=resolve})
  const gate=new Promise(resolve=>{release=resolve})
  const finished=new Promise(resolve=>{done=resolve})
  host.guard=async run=>{entered();await gate;try{return await run()}finally{done()}}
  socket.send(peer.seal({op:'draft.put',request:random(),v:1,...draft,revision:before.revision,text:'not authorized after lock'}))
  await waiting
  host.pause('lock-screen')
  host.resume('unlock-screen')
  release()
  await finished
  const after=await dispatch('draft.get',draft)
  assert.deepEqual(after,before,'A request from a prior socket cannot act once that socket is gone')
})

for(const secure of [true,false])test('a replacement folder at the old path cannot inherit a '+(secure?'cached encrypted':'session-only')+' unsent draft',async t=>{
  const {host,s,a,dispatch}=await fixture(t,{all:false})
  if(!secure)host.storage.isEncryptionAvailable=()=>false
  const first={project:s.port.project,thread:null}
  const base=await dispatch('draft.get',first)
  const saved=await dispatch('draft.put',{...first,privacyAware:true,revision:base.revision,text:'isolated draft',omitMemory:true})
  const pair=async()=>{
    host.stop()
    await host.pair({automatic:true,days:3,all:false,project:a})
    const current=host.session,phone=endpoint(),peer=phone.connect(current.key.pub,current.room,'phone')
    Object.assign(current,{state:'pending',peer:phone.pub,channel:current.key.connect(phone.pub,current.room,'host'),
      device:digest(phone.pub),challenge:random(),supportsLease:true,supportsProof:true})
    const screen=host.confirm(peer.code)
    host.verifyPhone(current,{proofId:current.proof.id,challenge:current.challenge,code:screen.verificationCode})
    assert(current.confirmed)
    return (op,extra)=>host.dispatch(current,{v:1,op,device:current.device,project:current.port.project,thread:null,privacyAware:true,...extra})
  }
  host.stop()
  fs.renameSync(a,a+'-saved')
  fs.mkdirSync(a)
  const other=await pair()
  assert.equal(host.draftsList().length,0)
  const fresh=await other('draft.get')
  assert.equal(fresh.text,'')
  assert(!fresh.omitMemory)
  assert((await other('draft.put',{revision:saved.revision,text:'stale'})).conflict)
  const second=await other('draft.put',{revision:fresh.revision,text:'other project'})
  assert.equal(second.text,'other project')
  assert.equal(host.draftsList().length,1)
  assert.equal(host.desktopDraft({root:a,thread:null}).text,'other project')
  if(secure){
    const reloaded=new CompanionHost({store:host.store,storage:host.storage,data:host.data})
    assert.equal(reloaded.draftsList().length,1)
    assert.equal(reloaded.desktopDraft({root:a,thread:null}).text,'other project')
  }
  host.stop()
  fs.renameSync(a,a+'-other')
  fs.renameSync(a+'-saved',a)
  const restored=await pair()
  const checked=await restored('draft.get')
  assert.equal(host.draftsList().length,1)
  assert.equal(host.desktopDraft({root:a,thread:null}).text,'isolated draft')
  assert.equal(checked.text,'isolated draft')
  assert(checked.omitMemory)
})

test('A cold phone can locate an older conversation without expanding a grant or loading its messages',async t=>{
  const {dispatch,store,a}=await fixture(t)
  const head=await dispatch('thread.list')
  const project=head.rows.find(r=>r.id==='one').project
  const resumeAt={project,thread:'one'}
  for(let i=0;i<36;i++)store.history.set('more'+i,{id:'more'+i,title:'Recent',updated:1000+i,project:a})
  const found=await dispatch('thread.list',{resumeAt})
  assert(!found.rows.some(r=>r.id==='one'))
  assert.deepEqual(found.resumeRow,{id:'one',title:'one',project,kind:'work',phoneHome:false})
  for(const args of [{query:'Recent'},{filter:'active'},{scopeId:head.rows.find(r=>r.id==='two').project},
    {resumeAt:{project,thread:'two'}},{page:1}]){
    assert(!(await dispatch('thread.list',{resumeAt,...args})).resumeRow)
  }
  store.history.get('one').archived=true
  assert(!(await dispatch('thread.list',{resumeAt})).resumeRow)
  store.history.delete('one')
  assert(!(await dispatch('thread.list',{resumeAt})).resumeRow)
})
test('A read-only guest cannot use a reconnect hint to retrieve an out-of-list thread',async t=>{
  const {dispatch}=await fixture(t,{control:false})
  const head=await dispatch('thread.list')
  const project=head.rows.find(r=>r.id==='one').project
  assert(!(await dispatch('thread.list',{resumeAt:{project,thread:'one'}})).resumeRow)
})

test('an absolute lease expires during lock or suspension, without another heartbeat or status query',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:2000000000000})
  const events=[]
  const host=Object.assign(Object.create(CompanionHost.prototype),{
    jobs:{clearPhoneGrants:key=>events.push(key),entries:new Map()}
  })
  const owner={confirmed:true,device:'first',paused:new Set(['lock-screen']),leaseUntil:Date.now()+7*day}
  host.session=owner
  host.expireLease(owner)
  t.mock.timers.tick(7*day-1)
  assert.equal(host.session,owner)
  t.mock.timers.tick(1)
  assert.equal(host.session,null)
  assert.deepEqual(events,['first'])
  assert.equal(host.issue,'expired')
  const replacement=host.session={confirmed:true,device:'second',leaseUntil:Date.now()+day}
  host.expireLease(owner)
  assert.equal(host.session,replacement)
  assert.deepEqual(events,['first'])
})


test('multiple independently paired phones share a single inbox and only their own device grants',async t=>{
  const {CompanionPool}=await import('../src/companion-pool.mjs')
  const {host,store,data,jobs,grants,c}=await fixture(t,{receipts:true})
  host.stop()
  store.isLoose=p=>p===c
  store.workspace=()=>c
  store.get=id=>store.history.get(id)
  store.history.delete('third')
  const models={connections:()=>grants,authorize:()=>grants,prepareLocal:async()=>{}}
  const setup=()=>{
    const pool=new CompanionPool({store,jobs,data,models,storage:host.storage,guard:r=>r()})
    const newHost=pool.newHost.bind(pool)
    pool.newHost=()=>{const h=newHost();h.watch=()=>{};return h}
    return pool
  }
  const pool=setup(),next=setup()
  t.after(()=>{pool.stop();next.stop()})
  const connect=async (all,trustedPhone,previous)=>{
    const result=await pool.pair({automatic:true,all,project:store.prefs.project,days:7,
      add:!!previous,previous,trustedPhone})
    const {session:s,host:h}=pool
    const phone=endpoint(),peer=phone.connect(s.key.pub,s.room,'phone')
    Object.assign(s,{state:'pending',peer:phone.pub,channel:s.key.connect(phone.pub,s.room,'host'),
      device:digest(phone.pub),challenge:random(),supportsLease:true,supportsProof:true})
    assert.throws(()=>pool.confirm(peer.code,null,randomUUID()))
    const screen=pool.confirm(peer.code,null,result.key)
    assert.equal(screen.state,'proof')
    h.verifyPhone(s,{proofId:s.proof.id,challenge:s.challenge,code:screen.verificationCode})
    assert.equal(s.confirmed,true)
    return {s,h,key:result.key,run:(op,x)=>h.dispatch(s,{v:1,op,device:s.device,...x})}
  }
  const first=await connect(true,true)
  await assert.rejects(pool.pair({automatic:true,days:7,all:true}))
  const second=await connect(true,false,first.key)
  const limited=await connect(false,false,second.key)
  assert.equal(pool.status().phones.length,3)
  const {project}=await first.run('project.newDraft',{scopeId:'all',phoneHome:true})
  assert.equal((await second.run('project.newDraft',{scopeId:'all',phoneHome:true})).project,project)
  assert(!limited.s.ports.has(project))
  assert(first.s.ports.get(project).trustedPhone)
  assert(!second.s.ports.get(project).trustedPhone)
  assert.notEqual(first.s.ports.get(project).uploads,second.s.ports.get(project).uploads)
  store.history.set('our-phone',{id:'our-phone',project:c,standalone:true,phoneHome:Date.now(),title:'手机端'})
  assert.equal((await second.run('project.newDraft',{scopeId:'all',phoneHome:true})).thread.id,'our-phone')
  const params={project,thread:'our-phone'}
  const old=await first.run('draft.get',params)
  const a=await first.run('draft.put',{...params,revision:old.revision,text:'phone A'})
  assert.notEqual(a.revision,old.revision)
  assert.equal((await second.run('draft.get',params)).text,'phone A')
  await assert.rejects(limited.run('draft.get',params))
  jobs.entries.set('second',{chat:{turns:[{companion:second.s.device}]}})
  pool.pick(limited.key,true)
  assert.equal(pool.sessions.length,2)
  assert(jobs.entries.has('second'))
  const ids=pool.sessions.map(s=>s.device).sort()
  jobs.entries.clear()
  assert(pool.prepareUpgrade('3.2.0'))
  assert(next.restoreUpgrade('3.2.0'))
  assert.deepEqual(next.sessions.map(s=>s.device).sort(),ids)
  assert.equal(next.sessions.filter(s=>s.trustedPhone).length,1)
  const oldPhone=next.session
  next.pick(next.selected,true)
  assert(!next.active(oldPhone))
  assert(next.active(next.session))
  assert.equal(next.sessions.length,1)
})

test('revocation fences commands immediately and a phone stranded for 16s gets only the final notice',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:2000000000000})
  const {host,s,peer,dispatch}=await fixture(t,{days:7})
  const packets=[]
  const socket=s.socket=Object.assign(new EventEmitter(),{
    readyState:1,bufferedAmount:0,
    send(packet){packets.push(new Uint8Array(packet))},
    close(){this.readyState=2;this.emit('close')}
  })
  s.notices=true
  host.stop()
  assert.equal(host.session,null)
  assert(!host.active(s))
  assert.equal(packets.length,1)
  assert.equal(socket.readyState,1)
  const before=s.channel.counters()
  const late=peer.seal({op:'hello',opening:true})
  socket.bufferedAmount=500000
  socket.emit('message',late,true)
  socket.bufferedAmount=0
  socket.emit('message','text',false)
  t.mock.timers.tick(16500)
  assert.equal(packets.length,1,'no periodic traffic while the phone is gone')
  for(let n=0;n<100;n++)socket.emit('message',late,true)
  assert.equal(packets.length,2)
  assert.deepEqual(peer.open(packets[1]),{revoked:true})
  assert.throws(()=>peer.open(packets[0]),/Stale message/)
  await assert.rejects(()=>dispatch('device.status'))
  for(let n=0;n<8;n++){
    t.mock.timers.tick(1000)
    socket.emit('message',late,true)
  }
  assert.equal(packets.length,5)
  assert(packets.every(p=>Buffer.from(p).equals(Buffer.from(packets[0]))))
  assert.deepEqual(s.channel.counters(),before)
  t.mock.timers.tick(5500)
  assert.equal(socket.readyState,2)
  assert.equal(socket.listenerCount('message'),0)
  socket.emit('message',late,true)
  assert.equal(packets.length,5)
})
