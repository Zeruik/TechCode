import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Store} from '../src/store.mjs'
import {finishFixture} from './fixture-finished.mjs'
import {Scheduler} from '../src/jobs.mjs'
import {execute} from '../src/actions.mjs'
import {requestsPrivacy} from '../src/turn-privacy.mjs'
import {historyFor,compressionFor} from '../src/context.mjs'
import {updateNotes,effectiveNotes} from '../src/rolling-memory.mjs'
import {discardNotes,noteSources} from '../src/note-control.mjs'
import {shareRows} from '../src/workflows.mjs'
import {handoffTurns,phoneNotes} from '../src/phone-policy.mjs'

const sign='OceanFlame91'
const visible='HarborNote77'
function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-notes-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const dir=path.join(root,'store'),project=path.join(root,'project')
  fs.mkdirSync(project)
  const reopen=()=>new Store(dir,project)
  const store=reopen()
  store.select('local','demo')
  const add=(prompt,opts={})=>{
    const c=store.begin(prompt,[],opts)
    const turn=c.turns.at(-1)
    finishFixture(turn);turn.end=Date.now();turn.items=[{kind:'text',content:'回复 '+prompt}]
    updateNotes(c,turn,store.prefs)
    store.save(c)
    return c
  }
  return {reopen,store,add,project}
}
const plain=c=>JSON.stringify(historyFor([...c.turns,null],{size:8192},0,true,false,compressionFor(c)).messages)
test('private marker stays visible in transcript only, no role memory, summaries, branch, skill or model handoff',t=>{
  const {store,add,reopen}=setup(t)
  const first=add(sign,{omitMemory:true,chatOnly:true,companion:'qa'})
  assert.equal(first.title.includes(sign),false)
  assert.equal(first.notes,undefined)
  assert.throws(()=>store.handoff('openai','gpt-5.4'),/交接/)
  assert.throws(()=>store.branch(first.id,first.turns[0].id),/记忆/)
  const c=add(visible)
  assert(plain(c).includes(visible))
  assert(!plain(c).includes(sign))
  for(const value of [phoneNotes(c,store.prefs),handoffTurns(c),shareRows(c),effectiveNotes(store,c)])assert(!JSON.stringify(value).includes(sign))
  const same=reopen()
  assert.equal(same.get(c.id).turns[0].prompt,sign)
  same.branch(c.id,c.turns[1].id)
  assert(!JSON.stringify(same.get(same.prefs.chat)).includes(sign))
  store.handoff('openai','gpt-5.4')
  assert(!JSON.stringify(store.get(store.prefs.chat)).includes(sign))
  assert.equal(store.get(c.id).turns.length,2)
})
test('automatic and manual compaction cannot pin hidden goals, worker steps, file names or stale summaries',()=>{
  const t={id:'hidden',omitMemory:true,prompt:sign,items:[{kind:'tool',summary:sign,patch:{},done:true},{kind:'text',content:sign}],goal:{text:sign,steps:[{evidence:sign}]}}
  const old={count:1,through:t.id,summary:sign}
  const turns=[t,...Array.from({length:12},(_,i)=>({id:String(i),prompt:'提案'.repeat(460),items:[{kind:'text',content:visible}]})),{prompt:'继续'}]
  for(const force of [false,true]){
    const r=historyFor(turns,{size:8192},900,true,force,old)
    assert(r.compression.count)
    assert(!JSON.stringify(r).includes(sign))
    const next=historyFor(turns,{size:32768},0,true,false,r.compression)
    assert(!JSON.stringify(next).includes(sign))
  }
  for(const text of ['请不要记住'+sign,'本轮不记录，'+sign,"Don’t remember this", 'do not save this in memory'])assert(requestsPrivacy(text))
  assert(!requestsPrivacy('请整理会议记录'))
})
test('an opt-out while a role is running applies to the entire turn, including late Remember and dequeue',async t=>{
  const {store,add}=setup(t)
  add(visible)
  const seen=[]
  let finish
  const pending=new Promise(ok=>{finish=ok})
  const jobs=new Scheduler(store,()=>{},null,async c=>{
    c.emit({type:'workerMemory',workers:[{name:sign}]})
    if(!seen.length){
      seen.push(c)
      await pending
    }
    else seen.push(c)
    return {suggestion:sign}
  })
  const c=store.begin('记录测试',[])
  jobs.enqueue(c,'')
  await new Promise(resolve=>setImmediate(resolve))
  const id=c.id,turn=c.turns.at(-1).id
  let saved=false
  const reminder=execute({canRemember:seen[0].canRemember,announce(){},signal:new AbortController().signal,
    confirm:async()=>{await pending;return true},remember(){saved=true}}, {name:'Remember',input:{text:sign}})
  jobs.follow(id,turn,'queue',sign,undefined,undefined,true)
  jobs.follow(id,turn,'queue',sign+'01',undefined,undefined,true)
  const [a,b]=c.followups
  jobs.follow(id,turn,'edit','corrected '+sign,b.id)
  jobs.follow(id,turn,'promote',a.text,a.id)
  assert(!seen[0].canRemember())
  finish()
  await assert.rejects(reminder,/不能保存/)
  for(let i=0;i<4&&jobs.get(id);i++)await jobs.get(id).job.done
  assert(!saved)
  assert.equal(seen.length,2)
  const final=store.get(id)
  assert(final.turns.slice(-2).every(t=>t.omitMemory&&!t.suggestion))
  assert(!final.workers?.length)
  assert(!plain(final).includes(sign))
  assert(!JSON.stringify(final.notes).includes(sign))
})
test('edit and retry still excludes the same message after abnormal termination',t=>{
  const {store,reopen}=setup(t)
  const c=store.begin(sign,[],{omitMemory:true})
  const s=reopen()
  const r=s.begin('new text',[],{},null,c.turns[0].id)
  assert(r.turns.at(-1).omitMemory)
  assert(!plain(r).includes('new text'))
})
test('shared erasure keeps private notes, rejects stale/wrong projects and cannot return on delayed save or restart',t=>{
  const {add,store,reopen,project}=setup(t)
  const c=add(sign),a={project,chat:c.id,scope:'project'}
  assert(!noteSources(store,a).rows[0].text.includes('回复'))
  const options={...a,all:true,version:noteSources(store,a).version}
  const copy=add(visible)
  assert.throws(()=>discardNotes(store,new Map(),options),/变化/)
  assert.throws(()=>noteSources(store,{...a,project:'other'}),/变化/)
  const current={...a,version:noteSources(store,a).version,source:c.id,turn:c.turns[0].id}
  assert.throws(()=>discardNotes(store,new Map([[c.id,true]]),current),/任务/)
  discardNotes(store,new Map(),current)
  store.save(structuredClone(copy))
  const other=effectiveNotes(reopen(),{project})
  assert(other.memory.includes(visible))
  assert(!other.memory.includes(sign))
  assert(plain(store.get(c.id)).includes(sign))
  const b={...a,scope:'chat'}
  const all={...b,version:noteSources(store,b).version,source:c.id,turn:c.turns[0].id}
  store.change({autoNotes:false})
  discardNotes(store,new Map(),all)
  store.save(copy)
  store.change({autoNotes:true})
  const after=reopen(),real=after.get(c.id)
  assert(!plain(real).includes(sign))
  assert(plain(real).includes(visible))
  assert.equal(real.turns[0].prompt,sign)
  assert(!JSON.stringify(effectiveNotes(after,real)).includes(sign))
  assert(!JSON.stringify(noteSources(after,b)).includes(sign))
})

test('an older settings and conversation backup cannot bring back discarded notes',t=>{
  const {add,store,reopen,project}=setup(t)
  const first=add(sign),c=add(visible),turn=first.turns[0].id
  const chat=path.join(store.dir(c.id),'chat.json')
  const saved=[store.file,chat].map(file=>[file,fs.readFileSync(file)])
  const rollBack=()=>{for(const [file,bytes] of saved)fs.writeFileSync(file,bytes);return reopen()}
  for(const scope of ['project','chat']){
    const q={project,chat:c.id,scope}
    discardNotes(store,new Map(),{...q,version:noteSources(store,q).version,source:c.id,turn})
    const restored=rollBack()
    const restoredChat=restored.get(c.id)
    assert(!JSON.stringify(noteSources(restored,q)).includes(sign),scope+' note exposed')
    assert(!effectiveNotes(restored,{project}).memory.includes(sign))
    assert.equal(plain(restoredChat).includes(sign),scope==='project')
    assert(plain(restoredChat).includes(visible))
    assert.equal(restoredChat.turns[0].prompt,sign)
    restored.save(structuredClone(c))
    assert(!JSON.stringify(noteSources(reopen(),q)).includes(sign))
  }
})

test('legacy deletion and pause survive an older preference file; explicit enable only affects allowed turns',t=>{
  const {add,store,reopen,project}=setup(t)
  const a=add(sign),c=add(visible),turn=a.turns[0].id
  const previous=fs.readFileSync(store.file)
  // A data directory from before the independent revocation ledger.
  fs.writeFileSync(store.file,JSON.stringify({...store.prefs,autoNotes:false,noteBlocks:{[c.id]:{[turn]:'all'}}}))
  const migrated=reopen()
  const decision=path.join(store.noteRecords.dir,c.id+'.json')
  const record=fs.readFileSync(decision,'utf8')
  assert(![sign,visible,project].some(v=>record.includes(v)))
  assert.equal(migrated.prefs.autoNotes,false)
  fs.writeFileSync(store.file,previous)
  const restored=reopen()
  assert.equal(restored.prefs.autoNotes,false)
  assert(!JSON.stringify(effectiveNotes(restored,c)).includes(visible))
  restored.change({autoNotes:true})
  restored.change({noteBlocks:{[c.id]:{[turn]:'shared'}}})
  const live=reopen()
  assert.equal(live.prefs.autoNotes,true)
  assert.equal(live.prefs.noteBlocks[c.id][turn],'all')
  assert(!JSON.stringify(effectiveNotes(live,c)).includes(sign))
  assert(JSON.stringify(effectiveNotes(live,c)).includes(visible))
  for(const t of c.turns){t.chatOnly=true;t.companion={}}
  assert(!phoneNotes(c,live.prefs).includes(sign))
  assert(phoneNotes(c,live.prefs).includes(visible))
})

test('damaged revocation cannot grant access to the affected source or suppress unrelated conversations',t=>{
  const {add,store,reopen}=setup(t)
  const a=add(sign)
  store.newChat()
  const b=add(visible)
  store.change({noteBlocks:{[a.id]:{[a.turns[0].id]:'all'}}})
  const file=path.join(store.noteRecords.dir,a.id+'.json')
  const bytes=fs.readFileSync(file,'utf8').replace('all','shared')
  fs.writeFileSync(file,bytes)
  const after=reopen()
  assert(after.unavailable.has(a.id))
  assert(!after.history.has(a.id))
  assert.throws(()=>after.get(a.id),/不可用/)
  assert.throws(()=>after.save(a),/不可用/)
  assert(plain(after.get(b.id)).includes(visible))
  assert.equal(fs.readFileSync(file,'utf8'),bytes)
})

test('a crash before the settings mirror is committed does not reactivate memory or reuse a delayed summary',t=>{
  const {add,store,reopen,project}=setup(t)
  const c=add(sign)
  const opts={project,chat:c.id,scope:'chat'}
  const original=store.file
  store.file=path.dirname(store.file) // atomic replacement of a directory by a file must fail
  assert.throws(()=>discardNotes(store,new Map(),{...opts,version:noteSources(store,opts).version,all:true}))
  store.file=original
  assert.equal(noteSources(store,opts).rows.length,0)
  assert(!effectiveNotes(store,c).chatMemory.includes(sign))
  assert(!plain(reopen().get(c.id)).includes(sign))
  store.save(c)
  assert(!plain(reopen().get(c.id)).includes(sign))
})

test('a new model connection cannot silently inherit another endpoint’s automatic project excerpts',t=>{
  const {store,reopen,project}=setup(t)
  const endpoint={kind:'compatible',url:'http://127.0.0.1:17001/api/v1'}
  const other={...endpoint,url:'http://127.0.0.1:17002/api/v1'}
  const entry=(id,options={})=>({provider:id,project,turns:[{...options}]})
  const save=(provider,mark,options={})=>{
    if(provider==='relay')store.change({relay:options.relay})
    store.newInWorkspace(project)
    store.select(provider,provider==='openai'?'gpt-6.2-astra':'demo',options.localService)
    const c=store.begin(mark,[]),turn=c.turns.at(-1)
    finishFixture(turn);turn.end=Date.now();turn.items=[{kind:'text',content:'reply stays local'}]
    updateNotes(c,turn,store.prefs)
    store.save(c)
    return c
  }
  store.change({memories:{[project]:'Project convention'}})
  const alpha=save('local','ALPHA314',{localService:endpoint})
  save('local','BRAVO782',{localService:other})
  // Neither today's default nor a connection in a later turn identifies an
  // older excerpt whose originating endpoint can no longer be verified.
  const legacy=save('local','UNBOUND162',{localService:endpoint})
  delete legacy.turns[0].localService
  store.save(legacy)
  save('relay','GATE277',{relay:'https://gateway.example/first'})
  save('openai','CEDAR225')
  for(const db of [store,reopen()]){
    // Executing conversations, including background jobs, are not the selected tab.
    const see=(expected,c)=>{
      const n=effectiveNotes(db,c)
      assert.deepEqual(n.memory.match(/ALPHA314|BRAVO782|GATE277|CEDAR225/g)||[],expected)
      assert(n.memory.includes('Project convention'))
      assert(!n.memory.includes('UNBOUND162'))
      assert(!n.memory.includes('reply stays local'))
    }
    see(['ALPHA314'],entry('local',{model:'demo-v2',localService:{...endpoint,url:'http://localhost:17001/api/v1/',context:4096}}))
    see(['BRAVO782'],entry('local',{localService:other}))
    see([],entry('local',{localService:{...endpoint,kind:'ollama'}}))
    see([],entry('local',{localService:{...endpoint,url:endpoint.url+'/test'}}))
    see([],entry('local'))
    see([],entry('local',{localService:{...endpoint,url:'!'}}))
    see(['GATE277'],entry('relay',{relay:'https://gateway.example/first'}))
    see([],entry('relay',{relay:'https://gateway.example/second'}))
    see([],entry('relay'))
    see(['CEDAR225'],entry('openai'))
    see([],entry('deepseek'))
    assert(effectiveNotes(db,db.get(alpha.id)).chatMemory.includes('ALPHA314'))
    assert(!JSON.stringify([...db.history.values()]).includes('17001'))
    assert(!JSON.stringify([...db.notes.values()]).includes('17001'))
  }
})
