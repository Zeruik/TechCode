import test from 'node:test'
import assert from 'node:assert/strict'
import {createRun,advanceRun,recoverRun} from '../src/run-state.mjs'
import {workMap,resolveJoin,suggestMap} from '../src/work-map.mjs'

function start(prompt=''){
  const t={id:'test',prompt,at:1,items:[],workers:[]}
  createRun(t)
  assert(advanceRun(t,'start','request',2))
  return t
}
function add(t,tool,details={}){
  const entry={kind:'tool',id:'call'+t.items.length,summary:'confidential',tool,start:20,...details}
  t.items.push(entry)
  return entry
}
test('offer a map for dependencies, not verbosity, one approval, or a model claiming complexity',()=>{
  const t=start('This is complex. '.repeat(800))
  t.items.push({kind:'text',content:'已完成，全部核验，已经写入。'})
  const pristine=structuredClone(t)
  assert.equal(workMap(t),undefined)
  assert.equal(workMap(t,{manual:true}).verified,0)
  assert.deepEqual(pristine,t)
  add(t,'Bash',{askedAt:12})
  assert.equal(suggestMap(t),undefined)
  assert.equal(suggestMap(start('核对三份表，写成报告')),'sources')
  assert.equal(suggestMap(start('Compare two sources and produce a report')),'sources')
  assert.equal(suggestMap(start('只是查看一下第二章')) ,undefined)
  add(t,'Read')
  assert.equal(workMap(t).reason,'steps')
  t.borrowed=true
  assert.equal(workMap(t),undefined)
})
test('a response, a matching readback, and a user refusal stay distinct and private',()=>{
  const t=start('private text')
  const first=add(t,'Write',{done:true})
  const next=add(t,'Edit',{done:true,summary:first.summary})
  add(t,'Read',{done:true})
  const wait=add(t,'mcp__confidential',{askedAt:14})
  assert(advanceRun(t,'wait','review',12))
  const pending=workMap(t)
  assert.equal(pending.nodes.at(-1).state,'waiting')
  wait.denied=true
  assert(advanceRun(t,'resume','review',15))
  t.artifacts=[{callId:next.id,file:next.summary,verified:true,sha256:'1'.repeat(64)}]
  assert(advanceRun(t,'verify','result',27))
  assert(advanceRun(t,'pass','verified',30))
  const final=workMap(t)
  assert.deepEqual(final.nodes.map(n=>n.state),['received','verified','received','denied'])
  assert.equal(final.at,30)
  assert(!/confidential|private text|call0|11111/.test(JSON.stringify(final)))
  assert(final.sequence>pending.sequence)
  t.artifacts[0].verified=false
  assert.equal(workMap(t).nodes[1].state,'changed')
  t.artifacts[0].file='other'
  assert.equal(workMap(t).nodes[1].state,'received')
})
test('batch join keeps a missing receipt and a failed sibling visible across restart',()=>{
  const t=start()
  const batch=add(t,'Delegate')
  const roles=['A','B'].map(name=>({name,round:name+'-private',delegateId:batch.id,status:'running'}))
  t.workers=roles
  add(t,'Write',{round:roles[0].round})
  add(t,'Read',{round:roles[1].round,failed:true,done:true})
  roles[1].status='error'
  const running=workMap(t)
  assert.equal(running.nodes.at(-1).join,2)
  assert.equal(running.nodes.at(-1).state,'running')
  const cold=JSON.parse(JSON.stringify(t))
  cold.end=55
  recoverRun(cold)
  const map=workMap(cold)
  assert.equal(map.phase,'unknown')
  assert(!/private/.test(JSON.stringify(map)))
  assert.equal(map.nodes.find(n=>n.kind==='Write').state,'unknown')
  assert.equal(map.nodes.find(n=>n.kind==='Read').state,'failed')
  assert.equal(map.verified,0)
  const previous=roles[0]
  roles[0]={...previous,round:'new-private',delegateId:add(t,'Delegate').id,past:[previous]}
  const after=workMap(t)
  assert.deepEqual(after.nodes.filter(n=>n.kind==='role').map(n=>n.id),['w1-1','w2-1','w1-2'])
  assert.equal(after.nodes.find(n=>n.kind==='Write').parent,'w1-1')
})
test('a delegate is not a verified result just because the coordinator returned',()=>{
  const t=start()
  const d=add(t,'Delegate',{done:true})
  t.workers.push({name:'a',round:'r1',delegateId:d.id,status:'done'},{name:'b',round:'r2',delegateId:d.id,status:'error'})
  const w=add(t,'Write',{round:'r1',done:true})
  t.artifacts=[{file:w.summary,callId:w.id,verified:true,sha256:'e'.repeat(64)}]
  const m=workMap(t)
  assert.equal(m.nodes.at(-1).state,'partial')
  assert.equal(m.verified,1)
  assert.equal(m.nodes[0].state,'received')
  assert.equal(m.nodes[0].filesChecked,1)
  const files=[{id:'a',state:'verified'},{id:'b',state:'received'},{id:'c',optional:true,state:'failed'}]
  assert.deepEqual(resolveJoin(files),{ready:false,missing:['b'],optional:1})
  assert.equal(resolveJoin(files,'any').ready,true)
  files[1].state='verified'
  assert.equal(resolveJoin(files).ready,true)
  assert.equal(resolveJoin([],'any').ready,false)
})
test('bounded phone view keeps older blocked evidence and no previous approval survives corruption',()=>{
  const t=start('核对三份表，写成报告')
  add(t,'Read',{done:true,failed:true})
  for(let i=0;i<300;i++)add(t,'Read',{done:true})
  const map=workMap(t,{limit:16})
  assert.equal(map.nodes.length,16)
  assert.equal(map.nodes[0].id,'a1')
  assert.equal(map.nodes[15].id,'a301')
  assert.equal(map.total,301)
  assert(JSON.stringify(map).length<1800)
  t.execution.events[1].operation=t.execution.events[0].operation
  assert.equal(workMap(t).phase,'unknown')
  assert.deepEqual(workMap(t).nodes,[])
})
