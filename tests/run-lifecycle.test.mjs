import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {Store,put} from '../src/store.mjs'
import {Scheduler} from '../src/jobs.mjs'
import {TaskLedger} from '../src/task-ledger.mjs'
import {createRun,advanceRun,projectRun,replayRun,runSummary} from '../src/run-state.mjs'

function sample(t){
  fs.mkdirSync('qa',{recursive:true})
  const base=fs.mkdtempSync(path.resolve('qa/run-'))
  const project=path.join(base,'temporary project'),dir=path.join(base,'test')
  fs.mkdirSync(project)
  const clean=[]
  t.after(()=>{
    for(const close of clean)close()
    fs.rmSync(base,{recursive:true,force:true,maxRetries:4})
  })
  const store=new Store(dir,project)
  store.select('local','sample')
  return {store,project,dir,clean}
}

test('an uncooperative model returning after stop cannot replace the session or suggestion',async t=>{
  const {store}=sample(t)
  const started=Promise.withResolvers(),gate=Promise.withResolvers()
  let emitLate
  const run=new Scheduler(store,()=>{},null,async({emit})=>{
    emitLate=emit
    started.resolve()
    await gate.promise
    emit({type:'text',text:'late body'})
    return {session:'aborted',suggestion:'aborted next'}
  })
  const c=store.begin('local test',[])
  c.session='previous'
  run.enqueue(c,'')
  await started.promise
  const job=run.get(c.id).job
  run.stop(c.id)
  gate.resolve()
  await job.done
  emitLate({type:'session',session:'late'})
  const restored=store.get(c.id)
  const turn=restored.turns.at(-1)
  assert.equal(turn.status,'stopped')
  assert.equal(restored.session,'previous')
  assert.equal(turn.suggestion,undefined)
  assert.ok(!JSON.stringify(turn).includes('late body'))
})

test('interrupted effect is distinguishable from missing, without disclosing an unrelated receipt',t=>{
  const {dir,clean}=sample(t)
  const file=path.join(dir,'receipts.sqlite')
  const id=randomUUID(),req={thread:randomUUID(),project:randomUUID(),text:'private payload'}
  const old=new TaskLedger(file)
  let writes=0
  try{
    assert.throws(()=>old.once('phone1',id,req,()=>{writes++;throw Error('lost callback')}))
  }finally{old.close()}
  const ledger=new TaskLedger(file)
  clean.push(()=>ledger.close())
  assert.deepEqual(ledger.status('phone1',id,req.project,req.thread),{accepted:false,uncertain:true})
  assert.deepEqual(ledger.status('phone2',id,req.project,req.thread),{accepted:false})
  assert.deepEqual(ledger.status('phone1',id,'unrelated',req.thread),{accepted:false})
  assert.throws(()=>ledger.once('phone1',id,req,()=>{writes++}))
  assert.equal(writes,1)
})

test('v1 replay is pure, rejects gaps and late replies, and carries no user content',()=>{
  const turn={id:randomUUID(),at:1,prompt:'do not include this'}
  const tape=createRun(turn)
  advanceRun(turn,'start','request',2)
  advanceRun(turn,'wait','review',3)
  const prior=structuredClone(tape)
  const state=replayRun(tape)
  const late={v:1,task:tape.task,run:tape.run,epoch:1,revision:3,seq:4,at:4,operation:randomUUID(),kind:'resume',reason:'review'}
  assert.equal(projectRun(state,late).phase,'running')
  assert.deepEqual(state,replayRun(prior))
  for(const patch of [{v:0},{kind:'__proto__'},{epoch:2},{run:'other'},{seq:6},{operation:tape.events[0].operation}]){
    assert.equal(projectRun(state,{...late,...patch}),state)
  }
  advanceRun(turn,'stop','cancel',5)
  assert.equal(advanceRun(turn,'resume','review'),false)
  advanceRun(turn,'recover','restart',6)
  const final=replayRun(tape)
  assert.equal(final.phase,'stopped')
  assert.equal(projectRun(final,late),final)
  assert.deepEqual(replayRun(JSON.parse(JSON.stringify(tape))),final)
  assert.ok(!JSON.stringify(tape).includes(turn.prompt))
  tape.events.splice(1,1)
  assert.throws(()=>replayRun(tape))
  assert.equal(runSummary(turn).phase,'unknown')
})

test('crash during an unconfirmed write freezes old operations and preserves queue and draft',t=>{
  const {store,project,dir}=sample(t)
  const c=store.begin('fixture',[])
  const turn=c.turns.at(-1)
  turn.status='running'
  advanceRun(turn,'start','request')
  turn.items.push({kind:'tool',tool:'Write',id:'unsettled',summary:'uncertain.txt'})
  c.followups=[{id:'queue',text:'hold'}]
  c.draft='not sent'
  store.save(c)
  const first=new Store(dir,project).get(c.id)
  assert.equal(runSummary(first.turns.at(-1)).phase,'unknown')
  assert.equal(first.turns.at(-1).status,'stopped')
  assert.equal(first.draft,c.draft)
  assert.equal(first.paused,true)
  assert.deepEqual(first.followups,c.followups)
  assert.deepEqual(new Store(dir,project).get(c.id),first)
  assert.equal(fs.existsSync(path.join(project,'uncertain.txt')),false)
})

test('100 re-deliveries make a single change and a reused id cannot replace its contents',t=>{
  const {dir,clean}=sample(t)
  const ledger=new TaskLedger(path.join(dir,'commands.sqlite'))
  clean.push(()=>ledger.close())
  const id=randomUUID(),a={thread:randomUUID(),project:'scope',op:'turn.start'}
  let count=0
  for(let i=0;i<100;i++){
    const r=ledger.once('phone',id,a,()=>{count++;return {thread:a.thread}})
    assert.equal(r.accepted,true)
    assert.equal(!!r.duplicate,i>0)
    assert.equal(r.thread,a.thread)
  }
  assert.throws(()=>ledger.once('phone',id,{...a,op:'turn.interrupt'},()=>count++))
  assert.equal(count,1)
})
test('a damaged or misfiled thread does not block a restart, replace another thread or start a task',t=>{
  const {store,dir,project}=sample(t)
  const a=store.begin('intact',[])
  a.turns[0].status='done';a.draft='pending';store.save(a)
  const before=fs.readFileSync(path.join(store.dir(a.id),'chat.json'))
  const make=raw=>{
    const id=randomUUID()
    fs.mkdirSync(store.dir(id))
    fs.writeFileSync(path.join(store.dir(id),'chat.json'),raw)
    return id
  }
  const damaged=make('{"partial":'),wrong=make(JSON.stringify({...a,turns:[{status:'running',items:[]}]}))
  store.change({chat:damaged})
  const next=new Store(dir,project)
  assert.equal(next.prefs.chat,null)
  assert.equal(next.history.size,1)
  assert.deepEqual([...next.unavailable].sort(),[damaged,wrong].sort())
  assert.equal(next.get(a.id).draft,'pending')
  assert.deepEqual(fs.readFileSync(path.join(store.dir(a.id),'chat.json')),before)
  for(const id of [damaged,wrong])assert.throws(()=>next.get(id))
  assert.equal(fs.readFileSync(path.join(store.dir(damaged),'chat.json'),'utf8'),'{"partial":')
})
test('failure writing a new transcript never replaces the last durable version or leaves a partial temp',t=>{
  const {dir}=sample(t)
  const file=path.join(dir,'record.json')
  put(file,{v:1})
  const before=fs.readdirSync(dir)
  const original=fs.writeFileSync
  try{
    fs.writeFileSync=(f,...args)=>{
      original(f,'{',args[1])
      throw Object.assign(Error('full'),{code:'ENOSPC'})
    }
    assert.throws(()=>put(file,{v:2}),/full/)
  }finally{fs.writeFileSync=original}
  assert.deepEqual(fs.readdirSync(dir),before)
  assert.equal(fs.readFileSync(file,'utf8'),'{"v":1}')
})
