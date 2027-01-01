import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {Store} from '../src/store.mjs'
import {finishFixture} from './fixture-finished.mjs'

function fixture(t){
  const tmp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'techcode-bin-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  const root=path.join(tmp,'Project'),data=path.join(tmp,'Data')
  fs.mkdirSync(root)
  const reload=()=>new Store(data,root),s=reload()
  s.select('local','example')
  s.newChat()
  const c=s.begin('hello',[],{mediaInput:[{text:'test',name:'a.txt'}]})
  finishFixture(c.turns[0]);c.memory='my private note'
  s.save(c)
  const {bin}=s,claim=bin.eligible(c)
  assert.ok(claim)
  return {root,tmp,s,bin,c,claim,reload,dir:c.project}
}

test('an authenticated untouched workspace, media and private notes come back after restart',t=>{
  const {s,bin,reload,c,dir,claim}=fixture(t)
  const ticket=bin.move(c.id,[],claim)
  assert.ok(!s.history.has(c.id)&&!s.get(c.id)&&!fs.existsSync(dir))
  assert.notEqual(s.prefs.project,dir)
  const reopened=reload()
  assert.equal(reopened.bin.rows()[0].id,c.id)
  const restored=reopened.bin.restore(ticket)
  assert.equal(restored.memory,c.memory)
  assert.equal(fs.readFileSync(reopened.mediaFile(c.id,restored.turns[0].media[0]),'utf8'),'test')
  assert.ok(fs.statSync(dir).isDirectory())
  assert.equal(reopened.bin.eligible(c),claim)
  assert.throws(()=>reopened.bin.restore(ticket))
})

test('archived branches and recycled chats protect a shared directory until the last transfer',async t=>{
  const {s,c,claim,dir,bin,tmp}=fixture(t)
  s.branch(c.id,c.turns[0].id)
  const branch=s.get(s.prefs.chat)
  branch.archived=Date.now();s.save(branch);s.newChat()
  const move=id=>bin.move(id,[],claim)
  assert.equal(bin.eligible(c),undefined)
  const first=move(c.id),second=move(branch.id)
  assert.ok(fs.existsSync(dir))
  const trash=p=>fs.renameSync(p,path.join(tmp,path.basename(p)))
  await bin.discard(first,trash,()=>[],claim)
  assert.ok(fs.existsSync(dir))
  await bin.discard(second,trash,()=>[],claim)
  assert.ok(!fs.existsSync(dir))
})

test('shared notes, projects, linked folders, active work, paused schedules and open workspaces block cleanup',t=>{
  const {s,c,dir,bin,claim}=fixture(t)
  const prefs=s.prefs
  for(const values of [{projects:[dir]}, {folders:{a:[dir]}}, {memories:{[dir]:'shared'}},
    {extraRoots:[dir]}, {chat:null,project:dir}]){
    s.prefs={...prefs,...values}
    assert.equal(bin.eligible(c),undefined)
  }
  s.prefs=prefs
  for(const refs of [null,[dir],[path.join(dir,'draft')],[path.dirname(dir)]])
    assert.equal(bin.eligible(c,refs),undefined)
  assert.equal(bin.eligible({...c,standalone:false}),undefined)
  assert.equal(bin.eligible(c),claim)
  bin.move(c.id,[dir],claim)
  assert.ok(fs.existsSync(dir))
})

test('files, old and user-created folders, changed stamps and forged proofs are never removed',t=>{
  const {bin,c,claim,dir,root}=fixture(t)
  const old=path.join(root,'20261203-chat-fffeee11')
  fs.mkdirSync(old)
  const manual={...c,project:old}
  assert.equal(bin.eligible(manual),undefined)
  fs.copyFileSync(bin.proof(dir),bin.proof(old))
  assert.equal(bin.eligible(manual),undefined)
  fs.utimesSync(dir,1000,1000)
  assert.equal(bin.eligible(c),undefined)
  const hidden=path.join(dir,'.my-file')
  fs.writeFileSync(hidden,'keep')
  const proof=bin.proof(dir)
  fs.writeFileSync(proof,fs.readFileSync(proof,'utf8').replace(claim,'fake'))
  const ticket=bin.move(c.id,[],claim)
  assert.equal(fs.readFileSync(hidden,'utf8'),'keep')
  assert.equal(bin.restore(ticket).id,c.id)
})

test('a recreated path or junction cannot be overwritten during undo or cleanup',t=>{
  const {bin,c,claim,dir,tmp}=fixture(t)
  const ticket=bin.move(c.id,[],claim)
  fs.mkdirSync(dir)
  assert.throws(()=>bin.restore(ticket))
  fs.rmdirSync(dir)
  const other=path.join(tmp,'user')
  fs.mkdirSync(other)
  fs.symlinkSync(other,dir,process.platform==='win32'?'junction':'dir')
  try{
    assert.equal(bin.eligible(c),undefined)
    assert.throws(()=>bin.restore(ticket))
    assert.ok(fs.existsSync(other))
  }finally{fs.unlinkSync(dir)}
  bin.restore(ticket)
})

test('content edits and unknown files prevent system transfer; references are rechecked after awaiting it',async t=>{
  const {bin,c,tmp,claim,dir}=fixture(t)
  const ticket=bin.move(c.id,[dir],claim)
  const folder=bin.location(ticket)
  const added=path.join(folder,'my-notes')
  fs.writeFileSync(added,'keep')
  await assert.rejects(bin.discard(ticket,()=>assert.fail('unexpected transfer'),()=>[],claim))
  fs.unlinkSync(added)
  const chat=path.join(folder,'records','chat.json')
  const raw=fs.readFileSync(chat)
  fs.writeFileSync(chat,JSON.stringify({...c,title:'changed'}))
  assert.throws(()=>bin.restore(ticket))
  fs.writeFileSync(chat,raw)
  const refs=[]
  await bin.discard(ticket,p=>{fs.renameSync(p,path.join(tmp,'external'));refs.push(dir)},()=>refs,claim)
  assert.ok(fs.existsSync(dir))
  assert.throws(()=>bin.restore('../chat'))
})

test('batch only transfers the confirmed snapshot, leaving changed and new records',async t=>{
  const {s,bin,c,dir,claim,tmp}=fixture(t)
  const ticket=bin.move(c.id,[],claim)
  assert(!fs.existsSync(dir))
  const snapshot=bin.batch([])
  const later=s.begin('later',[])
  later.turns[0].status='done';s.save(later)
  fs.writeFileSync(path.join(later.project,'keep.txt'),'keep')
  const b=bin.move(later.id,[],undefined)
  const moved=await bin.empty(snapshot,file=>fs.renameSync(file,path.join(tmp,'sim-trash')),()=>[])
  assert.equal(moved.moved,1)
  assert(!fs.existsSync(path.join(bin.home,ticket)))
  assert.equal(bin.rows()[0].ticket,b)
  const next=bin.batch([])
  fs.writeFileSync(path.join(bin.home,b,'records','chat.json'),'{}')
  assert.equal((await bin.empty(next,()=>assert.fail(),()=>[])).skipped,1)
  assert.equal(fs.readFileSync(path.join(later.project,'keep.txt'),'utf8'),'keep')
})

test('project deletion rejects stale memory, busy chats and rolls back a failed move',t=>{
  const {s,bin,root}=fixture(t)
  const ready=()=>false
  for(const prompt of ['abc','def']){
    s.project(root)
    const c=s.begin(prompt,[])
    c.turns[0].status='done';s.save(c)
  }
  const snapshot=bin.projectSnapshot(root,ready)
  assert.throws(()=>bin.removeProject(snapshot,()=>true,true))
  s.change({memories:{[root]:'revised'}})
  assert.throws(()=>bin.removeProject(snapshot,ready,true))
  const next=bin.projectSnapshot(root,ready)
  const move=bin.move.bind(bin)
  bin.move=(id,...args)=>{if(id===next.ids[1])throw Error('locked');return move(id,...args)}
  assert.throws(()=>bin.removeProject(next,ready,true),/locked/)
  assert(next.ids.every(id=>s.get(id)))
  assert.equal(s.prefs.memories[root],'revised')
  bin.move=move
  bin.removeProject(next,ready,true)
  assert.equal(s.prefs.memories[root],undefined)
  assert.equal(bin.rows().length,2)
  assert(fs.existsSync(root))
})

test('a verified movie over 8 MiB survives recycle and restore, no other binary gets a larger limit',t=>{
  const {s,c,claim,bin,reload}=fixture(t)
  const data=Buffer.alloc(8*1024*1024+4)
  data.write('ftyp',4)
  const m={kind:'binary',name:'replay.mp4',id:'4f935430-921e-42b4-ad09-7d04d78ea0cf',size:data.length,
    sha256:createHash('sha256').update(data).digest('hex')}
  c.turns[0].media.push(m)
  fs.writeFileSync(s.mediaFile(c.id,m,true),data,{flag:'wx'})
  s.save(c)
  const ticket=bin.move(c.id,[],claim)
  const reloaded=reload()
  reloaded.bin.restore(ticket)
  assert.ok(fs.readFileSync(reloaded.mediaFile(c.id,m)).equals(data))
  m.name='other.zip'
  reloaded.save(c)
  assert.throws(()=>reloaded.bin.move(c.id,[],claim))
})

import {CompanionHost} from '../src/companion-host.mjs'
import {digest} from '../src/task-ledger.mjs'
import {scopeEntry,syncDraft,verifiedInstallDraft} from '../src/companion-scope.mjs'

function pairedDraft(t,persistent=true){
  const env=fixture(t)
  const {s,c,tmp}=env
  const storage={
    isEncryptionAvailable:()=>persistent,
    encryptString:s=>Buffer.from(s,'utf8').map(v=>v^35),
    decryptString:b=>b.map(v=>v^35).toString('utf8')
  }
  const attach=store=>{
    store.ledger??={id:'fixture',remove:{run(){}}}
    return new CompanionHost({data:tmp,store,storage})
  }
  const host=attach(s)
  const folder=scopeEntry(s,c.project,true)
  const port={control:true,allowed:id=>id===c.id,valid:()=>true,folder,project:digest([s.ledger.id,c.project,'standalone'])}
  const draft=syncDraft(host,port,{op:'draft.put',thread:c.id,text:'remember unsent',revision:'empty',omitMemory:true})
  const file=path.join(tmp,'mobile-drafts',digest([port.project,c.id])+'.dat')
  return {...env,host,port,draft,file,attach}
}

for(const persistent of [true,false])test('a phone draft keeps its workspace identity until explicit transfer '+persistent,async t=>{
  const {host,c,port,bin,dir,file,draft}=pairedDraft(t,persistent)
  assert.equal(bin.eligible(c),undefined)
  const ticket=bin.move(c.id,[],bin.eligible(c))
  assert(fs.existsSync(dir))
  assert.deepEqual(host.draftsList(),[])
  bin.restore(ticket)
  assert.deepEqual(syncDraft(host,port,{op:'draft.get',thread:c.id}),draft)
  const again=bin.move(c.id,[],bin.eligible(c))
  let before
  if(persistent)before=fs.readFileSync(file)
  await assert.rejects(bin.discard(again,async()=>{throw Error('OS declined')},()=>[]),/declined/)
  if(persistent)assert.deepEqual(fs.readFileSync(file),before)
  assert.deepEqual(bin.checked(again).chat.id,c.id)
  const accepted=path.join(path.dirname(file),'..','mock-recycle')
  const report=await bin.empty(bin.batch([]),async p=>fs.renameSync(p,accepted),()=>[])
  assert.equal(report.moved,1)
  assert(!fs.existsSync(file))
  const payloads=fs.readdirSync(accepted).filter(x=>x.endsWith('.dat'))
  assert.equal(payloads.length,persistent?1:0)
  if(persistent)assert.deepEqual(fs.readFileSync(path.join(accepted,payloads[0])),before)
  assert.equal(host.drafts.size,0)
  assert(![...host.texts.values()].some(x=>x.text))
})

test('a restart during OS transfer recovers exactly the original matching draft and title',async t=>{
  const {c,bin,file,attach,reload,port,draft}=pairedDraft(t)
  const ticket=bin.move(c.id,[],bin.eligible(c))
  let rebooted
  await assert.rejects(bin.discard(ticket,async dir=>{
    assert(!fs.existsSync(file))
    assert.equal(fs.readdirSync(dir).length,3)
    const store=reload()
    rebooted=attach(store)
    assert.equal(store.bin.restore(ticket).id,c.id)
    throw Error('interrupted')
  },()=>[]),/interrupted/)
  assert.equal(rebooted.draftsList().length,1)
  assert.deepEqual(syncDraft(rebooted,port,{op:'draft.get',thread:c.id}),draft)
})

test('changing an encrypted draft to an unrelated file cannot transfer it to OS trash',async t=>{
  const {c,bin,file}=pairedDraft(t)
  const ticket=bin.move(c.id,[],bin.eligible(c))
  fs.writeFileSync(file,'unrelated')
  let calls=0
  await assert.rejects(bin.discard(ticket,async()=>calls++,()=>[]))
  assert.equal(calls,0)
  assert.equal(fs.readFileSync(file,'utf8'),'unrelated')
  assert.equal(bin.checked(ticket).chat.id,c.id)
})

test('a half-staged draft with two matching names can be recovered but other links stay untouched',t=>{
  const {bin,c,file,reload,attach,port,draft}=pairedDraft(t)
  const ticket=bin.move(c.id,[],bin.eligible(c))
  const other=path.join(bin.location(ticket),'pending-'+path.basename(file))
  fs.linkSync(file,other)
  const outside=path.join(path.dirname(file),'ref')
  fs.linkSync(file,outside)
  const next=reload(),host=attach(next)
  assert.throws(()=>next.bin.restore(ticket))
  assert(fs.existsSync(outside)&&fs.existsSync(other))
  fs.unlinkSync(outside)
  assert.equal(next.bin.restore(ticket).id,c.id)
  assert.deepEqual(syncDraft(host,port,{op:'draft.get',thread:c.id}),draft)
})

test('transfer cannot retire another thread or a project draft',async t=>{
  const {bin,c,host,port,file}=pairedDraft(t)
  const loose=syncDraft(host,port,{op:'draft.put',thread:null,revision:'empty',text:'next draft'})
  const ticket=bin.move(c.id,[],bin.eligible(c))
  await bin.discard(ticket,async dir=>fs.renameSync(dir,path.join(path.dirname(file),'..','isolated-trash')),()=>[])
  assert(!fs.existsSync(file))
  assert.equal(host.drafts.size,1)
  assert.deepEqual(syncDraft(host,port,{op:'draft.get',thread:null}),loose)
})
test('a locked phone draft cache prevents cleanup of an empty workspace on a cold start',t=>{
  const {reload,tmp,c,dir}=pairedDraft(t)
  const fresh=reload()
  new CompanionHost({data:tmp,store:fresh,storage:{isEncryptionAvailable:()=>false}})
  assert.equal(fresh.bin.eligible(c),undefined)
  const ticket=fresh.bin.move(c.id,[],fresh.bin.eligible(c))
  assert(fs.existsSync(dir))
  assert.equal(fresh.bin.restore(ticket).id,c.id)
})

test('a visible saved badge is not proof: re-read the exact authorized draft on disk, fail closed on drift',t=>{
  const {host,c,port,file,draft}=pairedDraft(t)
  const verify=()=>verifiedInstallDraft(host,draft.revision)
  const p=host.store.prefs
  assert.equal(p.chat,c.id)
  assert.equal(verify(),true)
  assert.equal(verifiedInstallDraft(host,'0'.repeat(64)),false)
  assert.equal(verifiedInstallDraft(host,'empty'),false)
  const original=fs.readFileSync(file)
  const saved=JSON.parse(host.storage.decryptString(original))
  for(const delta of [{thread:'other'},{project:'new'},{text:'changed'},{revision:'other'},{omitMemory:false}]){
    fs.writeFileSync(file,host.storage.encryptString(JSON.stringify({...saved,...delta})))
    assert.equal(verify(),false)
    assert.equal(syncDraft(host,port,{op:'draft.get',thread:c.id}).text,draft.text)
  }
  fs.writeFileSync(file,original)
  assert.ok(verify())
  const backend=host.storage.getSelectedStorageBackend
  host.storage.getSelectedStorageBackend=()=>'basic_text'
  assert.equal(verify(),false)
  host.storage.getSelectedStorageBackend=backend
  c.archived=Date.now()
  host.store.save(c)
  assert.equal(verify(),false)
  delete c.archived
  host.store.save(c)
  assert.equal(verify(),true)
  fs.unlinkSync(file)
  assert.equal(verify(),false)
  assert.equal(fs.existsSync(file),false)
})
test('an in-memory mobile draft must still block installation',t=>{
  const {host,draft}=pairedDraft(t,false)
  assert.equal(verifiedInstallDraft(host,draft.revision),false)
})
