import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {Store} from '../src/store.mjs'

function fixture(t){
  const tmp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'techcode-bin-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  const root=path.join(tmp,'Project'),data=path.join(tmp,'Data')
  fs.mkdirSync(root)
  const reload=()=>new Store(data,root),s=reload()
  s.select('local','example')
  s.newChat()
  const c=s.begin('hello',[],{mediaInput:[{text:'test',name:'a.txt'}]})
  c.turns[0].status='done';c.memory='my private note'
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
