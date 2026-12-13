import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {WebSocketServer} from 'ws'
import {MobileModels} from '../src/mobile-models.mjs'
import {CompanionHost} from '../src/companion-host.mjs'
import {restoreUpgrade} from '../src/companion-resume.mjs'
import {endpoint,random} from '../companion/channel.mjs'
import {digest} from '../src/task-ledger.mjs'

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
async function fixture(t,{days=3,all=true,control=true,old=false,loose=false}={}){
  const data=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'tc-lease-')))
  const [a,b,c]=['工作 A','B','Later'].map(name=>path.join(data,name))
  for(const root of [a,b,c])fs.mkdirSync(root)
  const stopped=[]
  const jobs={entries:new Map(),get(){},stop(id){stopped.push(id);this.entries.delete(id)}}
  const store={prefs:{project:a,projects:[a,b],mode:'review'},ledger:{id:random()},history:new Map()}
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
    host.stop();next.stop()
    fs.rmSync(data,{recursive:true,force:true})
  })
  let watches=0
  host.watch=()=>{watches++}
  await host.pair({automatic:true,days,all,project:a})
  const s=host.session,phone=endpoint(),peer=phone.connect(s.key.pub,s.room,'phone')
  Object.assign(s,{state:'pending',peer:phone.pub,channel:s.key.connect(phone.pub,s.room,'host'),
    device:digest(phone.pub),challenge:random(),supportsLease:!old})
  host.confirm(peer.code)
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

async function relay(t){
  const server=new WebSocketServer({host:'127.0.0.1',port:0})
  await once(server,'listening')
  t.after(()=>{for(const ws of server.clients)ws.terminate();server.close()})
  return {server,origin:'http://127.0.0.1:'+server.address().port}
}
const wait=(ws,event)=>once(ws,event,{signal:AbortSignal.timeout(3500)})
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
