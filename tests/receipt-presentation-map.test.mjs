import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRun,advanceRun} from '../src/run-state.mjs'
import {workMap} from '../src/work-map.mjs'
import {receiptSummary,receiptArtifactRows} from '../src/receipt-presentation.mjs'
const hash='a'.repeat(64)
function fixture(){
  const t={id:'test',prompt:'synthetic',items:[],workers:[],at:1}
  createRun(t)
  assert(advanceRun(t,'start','request',2))
  t.items.push({kind:'tool',id:'one',tool:'Write',summary:'synthetic.txt',done:true})
  t.artifacts=[{callId:'one',file:'synthetic.txt',verified:true,sha256:hash}]
  return t
}
test('verified/known changed/legacy neutral stay equal across both surfaces',()=>{
  const t=fixture()
  for(const verified of [true,false,undefined]){
    t.artifacts[0].verified=verified
    const m=workMap(t,{manual:true}),s=receiptSummary(t)
    assert.equal(m.verified,s.verified)
    assert.equal(m.nodes[0].state,verified===true?'verified':verified===false?'changed':'received')
    assert.equal(s.changed,verified===false?1:0)
    assert(!JSON.stringify(m).includes(hash))
    assert(!JSON.stringify(m).includes('synthetic.txt'))
  }
})
test('invalid duplicate/missing invocation and corrupt run invalidate both',()=>{
  for(const mutate of [
    t=>t.items.push({...t.items[0]}),
    t=>t.items.push({...t.items[0],id:undefined}),
    t=>t.execution.events=[]
  ]){
    const t=fixture()
    mutate(t)
    const m=workMap(t,{manual:true})
    assert.equal(m.phase,'unknown')
    assert.deepEqual(m.nodes,[])
    assert.equal(receiptSummary(t).valid,false)
    assert.equal(receiptSummary(t).verified,0)
    assert.deepEqual(receiptArtifactRows(t),[])
  }
})
test('duplicate generic artifact records yield neutral received + attention',()=>{
  const t=fixture()
  t.artifacts.push({...t.artifacts[0],verified:false})
  const m=workMap(t,{manual:true}),s=receiptSummary(t)
  assert.equal(m.nodes[0].state,'received')
  assert.equal(m.verified,0)
  assert.equal(s.verified,0)
  assert.equal(s.changed,0)
  assert.equal(s.ambiguous,1)
  assert.ok(m.check>=1)
})
test('terminal unfinished affecting operation is not verified/returned',()=>{
  const t=fixture()
  t.items[0].done=false
  t.items[0].end=12
  assert.equal(workMap(t,{manual:true}).nodes[0].state,'unknown')
  assert.equal(receiptSummary(t).unknown,1)
  assert.equal(receiptSummary(t).received,0)
})
