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
import {startGoal} from '../src/goals.mjs'
import {finishFixture} from './fixture-finished.mjs'
import {runAgent} from '../src/framework.mjs'
import {historyFor} from '../src/context.mjs'
import {indexNotes,effectiveNotes,updateNotes} from '../src/rolling-memory.mjs'
import {transferPlan} from '../src/model-transfer.mjs'
import {handoffTurns,phoneNotes} from '../src/phone-policy.mjs'
import {executionView} from '../src/phone-continuity.mjs'
import {accept,shareRows} from '../src/workflows.mjs'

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

test('a changed goal file fails the task before the terminal event can certify it',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-goal-replay-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true,maxRetries:4}))
  const file=path.join(project,'sample.txt')
  const before='first'
  fs.writeFileSync(file,before)
  const goal=startGoal({text:'Check fixture',limit:1})
  goal.receipts=[{file:'sample.txt',sha256:createHash('sha256').update(before).digest('hex'),bytes:before.length}]
  const turn={id:'goal-turn',goal,at:1,items:[],prompt:'test',status:'queued',mode:'review'}
  createRun(turn)
  const c={...chat(turn),project}
  const s=pool(async()=>{
    fs.writeFileSync(file,'other')
    return {session:'checked'}
  })
  await drain(s,c)
  assert.equal(turn.status,'error')
  assert.equal(goal.state,'paused')
  assert.equal(goal.reason,'changed')
  assert.equal(c.paused,true)
  assert.equal(fs.readFileSync(file,'utf8'),'other')
  assert.equal(runSummary(turn).phase,'failed')
  assert.equal(turn.execution.events.at(-1).kind,'fail')
})

test('desktop and phone continue only checked completions; disputed rewrites retire only the matching path',()=>{
  const goal=startGoal({text:'Check the next item',limit:1})
  goal.state='paused'
  const sample=(id,file,kind='Write')=>{
    const evidence={file,bytes:1,sha256:'a'.repeat(64)}
    const turn={id,at:1,items:[{kind:'tool',id:'call',tool:kind,summary:file,done:true,verifiedSlides:1,office:evidence,video:{...evidence,frames:2}},
      {kind:'text',content:'This text alone is not proof.'}],artifacts:[{callId:'call',verified:true,...evidence}],
      chatOnly:true,companion:'one',phoneRoute:1,sourceProvider:'local',prompt:'test',status:'done',mode:'review',goal}
    createRun(turn)
    for(const [kind,reason] of [['start','request'],['verify','result'],['pass','verified']])
      assert(advanceRun(turn,kind,reason))
    return turn
  }
  for(const kind of ['Write','Edit','CreateOffice','CreateVideo']){
    const last=sample('final','same.txt',kind)
    const c={id:'chat',provider:'local',project:'test-project',phoneHome:true,turns:[last],notes:[{turn:last.id,local:'remember'}]}
    const dest=['local','offline']
    const approved=transferPlan(c,dest)
    assert.equal(approved.card.verified,1)
    assert.equal(approved.card.unknown,false)
    assert.equal(handoffTurns(c).length,1)
    assert.equal(phoneNotes(c,{}),'remember')
    const next={id:'next',phoneAuto:true,phoneRoute:1,companion:'two',carryText:true,sourceProvider:'local'}
    const crossed=()=>executionView({...c,turns:[...c.turns,next]}).turns
    assert.equal(crossed().length,2)
    const resume=()=>startGoal({previous:goal.id,text:'continue',limit:1},c)
    assert.equal(resume().previous,goal.id)
    last.execution.events.at(-1).task='other'
    const before=structuredClone(c)
    const now=transferPlan(c,dest)
    assert.notEqual(now.card.stamp,approved.card.stamp)
    assert.equal(now.card.verified,0)
    assert.equal(now.card.unknown,true)
    assert.equal(now.data.turns[0].status,'error')
    assert.equal(now.data.turns[0].carried.goal,undefined)
    assert.equal(handoffTurns(c).length,0)
    assert.equal(phoneNotes(c,{}),'')
    assert.deepEqual(crossed().map(t=>t.id),['next'])
    assert.throws(resume,/核对/)
    assert.throws(()=>accept(c,last.id),/验收/)
    assert.deepEqual(shareRows(c),[])
    assert.deepEqual(c,before)
    const prior=sample('first','SAME.txt')
    const partial=sample('earlier','other.txt')
    partial.status='error'
    partial.runNeedsReview=true
    partial.execution=undefined
    c.turns.unshift(prior,partial)
    const {data,card}=transferPlan(c,dest)
    assert.equal(card.verified,1)
    assert.equal(card.unknown,true)
    assert.deepEqual(data.turns.at(-1).carried.files.map(r=>r.file),['other.txt'])
    assert.equal(data.turns.at(-1).carried.goal,undefined)
    assert.throws(resume)
  }
})

test('a reopened disputed completion cannot leak through an old summary, project notes, fork or model transfer',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-handoff-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:4}))
  const data=path.join(home,'data'),root=path.join(home,'sample')
  fs.mkdirSync(root)
  const db=new Store(data,root)
  db.select('local','sample')
  const c=db.begin('Synthetic contract check',[])
  const row=c.turns[0]
  const original='Claim-Fir52'
  const file='only-this.txt'
  row.items=[{kind:'tool',tool:'Write',id:'call',summary:file,patch:{},done:true},
    {kind:'text',content:original+' '+'body '.repeat(1000)}]
  row.goal={id:row.id,text:'assigned',state:'done',steps:[{state:'done',evidence:'Evidence-Ash59'}]}
  finishFixture(row)
  row.end=Date.now()
  updateNotes(c,row,db.prefs)
  const compact=(turns,force=false,saved=null)=>historyFor([...turns,null],{size:8192},0,true,force,saved)
  c.compression=compact(c.turns,true).compression
  assert(c.compression?.summary.includes(original))
  assert(c.compression.summary.includes('Evidence-Ash59'))
  assert(c.compression.summary.includes(file))
  db.save(c)
  db.branch(c.id,row.id)
  const branch=db.prefs.chat
  assert.equal(db.get(branch).turns[0].items[0].content,row.items.at(-1).content)
  const disk=path.join(db.dir(c.id),'chat.json')
  const src=JSON.parse(fs.readFileSync(disk,'utf8'))
  const originalBytes=fs.readFileSync(disk)
  src.turns[0].execution.events.at(-1).task='other'
  const bytes=JSON.stringify(src)
  fs.writeFileSync(disk,bytes)
  const reopened=new Store(data,root)
  const check=reopened.get(c.id)
  const state=JSON.stringify(check)
  const mismatch=/Claim-Fir52|only-this\.txt|Evidence-Ash59/
  const rebuilt=compact(check.turns,false,check.compression)
  for(const output of [compact(check.turns),compact(check.turns,true),rebuilt,compact(check.turns,false,rebuilt.compression)]){
    assert.doesNotMatch(JSON.stringify(output),mismatch)
    assert.match(JSON.stringify(output.messages),/待核对/)
  }
  assert.doesNotMatch(JSON.stringify(transferPlan(check,'synthetic').data),mismatch)
  assert.doesNotMatch(JSON.stringify(effectiveNotes(reopened,check)),mismatch)
  assert.equal(reopened.notes.get(c.id)?.length||0,0)
  assert.throws(()=>reopened.branch(c.id,row.id),/已完成/)
  const inherited=reopened.get(branch).turns[0]
  assert(inherited.omitMemory)
  assert.doesNotMatch(JSON.stringify(inherited),mismatch)
  assert.equal(JSON.stringify(check),state)
  assert.equal(fs.readFileSync(disk,'utf8'),bytes)
  assert.equal(check.turns[0].items.at(-1).content,row.items.at(-1).content)
  fs.writeFileSync(disk,originalBytes)
  const fixed=new Store(data,root)
  assert.equal(fixed.get(branch).turns[0].items[0].content,row.items.at(-1).content)
  assert.match(effectiveNotes(fixed,fixed.get(c.id)).personal,mismatch)
})

test('refreshing a disputed pinned item never resurrects omitted or private excerpts',()=>{
  const previous={id:'old',status:'done',prompt:'Omitted987',items:[]}
  const hidden={id:'secret',status:'done',omitMemory:true,prompt:'Private852',items:[]}
  const changed=queued('changed')
  changed.status='done'
  changed.items=[{kind:'tool',tool:'Write',summary:'NoLongerVerified.txt',done:true,patch:{}}]
  const turns=[previous,hidden,changed,null]
  const saved={through:'secret',count:2,omitted:1,summary:'NoLongerVerified.txt',excludesPrivate:true}
  const result=historyFor(turns,{size:8192},0,false,false,saved)
  assert.doesNotMatch(JSON.stringify(result),/Omitted987|Private852|NoLongerVerified/)
  assert.match(JSON.stringify(result.messages),/待核对/)
  assert.equal(result.compression.omitted,1)
  assert.equal(saved.summary,'NoLongerVerified.txt')
})

test('only the final write to a path needs a readback and ambiguous calls cannot certify it',()=>{
  const goal=startGoal({text:'test',limit:1})
  const t={id:'current',at:1,goal,prompt:'two writes',items:[
    {kind:'tool',id:'one',tool:'Write',summary:'same.txt',done:true},
    {kind:'tool',id:'two',tool:'Edit',summary:'same.txt',done:true}
  ],artifacts:[{callId:'two',file:'same.txt',verified:true,bytes:10,sha256:'f'.repeat(64)}]}
  createRun(t)
  finishFixture(t)
  const transfer=row=>transferPlan({id:'chat',turns:[row]},'test').card
  const good=transfer(t)
  assert.equal(good.verified,1)
  assert(!good.unknown)
  for(const change of [
    x=>{x.execution.task='other'},
    x=>x.artifacts.push({...x.artifacts[0],sha256:'a'.repeat(64)}),
    x=>x.items.push({...x.items[1]}),
    x=>Object.assign(x.items[1],{tool:'CreateOffice',office:x.artifacts[0]}),
    x=>Object.assign(x.items[1],{tool:'CreateVideo',video:x.artifacts[0]}),
    x=>{x.items[1].done=false},
    x=>{x.artifacts[0].file='another.txt'}
  ]){
    const row=structuredClone(t)
    change(row)
    const card=transfer(row)
    assert.equal(card.verified,0)
    assert.equal(receiptSummary(presentedTurn(row)).verified,0)
    assert(card.unknown)
  }
  const before=queued('wrong')
  before.execution.task='other'
  assert.equal(startRun(before),undefined)
  assert.equal(before.execution.events.length,1)
  const live={id:'live',goal}
  createRun(live)
  const lease=startRun(live)
  assert(mayCommit(live,lease))
  live.goal={...goal,root:'other'}
  assert(!mayCommit(live,lease))
  assert(!advanceRun(live,'verify','result'))
})

test('the actual model request builder rechecks the old summary on an in-thread model change',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-model-request-'))
  t.after(()=>fs.rmdirSync(project))
  const source={id:'prior',prompt:'A synthetic report',model:'sample',at:1,
    goal:{id:'g',text:'TaskYew61',state:'done',steps:[{state:'done',evidence:'ProofAsh90'}]},
    items:[{kind:'tool',tool:'Write',id:'call',summary:'one-only.txt',patch:{},done:true},
      {kind:'text',content:'ClaimFir33 '+'abc '.repeat(1600)}]}
  createRun(source)
  finishFixture(source)
  const saved=historyFor([source,null],{size:8192},0,true,true).compression
  assert(saved?.summary.includes('ProofAsh90'))
  const prompt='Summarize progress on the example.'
  for(const disputed of [false,true]){
    const row=structuredClone(source)
    if(disputed)row.execution.events.at(-1).task='other'
    const calls=[],events=[]
    await runAgent({provider:'openai',model:'gpt-6.2-sol',mode:'read',effort:'high',project,prompt,
      turns:[row,{prompt,items:[]}],compression:saved,controller:new AbortController(),
      emit:e=>events.push(e.type),key:['sk','offline-test'.repeat(3)].join('-'),request:async(_,o)=>{
        calls.push(o.body)
        const output=[{type:'message',role:'assistant',content:[{type:'output_text',text:'Acknowledged.'}]}]
        return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
      }})
    assert.equal(calls.length,1)
    assert(!events.includes('tool'))
    assert.match(calls[0],/本轮在同一对话内切换了模型/)
    for(const s of ['one-only.txt','ProofAsh90','ClaimFir33','TaskYew61'])assert.equal(calls[0].includes(s),!disputed)
    if(disputed)assert.match(calls[0],/待核对/)
    assert.deepEqual(fs.readdirSync(project),[])
  }
})

test('the active conversation cannot reintroduce a disputed note through its own stale project index',()=>{
  const turn=queued('reference')
  turn.prompt='Project note Lilac458'
  turn.items=[{kind:'text',content:'Ack'}]
  finishFixture(turn)
  const chat={id:'current',provider:'openai',project:'demo',turns:[turn]}
  updateNotes(chat,turn,{})
  const store={history:new Map([[chat.id,chat]]),prefs:{},notes:new Map([[chat.id,indexNotes(chat)]])}
  const view=()=>effectiveNotes(store,chat)
  assert.match(view().shared,/Lilac458/)
  const final=turn.execution.events.pop()
  assert.doesNotMatch(JSON.stringify(view()),/Lilac458/)
  assert.equal(chat.notes.length,1)
  turn.execution.events.push(final)
  assert.match(view().shared,/Lilac458/)
  assert.match(view().personal,/Lilac458/)
})
