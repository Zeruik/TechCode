import test from 'node:test'
import assert from 'node:assert/strict'
import {acceptNotices,startNotices,notices} from '../src/companion-alerts.mjs'
import {TaskLedger} from '../src/task-ledger.mjs'
function fixture(t){
  t.mock.timers.enable({apis:['Date'],now:2000000000000})
  const history=new Map(),entries=new Map(),ledger=new TaskLedger(':memory:')
  t.after(()=>ledger.close())
  const p={project:'0'.repeat(64),root:'allowed',valid:()=>true,allowed:id=>history.get(id)?.project==='allowed'}
  const host={active:s=>s.active,store:{history,ledger,get:id=>history.get(id)},
    jobs:{entries,get:id=>entries.get(id)}}
  const s={device:'only-this-phone',notices:true,active:true,confirmed:true,control:true,ports:new Map([[p.project,p]])}
  function add(id,values={},extra={}){
    const turn={id:id+'-t',status:'done',end:Date.now(),prompt:'PRIVATE-MATERIAL',...values}
    const c={id,title:'PRIVATE-TITLE',project:'allowed',turns:[turn],...extra}
    history.set(id,c)
    ledger.record(c)
    return c
  }
  add('old',{timer:true})
  t.mock.timers.tick(100)
  startNotices(host,s)
  return {host,s,history,add,entries,p,read:()=>notices(host,s)}
}
test('notification batches use scoped ids, skip archived or unrelated content and require a matching receipt',t=>{
  const {host,s,add,p,read}=fixture(t)
  assert.equal(read().items,undefined)
  add('A',{companion:s.device})
  add('B',{companion:'different'})
  add('C',{timer:true})
  add('D',{timer:true},{archived:true})
  add('E',{timer:true},{project:'unshared'})
  add('F',{status:'stopped'},{phoneHome:1})
  add('G',{status:'error',timer:true})
  const c=add('H',{companion:'other'},{phoneHome:1})
  host.store.ledger.record(c)
  const b=read()
  assert.deepEqual(b.items.map(e=>e.thread),['A','C','G','H'])
  assert.deepEqual(b.items.map(e=>e.kind),['message','scheduled','failed','message'])
  assert(!JSON.stringify(b).includes('PRIVATE'))
  acceptNotices(s,'wrong')
  assert.deepEqual(read(),b)
  acceptNotices(s,b.via)
  assert.equal(read().items,undefined)
  host.store.ledger.record(c)
  assert.equal(read().items,undefined)
  add('I',{timer:true})
  assert.equal(read().items[0].thread,'I')
  p.valid=()=>false
  assert.equal(read().items,undefined)
  s.active=false
  assert.equal(read(),undefined)
})
test('backlog splits at sixteen and approval alerts are scoped to the owner, never approval tokens',t=>{
  const {s,add,entries,read}=fixture(t)
  for(let i=0;i<19;i++)add('id'+i,{timer:true})
  const first=read()
  assert.equal(first.items.length,16)
  acceptNotices(s,first.via)
  const rest=read()
  assert.equal(rest.items.length,3)
  acceptNotices(s,rest.via)
  const a=add('running',{status:'running',companion:s.device})
  const b=add('other',{status:'running',companion:'other'},{phoneHome:1})
  entries.set(b.id,{chat:b})
  const job={requests:[]}
  entries.set(a.id,{chat:a,job})
  const waiting=read()
  assert.equal(waiting.live.length,1)
  assert.equal(waiting.live[0].kind,'running')
  job.requests.push({callId:'sensitive',token:'PRIVATE',summary:'do not share'})
  const change=read()
  assert.equal(change.live[0].kind,'approval')
  assert.notEqual(change.live[0].key,waiting.live[0].key)
  assert(!/PRIVATE|sensitive|do not share/.test(JSON.stringify(change)))
  job.controller={signal:{aborted:true}}
  assert.deepEqual(read().live,[])
})


test('a failed scheduled turn is distinguishable without leaking the task or the reason',t=>{
  const {add,read,s}=fixture(t)
  add('routine',{status:'error',timer:'PRIVATE-id',error:'PRIVATE-outage'})
  add('reply',{status:'error',companion:s.device})
  const {items}=read()
  assert.deepEqual(items.map(r=>[r.kind,r.scheduled]),[['failed',true],['failed',undefined]])
  assert(!JSON.stringify(items).includes('PRIVATE'))
})
