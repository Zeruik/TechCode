import test from 'node:test'
import assert from 'node:assert/strict'
import {createRun,startRun,advanceRun,mayCommit,recoverRun,replayRun,runSummary} from '../src/run-state.mjs'
import {presentedTurn,reviewMessage} from '../src/run-projection.mjs'
import {receiptSummary,verifiedFileCount} from '../src/receipt-presentation.mjs'
import {workMap} from '../src/work-map.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {TaskLedger,digest} from '../src/task-ledger.mjs'
import {TaskPort} from '../src/task-port.mjs'
import {Store} from '../src/store.mjs'
import {openHistory} from '../src/history-reader.mjs'
import {Scheduler} from '../src/jobs.mjs'

function queued(id='turn'){
  const turn={id,at:1,items:[],prompt:'synthetic',status:'queued',mode:'review'}
  createRun(turn)
  return turn
}

test('only the local writer survives a real approval transition, never a restored snapshot',()=>{
  const turn=queued()
  const lease=startRun(turn)
  assert(mayCommit(turn,lease))
  assert(!mayCommit(turn,{...lease}))
  assert(!mayCommit({...turn},lease))
  assert(!mayCommit({...turn,id:'foreign'},lease))
  assert(!mayCommit(structuredClone(turn),lease))
  assert(advanceRun(turn,'wait','review'))
  assert(mayCommit(turn,lease))
  assert(advanceRun(turn,'resume','review'))
  assert(mayCommit(turn,lease))
  const before=structuredClone(turn)
  assert(advanceRun(turn,'stop','cancel'))
  assert(!mayCommit(turn,lease))
  assert(advanceRun(turn,'cancelled','pending-effect'))
  assert.equal(runSummary(turn).phase,'unknown')
  Object.assign(turn.execution,{phase:'running',epoch:1})
  assert(!mayCommit(turn,lease))
  turn.execution=before.execution
  assert(!mayCommit(turn,lease))
  recoverRun(turn)
  assert.equal(runSummary(turn).phase,'stopped')
  assert(!mayCommit(turn,lease))
  const another=queued()
  const next=startRun(another)
  assert(!mayCommit(another,lease))
  assert(mayCommit(another,next))
  assert(advanceRun(another,'verify','result'))
  assert(!mayCommit(another,next))
})

test('an unrelated receipt, conflicting envelope or invalid outcome never certifies a copy',()=>{
  const t=queued()
  const lease=startRun(t)
  assert(advanceRun(t,'verify','result'))
  assert(!mayCommit(t,lease))
  const before=structuredClone(t.execution)
  assert.equal(advanceRun(t,'pass','pending-effect'),false)
  assert.equal(advanceRun(t,'pass','cancel'),false)
  assert.deepEqual(t.execution,before)
  assert(advanceRun(t,'pass','verified'))
  t.status='done'
  t.items=[{kind:'tool',tool:'Write',id:'one',done:true,summary:'sample.txt'}]
  t.artifacts=[{callId:'one',file:'sample.txt',sha256:'d'.repeat(64),verified:true}]
  assert.equal(receiptSummary(t).verified,1)
  assert.equal(presentedTurn(t),t)
  const explicit=structuredClone(t.execution)
  Object.assign(explicit.events.at(-1),{v:1,run:t.id,task:t.id})
  assert.deepEqual(replayRun(explicit),replayRun(t.execution))
  for(const key of ['phase','epoch','revision'])delete explicit[key]
  assert.deepEqual(replayRun(explicit),replayRun(t.execution))
  for(const patch of [{v:2},{task:'other'},{run:'other'},{reason:'pending-effect'},{reason:'cancel'},{epoch:3}]){
    const stored=structuredClone(t)
    Object.assign(stored.execution.events.at(-1),patch)
    const original=structuredClone(stored)
    const view=presentedTurn(stored)
    assert.equal(view.error,reviewMessage)
    assert.equal(view.runNeedsReview,true)
    assert.equal(view.artifacts,undefined)
    assert.equal(workMap(view,{manual:true}).phase,'unknown')
    assert.equal(receiptSummary(view).valid,false)
    assert.equal(receiptSummary(view).verified,0)
    assert.deepEqual(stored,original)
  }
  for(const patch of [{phase:'running'},{epoch:3},{revision:9}]){
    const stored=structuredClone(t)
    Object.assign(stored.execution,patch)
    assert.throws(()=>replayRun(stored.execution))
    assert.equal(presentedTurn(stored).status,'error')
  }
  const old={id:'old',status:'done',items:[]}
  assert.equal(presentedTurn(old),old)
})

const chat=t=>({id:t.id,project:process.cwd(),turns:[t],options:{mode:'review'},
  followups:[{id:'later',text:'keep'}],draft:'hold',session:'original'})
function pool(agent){
  return new Scheduler({prefs:{chat:'turn',folders:{},parallel:1},save(){}},()=>{},null,agent)
}
async function drain(s,c){
  s.enqueue(c,'')
  await s.get(c.id).job.done
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(s.running,false)
}

test('a broken queue head returns its slot, holds followups and never invokes the model',async()=>{
  let calls=0
  const s=pool(async()=>{calls++;return {session:'valid'}})
  for(const change of [t=>t.execution.run='other',t=>t.execution.events[0].seq++,t=>t.runNeedsReview=true]){
    const t=queued()
    change(t)
    const tape=structuredClone(t.execution),c=chat(t)
    await drain(s,c)
    assert.equal(t.status,'error')
    assert.equal(t.error,reviewMessage)
    assert.equal(c.paused,true)
    assert.equal(c.session,'original')
    assert.equal(c.draft,'hold')
    assert.deepEqual(c.followups,[{id:'later',text:'keep'}])
    assert.deepEqual(t.execution,tape)
    assert.equal(calls,0)
  }
  const next=chat(queued('clean'))
  next.followups=[]
  await drain(s,next)
  assert.equal(calls,1)
  assert.equal(next.session,'valid')
  assert.equal(runSummary(next.turns[0]).phase,'done')
  assert.throws(()=>s.enqueue(next,''))
  assert.equal(s.running,false)
})

test('an identical replacement during a stream accepts no late text, session or permission',async()=>{
  const t=queued(),c=chat(t)
  let accepted
  const s=pool(async({ask,emit,controller})=>{
    t.execution=structuredClone(t.execution)
    emit({type:'text',part:'extra',delta:'late'})
    accepted=await ask({callId:'after',tool:'Write'},controller.signal)
    return {session:'replacement'}
  })
  await drain(s,c)
  assert.equal(accepted,false)
  assert.deepEqual(t.items,[])
  assert.equal(c.session,'original')
  assert.equal(t.status,'error')
  assert.equal(c.paused,true)
  assert.equal(runSummary(t).phase,'unknown')
  assert.equal(t.execution.events.length,2)
})

test('reopen and delayed phone preview respect the record without changing a single source byte',t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-run-view-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true,maxRetries:4}))
  const root=path.join(base,'sample'),data=path.join(base,'data')
  fs.mkdirSync(root)
  const content='synthetic-only'
  fs.writeFileSync(path.join(root,'sample.txt'),content)
  const store=new Store(data,root)
  fs.writeFileSync(path.join(data,'.techcode-data'),'TechCode\n')
  store.select('local','sample')
  const c=store.begin('Compare two sources and produce a report',[])
  const tr=c.turns[0]
  for(const [kind,reason] of [['start','request'],['verify','result'],['pass','verified']])
    assert(advanceRun(tr,kind,reason))
  tr.items=[{kind:'tool',tool:'Write',id:'one',done:true,summary:'sample.txt'}]
  tr.artifacts=[{callId:'one',file:'sample.txt',hash:digest(content),sha256:createHash('sha256').update(content).digest('hex'),verified:true}]
  tr.status='done'
  tr.companion='paired'
  tr.end=Date.now()
  store.save(c)
  const file=path.join(store.dir(c.id),'chat.json')
  const original=fs.readFileSync(file,'utf8')
  const ledger=new TaskLedger(path.join(base,'events.sqlite'))
  try{
    for(const sample of ['valid','foreign','unconfirmed','truncated','missing-final','legacy']){
      const stored=JSON.parse(original)
      const turn=stored.turns[0],tape=turn.execution
      if(sample==='foreign')tape.events.at(-1).run='other'
      if(sample==='unconfirmed')tape.events.at(-1).reason='pending-effect'
      if(sample==='truncated')tape.events.pop()
      if(sample==='missing-final'){
        tape.events.pop()
        tape.phase='checking'
        tape.revision--
      }
      if(sample==='legacy')delete turn.execution
      const bytes=JSON.stringify(stored)
      fs.writeFileSync(file,bytes)
      const next=new Store(data,root)
      const originalTurn=next.get(c.id).turns[0]
      const desk=presentedTurn(originalTurn)
      const port=new TaskPort({store:next,ledger,jobs:{get:()=>null},root,device:'paired',control:true,valid:()=>true})
      const read=(op,extras={})=>port.handle({device:'paired',v:1,project:port.project,thread:c.id,op,...extras})
      const mobile=read('thread.history').items[0]
      const offline=openHistory(data)('historyRead',{id:c.id})[0]
      const good=sample==='valid'||sample==='legacy'
      const expected=good?'done':'error'
      for(const state of [desk.status,next.history.get(c.id).lastState,mobile.state,mobile.outcome,offline.status])
        assert.equal(state,expected,sample)
      const preview=()=>read('artifact.preview',{turn:tr.id,index:0})
      if(good)assert.equal(preview().text,content)
      else{
        assert.equal(offline.runNeedsReview,true)
        assert.equal(mobile.execution.phase,'unknown')
        assert.deepEqual(mobile.files,[])
        assert.throws(preview,/Stale or unavailable operation/)
        assert.throws(()=>next.begin('继续',[]),/核对/)
      }
      assert.equal(originalTurn.status,'done')
      assert.equal(fs.readFileSync(file,'utf8'),bytes)
      assert.equal(fs.readFileSync(path.join(root,'sample.txt'),'utf8'),content)
    }
  }finally{ledger.close()}
})

test('a proposed edit never counts as a verified write by itself',()=>{
  const turn=queued()
  assert(startRun(turn))
  const tool={kind:'tool',tool:'Edit',id:'save',summary:'notes.txt',patch:{after:'test'},done:true}
  turn.items=[tool]
  assert.equal(verifiedFileCount(turn),0)
  const proof={file:'notes.txt',callId:'save',verified:true,sha256:'a'.repeat(64)}
  turn.artifacts=[proof]
  assert(advanceRun(turn,'fail','error'))
  turn.status='error'
  assert.equal(verifiedFileCount(turn),1)
  for(const patch of [{file:'different.txt'},{callId:'other'},{verified:false},{sha256:''}]){
    turn.artifacts=[{...proof,...patch}]
    assert.equal(verifiedFileCount(turn),0)
  }
  turn.artifacts=[proof,proof]
  assert.equal(verifiedFileCount(turn),0)
  turn.artifacts=[proof]
  tool.denied=true
  assert.equal(verifiedFileCount(turn),0)
})

test('remember runs after validating the live waiting turn and its journal',async()=>{
  for(const change of ['none','reloaded','inconsistent']){
    const t=queued()
    t.model='fixture'
    const c=chat(t)
    c.followups=[]
    c.provider='local'
    c.options.model=t.model
    const ready=Promise.withResolvers()
    let accepted
    const scheduler=pool(async({ask,controller})=>{
      const decision=ask({tool:'Write',callId:'save',summary:'sample.txt',patch:{before:'',after:'ok'}},controller.signal)
      ready.resolve()
      accepted=await decision
      return {session:'completed'}
    })
    Object.assign(scheduler.store.prefs,{mode:'review',project:c.project,provider:c.provider,models:{local:t.model}})
    scheduler.enqueue(c,'')
    const job=scheduler.get(c.id).job
    await ready.promise
    assert(job.requests[0].rememberable)
    if(change==='reloaded')t.execution=structuredClone(t.execution)
    if(change==='inconsistent')t.execution.events[0].reason='result'
    const remember=()=>scheduler.permission(c.id,t.id,'save',true,undefined,'exact')
    let error
    try{remember()}catch(e){error=e}
    await job.done
    assert.equal(c.grants?.length??0,change==='none'?1:0,change)
    if(change==='none')assert.equal(error,undefined)
    else assert.match(error?.message??'',/审批请求已失效/)
    assert.equal(accepted,change==='none')
    assert.equal(c.session,change==='none'?'completed':'original')
    assert.throws(remember,/审批请求已失效/)
  }
})
