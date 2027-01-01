import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {endpoint,random} from '../companion/channel.mjs'
import {digest,TaskLedger} from '../src/task-ledger.mjs'
import {WorkLease} from '../src/work-lease.mjs'
import {TaskPort} from '../src/task-port.mjs'
import {relayOrigin} from '../src/companion-host.mjs'
import {execute} from '../src/actions.mjs'
import {createRun,advanceRun} from '../src/run-state.mjs'
import {indexWork,workMap} from '../src/work-map.mjs'

test('Companion binds packets to both keys, channel, direction and increasing counter',()=>{
  const a=endpoint(),b=endpoint(),room=random()
  const host=a.connect(b.pub,room,'host'),mobile=b.connect(a.pub,room,'phone')
  assert.equal(host.code,mobile.code)
  const msg={text:'local-only-data'}
  const packet=mobile.seal(msg),modified=packet.slice()
  modified[60]^=1
  assert(!Buffer.from(packet).includes(msg.text))
  assert.throws(()=>host.open(modified))
  assert.throws(()=>a.connect(b.pub,random(),'host').open(packet))
  assert.throws(()=>a.connect(b.pub,room,'phone').open(packet))
  assert.throws(()=>a.connect('0'.repeat(64),room,'host'))
  assert.deepEqual(host.open(packet),msg)
  assert.throws(()=>host.open(packet))
  assert.deepEqual(mobile.open(host.seal(msg)),msg)
  const trusted='https://techcode-link.demo.workers.dev'
  assert.equal(relayOrigin(trusted),trusted)
  for(const value of ['http://127.0.0.1:5000',trusted+'.other',trusted+'/x',trusted+'#x','https://a@'+trusted.slice(8)])
    assert.throws(()=>relayOrigin(value))
})

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'companion-'))
  const file=path.join(root,'db.sqlite'),ledger=new TaskLedger(file)
  const turn={id:'t1',status:'done',items:[],companion:'paired',prompt:'message-one'}
  const c={id:'a',project:root,turns:[turn],provider:'local'}
  const store={prefs:{projects:[root],chat:'b'},history:new Map([['a',c],['b',{id:'b',project:root+'/else'}]]),get:()=>c}
  const jobs={get:()=>null}
  const port=new TaskPort({store,jobs,ledger,root,device:'paired',control:true,valid:()=>true})
  t.after(()=>{port.ledger.close();fs.rmSync(root,{recursive:true,force:true})})
  const base={device:'paired',v:1,project:port.project,thread:'a'}
  const call=(op,extra={})=>port.handle({...base,op,...extra})
  const req=()=>({turn:turn.id,revision:call('thread.history').revision,id:randomUUID()})
  return {port,c,turn,file,store,call,req,jobs,root}
}

test('wide navigation returns up to eight same-project titles only on request and never changes the active turn',t=>{
  const {call,store,root,port}=fixture(t)
  const original=call('thread.history')
  const add=(id,fields={})=>store.history.set(id,{id,title:id,project:root,lastPrompt:'private',updated:1000,...fields})
  add('hidden',{archived:true})
  add('other',{project:root+'/other'})
  add('alone',{standalone:true})
  for(let i=1;i<=12;i++)add('s'+i,{updated:i})
  assert.deepEqual(call('thread.history',{nearby:'yes'}),original)
  const {nearby,...rest}=call('thread.history',{nearby:true})
  assert.equal(nearby.project,port.project)
  assert.deepEqual(nearby.rows,Array.from({length:8},(_,i)=>({id:'s'+(12-i),title:'s'+(12-i)})))
  assert.deepEqual(rest,original)
  store.history.delete('s11')
  assert.equal(call('thread.history',{nearby:true}).nearby.rows[1].id,'s10')
  assert.throws(()=>call('thread.history',{project:'other',nearby:true}))
  port.valid=()=>false
  assert.throws(()=>call('thread.history',{nearby:true}))
})

test('phone and desktop see the same verified action IDs without tool arguments',t=>{
  const {call,turn}=fixture(t)
  createRun(turn)
  advanceRun(turn,'start','request')
  turn.items=[
    {id:'internalRead',kind:'tool',tool:'Read',summary:'internal-file',text:'internal-result',done:true},
    {id:'internalEdit',kind:'tool',tool:'Edit',summary:'internal-file',patch:{after:'internal-body'},done:true}]
  advanceRun(turn,'verify','result')
  advanceRun(turn,'pass','verified')
  const first=call('thread.history').items.at(-1)
  assert.deepEqual(first.workMap,workMap(turn))
  assert.equal(first.workMap.nodes.at(-1).state,'received')
  assert.doesNotMatch(JSON.stringify(first.workMap),/internal/)
  assert.equal(first.execution.run,turn.id)
  assert.throws(()=>call('thread.history',{thread:'b'}))
})
test('a phone cannot grant its own task access or reuse a consent after content, model or thread changes',t=>{
  const {port,c,turn,call,req}=fixture(t)
  const selection={provider:'local',model:'mock',effort:'none'}
  port.menu=()=>({selection,providers:[{id:'local',models:['mock','other'].map(id=>({id,levels:['none']}))}]})
  port.trustedPhone=true
  let now=5000,runs=0,permit
  const stopped=[]
  port.lease=new WorkLease({now:()=>now,stop:(thread,id)=>stopped.push([thread,id])})
  t.after(()=>port.lease.end())
  c.options={mode:'review'}
  const make=()=>({...req(),text:'Edit this ordinary note',selection,kind:'work',permission:'ask'})
  assert.throws(()=>call('turn.start',{...make(),permit:randomUUID()}))
  assert.equal(call('work.request',make()).accepted,true)
  const card=port.lease.panel()
  assert.equal(card.state,'requested')
  const phone=call('thread.history').phone
  assert.equal(phone.work.id,card.id)
  assert.match(phone.scope.host,/^[0-9a-f]{8}$/)
  assert.equal(phone.scope.host,card.host)
  assert.equal(phone.scope.device,card.device)
  assert.equal(phone.scope.project,card.project)
  assert.equal(phone.scope.until,null)
  assert.ok(!JSON.stringify(phone.scope).includes(port.root))
  assert.equal(card.omitMemory,false)
  assert.ok(!JSON.stringify(call('thread.history').phone.work).includes('ordinary note'))
  assert.throws(()=>call('work.approve',{...req(),permit:card.id}))
  assert.throws(()=>call('turn.start',{...make(),permit:card.id}))
  port.lease.decide(card.id,true)
  assert.throws(()=>port.lease.decide(card.id,true))
  port.start=(_c,_text,_device,_prior,_choice,_key,opts)=>{runs++;permit=opts.workPermit}
  const submit=overrides=>call('turn.start',{...make(),permit:card.id,...overrides})
  for(const bad of [{text:'A different task'},{kind:'chat'},{selection:{...selection,model:'other'}},
    {omitMemory:true},{permission:'read'},{thread:'b'},{device:'other'},{revision:'stale'}])assert.throws(()=>submit(bad))
  assert.equal(runs,0)
  const id=randomUUID()
  assert.ok(submit({id}).accepted)
  assert.ok(submit({id}).duplicate)
  assert.throws(()=>submit({}))
  assert.equal(runs,1)
  assert.equal(permit.id,card.id)
  c.turns.push({...turn,workPermit:permit,model:'mock',mode:'review',phoneTrusted:true})
  assert.equal(port.lease.permits(port,c),true)
  c.options.mode='read'
  assert.equal(port.lease.permits(port,c),false)
  c.options.mode='review'
  assert.equal(port.lease.permits(port,c),false,'restoring review must not revive a revoked permit')
  now=permit.expires
  assert.equal(port.lease.permits(port,c),false)
  assert.equal(port.lease.panel(),null)
  assert.deepEqual(stopped,[['a',card.id]])
})
test('read-only pairing, early revocation and denial prevent later work approval',t=>{
  const {port,c,call,req}=fixture(t)
  let now=100
  const lease=port.lease=new WorkLease({now:()=>now,until:50000})
  t.after(()=>lease.end())
  const selection={provider:'local',model:'mock',effort:'none'}
  port.menu=()=>({selection,providers:[{id:'local',models:[{id:'mock',levels:['none']}]}]})
  const request=()=>call('work.request',{...req(),kind:'work',selection,text:'local'})
  c.options={mode:'review'}
  assert.throws(request)
  port.trustedPhone=true;c.options.mode='read'
  assert.throws(request)
  c.options.mode='review'
  request()
  const id=lease.panel().id
  call('work.revoke',{...req(),permit:id})
  assert.throws(()=>lease.decide(id,true))
  request()
  const denied=lease.panel().id
  lease.decide(denied,false)
  assert.equal(call('thread.history').phone.work.state,'denied')
  assert.throws(()=>lease.decide(denied,true))
  request()
  const row=lease.panel()
  assert.equal(row.expires,50000)
  now=50000
  assert.throws(()=>lease.decide(row.id,true))
})
test('Task port limits project, turn, protocol, device, access and event replay',t=>{
  const {port,c,turn,store,call,req}=fixture(t)
  const l=port.ledger
  l.record(c);l.record({id:'b',turns:[turn]})
  assert.deepEqual(call('events.subscribe',{cursor:0}).events.map(e=>e.thread),['a'])
  assert.deepEqual(call('events.subscribe',{cursor:2}).events,[])
  assert.deepEqual(call('thread.list').rows.map(row=>row.id),['a'])
  for(const a of [{v:2},{project:'else'},{thread:'b'},{device:'other'}])
    assert.throws(()=>call('thread.history',a))
  port.control=false
  assert.throws(()=>call('turn.start',{...req(),text:'hello'}))
  port.control=true
  const a={...req(),text:'hello'}
  turn.status='changed'
  assert.throws(()=>call('turn.start',a))
  assert.equal(store.prefs.chat,'b')
  port.valid=()=>false
  assert.throws(()=>call('thread.list'))
})
test('Task receipt survives restart and never replays uncertain side effects',t=>{
  const {port,c,call,req,file}=fixture(t)
  const a={...req(),text:'private request'}
  let n=0
  port.start=()=>{n++;c.turns.push({id:'t2',items:[],status:'done'})}
  assert(call('turn.start',a).accepted)
  const id=port.ledger.id
  port.ledger.close()
  port.ledger=new TaskLedger(file)
  assert.equal(port.ledger.id,id)
  assert(call('turn.start',a).duplicate)
  assert.throws(()=>call('turn.start',{...a,text:'other'}))
  const key=randomUUID()
  assert.throws(()=>port.ledger.once('d',key,a,()=>{n++;throw Error('connection lost')}))
  port.ledger.close()
  assert(!fs.readFileSync(file).includes(a.text))
  port.ledger=new TaskLedger(file)
  assert.throws(()=>port.ledger.once('d',key,a,()=>n++))
  assert.equal(n,2)
})
test('A patch needs fresh approval, belongs to the phone and can only be approved once',t=>{
  const {call,req,jobs,c,turn,port}=fixture(t)
  const q={callId:'op',tool:'Write',summary:'result.txt',patch:{before:null,after:'sample'}}
  const pending=[q],entry={chat:c,job:{requests:pending}}
  let calls=0
  jobs.get=()=>entry
  jobs.activeRequest=()=>({question:pending[0]})
  jobs.permission=()=>{pending.pop();calls++}
  const ticket=()=>({...req(),call:'op',yes:true,token:call('thread.history').approval.token})
  // A stale prompt from a completed turn must not be presented or answered.
  assert.equal(call('thread.history').approval,null)
  turn.status='running'
  const first=ticket()
  for(const status of ['done','stopped','error']){
    turn.status=status
    assert.equal(call('thread.history').approval,null)
    assert.throws(()=>call('approval.respond',{...first,...req()}))
  }
  assert.equal(calls,0)
  turn.status='running'
  q.patch.after='changed'
  assert.throws(()=>call('approval.respond',first))
  for(const name of ['.git/file.txt','AGENTS.md','cmd.ps1','../test.md']){
    q.summary=name
    assert.equal(call('thread.history').approval,null)
  }
  q.summary='result.txt'
  turn.companion='other'
  assert.equal(call('thread.history').approval,null)
  turn.companion=port.device
  c.options={mode:'read'}
  assert.equal(call('thread.history').approval,null)
  c.options={mode:'review'}
  const next=ticket()
  assert(call('approval.respond',next).accepted)
  assert(call('approval.respond',next).duplicate)
  assert.throws(()=>call('approval.respond',{...next,id:randomUUID()}))
  assert.equal(calls,1)
})
test('Only verified in-project text artifacts can be previewed and companion tools cannot escape',async t=>{
  const {turn,call,root}=fixture(t)
  const file='result.txt',full=path.join(root,file)
  turn.artifacts=[{verified:true,file,hash:digest('sample')}]
  const preview=()=>call('artifact.preview',{turn:turn.id,index:0})
  fs.writeFileSync(full,'sample')
  assert.equal(preview().text,'sample')
  fs.writeFileSync(full,'changed')
  assert.throws(preview)
  fs.unlinkSync(full)
  assert.throws(preview)
  const c={project:root,companion:'test',mode:'review'}
  for(const name of ['Bash','Browser','Computer','CreateOffice','Schedule','Delegate'])
    await assert.rejects(execute(c,{name,input:{}}),/手机任务/)
  await assert.rejects(execute(c,{name:'Write',input:{file_path:'../external.txt',content:'no'}}),/项目外/)
})

test('Only a clean paused goal is eligible for a read-only check',t=>{
  const {port,call,req,turn}=fixture(t)
  turn.goal={text:'check draft',id:'g',state:'paused',used:1,limit:3,steps:[{evidence:'Read once'}]}
  turn.items=[{kind:'tool',tool:'Write',done:false}]
  assert.equal(call('thread.history').resume,null)
  assert.throws(()=>call('goal.resume',{...req(),goal:'g'}))
  turn.items=[{kind:'tool',tool:'Read',done:true}]
  const req1={...req(),goal:'g'}
  turn.goal.steps.push({evidence:'changed'})
  assert.throws(()=>call('goal.resume',req1))
  let resumed
  port.start=(c,prompt,device,goal)=>{resumed=goal.id}
  call('goal.resume',{...req(),goal:'g'})
  assert.equal(resumed,'g')
})

test('Lost receipts can be read after rejoining without resubmitting the operation or exposing a different project',t=>{
  const {call,port,req,c,store}=fixture(t)
  let n=0
  port.start=()=>{n++;c.turns.push({id:'t2',items:[],status:'done'});return {thread:c.id}}
  const a={...req(),text:'write once'}
  assert(call('turn.start',a).accepted)
  assert.deepEqual(call('operation.status',{id:a.id}),{accepted:true,thread:c.id})
  assert.deepEqual(call('operation.status',{id:randomUUID()}),{accepted:false})
  assert.deepEqual(call('operation.status',{id:a.id,thread:null}),{accepted:false})
  assert.throws(()=>call('operation.status',{id:a.id,device:'unknown'}))
  assert.throws(()=>call('operation.status',{id:a.id,project:'other'}))
  assert.throws(()=>call('operation.status',{id:a.id,thread:'b'}))
  assert.throws(()=>call('operation.status',{id:2}))
  assert.equal(n,1)
  store.history.delete(c.id)
  assert.throws(()=>call('operation.status',{id:a.id}))
})

test('Phone list filters only approved, redacted titles before pagination and distinguishes review from acceptance',t=>{
  const {turn,store,call,c,root}=fixture(t)
  Object.assign(c,{title:'课题 A',lastState:'done',goalState:'review',updated:44})
  turn.goal={state:'review',text:'生成项目报告',mode:'persistent',used:4,steps:[{evidence:'已写。password=do-not-share'}]}
  store.history.get('b').title='课题 A'
  for(let i=0;i<32;i++)store.history.set('old'+i,{id:'old'+i,title:'历史 '+i,project:root,archived:true,updated:i+1})
  assert.equal(call('thread.list').total,33)
  assert.equal(call('thread.list',{query:'课题 ａ'}).total,1)
  assert.equal(call('thread.list',{filter:'archive',page:1}).rows.length,2)
  assert.equal(call('thread.list',{filter:'waiting'}).rows[0].outcome,'review')
  assert.throws(()=>call('thread.list',{filter:'devices'}))
  assert.throws(()=>call('thread.list',{query:'x'.repeat(81)}))
  const item=call('thread.history').items[0]
  assert.equal(item.outcome,'review')
  assert(!JSON.stringify(item).includes('do-not-share'))
  assert.equal(item.goal.persistent,true)
  assert.equal(item.goal.count,4)
  turn.goal.state='done'
  assert.equal(call('thread.history').items[0].outcome,'accepted')
  turn.goal.state='paused';turn.goal.reason='uncertain'
  assert.equal(call('thread.history').items[0].goal.reason,'uncertain')
  for(const reason of ['duplicate','checked','private-detail']){
    turn.goal.reason=reason
    assert.equal(call('thread.history').items[0].goal.reason,reason==='private-detail'?undefined:reason)
  }
})
test('Long replies paginate native text only, with redaction before slicing, no surrogate loss and no stale mix',t=>{
  const {turn,call}=fixture(t)
  const source='甲'.repeat(4199)+'🎈'+'乙'.repeat(4600)
  turn.items=[{kind:'text',content:source+'password=hidden-value'},{kind:'tool',content:'not part of reply'}]
  const first=call('thread.history').items[0]
  const read=(page,extra)=>call('turn.answer',{page,turn:turn.id,marker:first.moreText.marker,...extra})
  assert.equal(first.moreText.pages,3)
  assert.equal(first.answer.length,4199)
  assert.equal(first.answer+read(1).answer+read(2).answer,source+'[隐藏]')
  for(const page of [-1,'1',3,NaN])assert.throws(()=>read(page))
  assert.throws(()=>read(1,{thread:'b'}))
  turn.items[0].content='丙'+source
  assert.throws(()=>read(1))
})

test('mobile receipts distinguish a direct public lookup from a model merely naming the source',t=>{
  const {call,turn}=fixture(t)
  const read=()=>call('thread.history').items[0].receipt.directLookup
  const tool={kind:'tool',tool:'Search',done:true,failed:false}
  Object.assign(turn,{chatSearch:true,chatOnly:true,items:[tool,{kind:'text',content:'Open-Meteo'}]})
  assert.equal(read(),undefined)
  tool.directSource='Open-Meteo'
  assert.equal(read(),'Open-Meteo')
  for(const change of [{requests:1},{companion:null},{status:'running'},{chatOnly:false},{error:'cancelled'}]){
    const original={...turn}
    Object.assign(turn,change)
    assert.equal(read(),undefined)
    Object.assign(turn,original)
  }
  tool.directSource='user strings are not sources'
  assert.equal(read(),undefined)
})

test('the phone stops showing automatic write permission when the desktop withdraws trust',t=>{
  const {port,c,turn,call,jobs}=fixture(t)
  port.trustedPhone=true
  c.options={mode:'review'}
  Object.assign(turn,{mode:'review',status:'running',phoneTrusted:true,phoneAccess:'auto'})
  jobs.get=()=>({chat:c})
  const policy=()=>call('thread.history').phone.policy
  assert.equal(policy().running,'auto')
  turn.phoneTrusted=false
  assert.equal(policy().running,'ask')
  c.options.mode='read'
  assert.equal(policy().running,'read')
})
test('changing project task, model, queue or session invalidates pending and approved permits',t=>{
  const {port,c,call,req}=fixture(t)
  const selection={provider:'local',model:'mock',effort:'none'}
  port.menu=()=>({selection,providers:[{id:'local',models:[{id:'mock',levels:['none']}]}]})
  port.trustedPhone=true
  c.options={mode:'review',model:'mock'}
  const lease=port.lease=new WorkLease()
  t.after(()=>lease.end())
  const request=()=>{
    call('work.request',{...req(),kind:'work',selection,text:'A single task'})
    return lease.panel().id
  }
  const first=request()
  c.options.model='other'
  assert.throws(()=>lease.decide(first,true))
  assert.equal(lease.panel(),null)
  c.options.model='mock'
  const second=request()
  lease.decide(second,true)
  c.followups=[{text:'queued',device:port.device,id:randomUUID()}]
  assert.equal(call('thread.history').phone.work.state,'revoked')
  delete c.followups
  assert.throws(()=>call('turn.start',{...req(),selection,text:'A single task',kind:'work',permission:'ask',permit:second}))
  const third=request()
  port.retire(c.id,c)
  assert.throws(()=>lease.decide(third,true))
  const fourth=request()
  port.suspend()
  assert.throws(()=>lease.decide(fourth,true))
})

test('work list discloses bounded progress only on request, stops are bound to the original device and turn',t=>{
  const {c,call,turn,port,jobs}=fixture(t)
  createRun(turn)
  advanceRun(turn,'start','request')
  turn.items=Array.from({length:8},(_,n)=>({kind:'tool',tool:n%2?'Write':'Read',id:'internal'+n,summary:'internal-file',text:'internal-result',done:true}))
  turn.status='running'
  jobs.get=()=>({chat:c,job:{requests:[]}})
  let stopped=0
  jobs.stop=()=>stopped++
  const flow=()=>call('thread.list',{overview:true}).rows[0]
  assert.equal(call('thread.list').rows[0].pulse,undefined)
  assert.equal(call('thread.list',{overview:'yes'}).rows[0].stopTurn,undefined)
  const snapshot=flow()
  assert.equal(snapshot.stopTurn,turn.id)
  assert.equal(snapshot.pulse.nodes.length,3)
  assert.equal(snapshot.pulse.total,8)
  assert.doesNotMatch(JSON.stringify(snapshot.pulse),/internal/)
  port.control=false
  assert.equal(flow().stopTurn,undefined)
  port.control=true
  turn.companion='other'
  assert.equal(flow().stopTurn,undefined)
  turn.companion='paired'
  const prior=turn.id
  c.turns.push({id:'t2',status:'running',items:[],companion:'paired'})
  assert.throws(()=>call('turn.interrupt',{turn:prior,id:randomUUID()}))
  assert.equal(stopped,0)
  c.turns.pop()
  jobs.get=()=>null
  turn.status='done'
  advanceRun(turn,'verify','result')
  advanceRun(turn,'pass','verified')
  indexWork(c,turn)
  assert.equal(flow().stopTurn,undefined)
  assert.equal(flow().pulse.phase,'done')
})

test('phone schedule management is scoped, revision-bound and preserves paused permissions',async t=>{
  const {Timers}=await import('../src/timers.mjs')
  const {digest}=await import('../src/task-ledger.mjs')
  const {root,port,call,c}=fixture(t)
  port.scheduleAllowed=()=>true
  port.trustedPhone=true
  const timers=port.timers=new Timers(root,()=>{},()=>{})
  const cfg={chat:'a',project:root,provider:'local',model:'qa',mode:'review',phonePlan:true,phoneGrant:true,
    remoteOwner:digest(['paired']),timerGrant:'paired',policy:{writes:true}}
  const draft={title:'例行日报',prompt:'只更新 daily.md',rule:'day',time:Date.now()+900000}
  const id=timers.create(draft,cfg,Date.now(),'phone')
  timers.create({...draft,title:'不可见'},{...cfg,chat:'b'})
  const list=()=>call('schedule.list')
  const read=()=>list().rows[0]
  assert.equal(list().total,1)
  assert(read().manage)
  const req={id:randomUUID(),plan:id,stamp:read().stamp,action:'pause'}
  assert(call('schedule.update',req).accepted)
  assert(call('schedule.update',req).duplicate)
  assert(!read().enabled)
  assert.throws(()=>call('schedule.update',{...req,id:randomUUID()}))
  const edit={...req,action:'edit',title:'日报二',rule:'week',time:read().time,id:randomUUID(),stamp:read().stamp}
  assert(call('schedule.update',edit).accepted)
  assert(!read().enabled)
  assert.equal(read().rule,'week')
  assert.equal(read().title,'日报二')
  assert.equal(timers.rows[0].prompt,draft.prompt)
  assert.equal(timers.rows[0].config,cfg)
  assert.equal(new Timers(root,()=>{},()=>{}).rows.find(r=>r.id===id).enabled,false)
  const resume={...req,id:randomUUID(),stamp:read().stamp,action:'resume'}
  assert(call('schedule.update',resume).accepted)
  assert(read().enabled)
  const old=read()
  c.options={mode:'read',access:'ask'}
  assert.equal(read().access,'只读')
  assert.throws(()=>call('schedule.update',{...req,id:randomUUID(),stamp:old.stamp}))
  port.trustedPhone=false
  assert(!read().manage)
  port.trustedPhone=true
  port.scheduleAllowed=()=>false
  assert(!read().manage)
  port.scheduleAllowed=()=>true
  cfg.remoteOwner=digest(['other'])
  assert(!read().manage)
  port.control=false
  assert.throws(()=>call('schedule.update',{...req,id:randomUUID(),stamp:read().stamp}))
  assert(read().enabled)
})

test('Only the initiating phone can confirm the exact pending plan once, without file grants',t=>{
  const {call,req,jobs,c,turn,port}=fixture(t)
  const q={callId:'plan',tool:'Schedule',summary:'desktop-only-path',schedulePreview:'上海天气 · 每天 08:00'}
  const pending=[q]
  let decisions=[]
  jobs.get=()=>({chat:c,job:{requests:pending}})
  jobs.activeRequest=()=>({question:pending[0]})
  jobs.permission=(_id,_turn,_call,yes)=>{pending.pop();decisions.push(yes)}
  Object.assign(turn,{status:'running',mode:'review'})
  const card=()=>call('thread.history',{scheduleApproval:1}).approval
  assert.equal(call('thread.history').approval,null)
  assert.equal(card().schedule,true)
  assert.equal(card().after,q.schedulePreview)
  assert(!JSON.stringify(card()).includes('desktop-only-path'))
  const respond=(extra={})=>({...req(),scheduleApproval:1,call:'plan',token:card().token,yes:true,...extra})
  const old=respond()
  q.schedulePreview='上海天气 · 每天 09:00'
  assert.throws(()=>call('approval.respond',old))
  assert.throws(()=>call('approval.respond',respond({remember:true})))
  assert.throws(()=>call('approval.respond',respond({scheduleApproval:0})))
  for(const field of ['worker','linked']){
    q[field]=true;assert.equal(card(),null);delete q[field]
  }
  const first=respond()
  turn.companion='other'
  assert.equal(card(),null)
  assert.throws(()=>call('approval.respond',first))
  turn.companion=port.device
  c.options={mode:'read'}
  assert.equal(card(),null)
  c.options={mode:'review'}
  const accepted=respond()
  assert(call('approval.respond',accepted).accepted)
  assert(call('approval.respond',accepted).duplicate)
  assert.deepEqual(decisions,[true])
  assert.equal(card(),null)
})

test('window assistance is progress-only, scoped to one explicit pair and turn',t=>{
  const {port,c,turn,call,jobs,req}=fixture(t)
  c.options={mode:'review'}
  Object.assign(turn,{status:'running',mode:'review',companion:undefined})
  jobs.get=()=>({chat:c})
  let session='original',lease='private-lease',revision=7,reminded=false
  const requests=[]
  port.windowPeer=()=>session
  port.computer={
    sharedProgress:(peer,id,last)=>peer==='original'&&id===c.id&&last===turn.id&&lease?
      {phase:'waiting',guide:false,expires:9000,app:'private sample',lease,revision,reminded}:undefined,
    phoneRequest:(...args)=>requests.push(args)
  }
  const get=()=>call('thread.history').phone.coDrive
  assert.equal(get(),undefined)
  port.trustedPhone=true
  const share=get(),packet={...req(),ticket:share.ticket,reminder:share.reminder}
  assert.equal(share.phase,'waiting')
  assert.doesNotMatch(JSON.stringify(share),/private|original/)
  assert.throws(()=>call('window.approve',packet))
  assert.throws(()=>call('window.stop',{...req(),ticket:share.ticket,device:'other'}))
  session='another'
  assert.equal(get(),undefined)
  assert.throws(()=>call('window.stop',{...req(),ticket:share.ticket}))
  session='original'
  assert.ok(call('window.remind',{...packet,id:randomUUID()}).accepted)
  reminded=true
  assert.equal(get().reminder,undefined)
  assert.throws(()=>call('window.remind',{...packet,id:randomUUID()}))
  reminded=false
  revision++
  assert.throws(()=>call('window.remind',{...packet,id:randomUUID()}))
  lease='changed'
  assert.throws(()=>call('window.stop',{...packet,id:randomUUID()}))
  const stop={...req(),ticket:get().ticket}
  c.followups=[{id:randomUUID(),text:'next',device:'desktop'}]
  assert.notEqual(req().revision,stop.revision)
  assert.throws(()=>call('window.stop',{...stop,id:randomUUID(),turn:randomUUID()}))
  const prior=c.options.mode
  c.options.mode='read'
  assert.throws(()=>call('window.stop',{...stop,id:randomUUID()}))
  c.options.mode=prior
  // Queue edits during a confirmation sheet must not block a stop of the same lease.
  assert.ok(call('window.stop',stop).accepted)
  assert.ok(call('window.stop',stop).duplicate)
  assert.deepEqual(requests.map(r=>r.at(-1)),['remind','stop'])
})


test('run a phone schedule once in place, no repeat on replay, while paused or following a late reply',async t=>{
  const {Timers}=await import('../src/timers.mjs')
  const {digest}=await import('../src/task-ledger.mjs')
  const {root,port,call,c}=fixture(t)
  let granted=true,calls=0,finish
  port.scheduleAllowed=()=>granted
  const timers=port.timers=new Timers(root,r=>{
    calls++
    assert.equal(JSON.parse(fs.readFileSync(timers.file))[0].history[0].status,'running')
    return new Promise(resolve=>{finish=()=>resolve({chat:c.id,turn:'weather'})})
  },()=>{},()=> 'done')
  const cfg={chat:c.id,project:root,provider:'local',model:'qa',mode:'read',
    weatherCity:'上海',remoteOwner:digest(['paired']),policy:{writes:false}}
  const next=Date.now()+900000
  const id=timers.create({title:'天气',prompt:'查询上海天气',rule:'day',time:next},cfg,Date.now(),'phone')
  timers.change(id,'toggle')
  const read=()=>call('schedule.list').rows[0]
  const req=()=>({id:randomUUID(),plan:id,stamp:read().stamp,action:'run'})
  assert(read().canRun)
  assert(!read().enabled)
  c.followups=[{text:'next'}]
  assert(!read().canRun)
  assert.throws(()=>call('schedule.update',req()))
  delete c.followups
  const run=req()
  assert(call('schedule.update',run).accepted)
  assert(call('schedule.update',run).duplicate)
  assert(!read().canRun)
  assert.throws(()=>call('schedule.update',req()))
  assert.equal(calls,1)
  finish()
  await new Promise(r=>setImmediate(r))
  assert.equal(read().last,'已完成')
  assert(!read().enabled)
  assert.equal(timers.rows[0].next,next)
  assert(call('schedule.update',run).duplicate)
  assert.throws(()=>call('schedule.update',{...run,id:randomUUID()}))
  const stale=req()
  granted=false
  assert(!read().canRun)
  assert.throws(()=>call('schedule.update',stale))
  granted=true
  timers.rows[0].enabled=true;timers.rows[0].next=Date.now()+10000
  assert(!read().canRun)
  assert.throws(()=>call('schedule.update',req()))
  timers.rows[0].next=next;timers.rows[0].config.remoteOwner=digest(['someone-else'])
  assert.throws(()=>call('schedule.update',req()))
  assert.equal(calls,1)
})


test('the phone sees a scheduling reason without arbitrary machine error text or paths',async()=>{
  const {scheduleNote}=await import('../src/task-port.mjs')
  const row=error=>({history:[{error,status:'error'}]})
  assert.match(scheduleNote(row('对话正在运行或有待发消息，本次已跳过。')),/空闲后/)
  assert.match(scheduleNote({history:[],note:'应用离线或休眠，已跳过'}),/没有补发/)
  for(const e of ['电脑 \\PRIVATE-LOG','本机模型不支持工具调用。 PRIVATE-LOG']){
    assert(!scheduleNote(row(e)).includes('PRIVATE-LOG'))
    assert(!scheduleNote({history:[],note:e}).includes('PRIVATE-LOG'))
  }
})

test('the phone and task map distinguish lost desktop readback from an operation that never ran',t=>{
  const {call,turn}=fixture(t)
  createRun(turn)
  advanceRun(turn,'start','request')
  turn.items=[{id:'pending',kind:'tool',tool:'Computer',done:true,failed:true,unconfirmed:true,text:'private-title'},
    {id:'lost',kind:'tool',tool:'Computer',end:123},
    {id:'denied',kind:'tool',tool:'Computer',done:true,failed:true,denied:true},
    {id:'read',kind:'tool',tool:'Read',done:true}]
  const row=call('thread.history').items.at(-1)
  assert.deepEqual(row.tools,[['Computer','待核对'],['Computer','待核对'],['Computer','拒绝'],['Read','完成']])
  assert.equal(row.receipt.completed,1)
  assert.equal(row.receipt.failed,1)
  assert.equal(row.receipt.unconfirmed,2)
  assert.equal(row.workMap.nodes.find(i=>i.kind==='Computer').state,'unknown')
  assert.doesNotMatch(JSON.stringify(row),/private-title/)
})

test('a late conflicting event invalidates phone handoff and read-only resume even for an open card',t=>{
  const {port,call,req,turn,c}=fixture(t)
  turn.goal={text:'check draft',id:'g',state:'paused',used:1,limit:3,steps:[{evidence:'Read once'}]}
  turn.items=[{id:'one',kind:'tool',tool:'Read',done:true}]
  createRun(turn)
  for(const [kind,reason] of [['start','request'],['verify','result'],['pass','verified']])
    assert(advanceRun(turn,kind,reason))
  assert.equal(call('thread.history').resume.id,'g')
  assert(port.capabilities(c).canHandoff)
  const ticket={...req(),goal:'g'}
  let starts=0
  port.start=()=>{starts++}
  turn.execution.events.at(-1).task='other'
  assert.equal(call('thread.history').resume,null)
  assert(!port.capabilities(c).canHandoff)
  assert.throws(()=>call('goal.resume',ticket))
  assert.throws(()=>call('goal.resume',{...req(),goal:'g'}))
  assert.equal(starts,0)
})
