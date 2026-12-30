import {test} from 'node:test'
import assert from 'node:assert/strict'
import {receiptHistory,receiptActionState,effectEvidence,receiptSummary,receiptArtifactRows} from '../src/receipt-presentation.mjs'
const digest='a'.repeat(64)
const item=(o={})=>({kind:'tool',id:'one',tool:'Write',summary:'synthetic.txt',done:true,...o})
const proof=(o={})=>({callId:'one',file:'synthetic.txt',sha256:digest,bytes:20,...o})
const turn=(items,artifacts=[],o={})=>({id:'test',status:'done',items,artifacts,...o})
const view=(t)=>receiptSummary(t)
const checked=(t)=>receiptArtifactRows(t)
test('R01/R02: return is not independently verified effect',()=>{
  for(const i of [item(),item({tool:'mcp__synthetic__render',mcpTask:{checked:true,receipt:digest,status:'completed'}})]){
    const t=turn([i])
    assert.equal(view(t).received,1)
    assert.equal(view(t).verified,0)
    assert.equal(view(t).unknown,0)
    assert.deepEqual(checked(t),[])
  }
})
test('R03: exact call and file and explicit verification and valid digest',()=>{
  const t=turn([item()],[proof({verified:true})])
  assert.deepEqual(view(t),{valid:true,total:1,received:1,verified:1,changed:0,failed:0,denied:0,unknown:0,ambiguous:0})
  assert.deepEqual(checked(t),[{file:'synthetic.txt',state:'verified',sha256:digest,bytes:20}])
})
test('R04: explicit known verification failure with digest, not a hash proof',()=>{
  const t=turn([item()],[proof({verified:false})])
  assert.equal(view(t).received,1)
  assert.equal(view(t).verified,0)
  assert.equal(view(t).changed,1)
  assert.deepEqual(checked(t),[{file:'synthetic.txt',state:'changed'}])
})
test('R05: legacy flags, false without valid digest, invalid/missing hash stay neutral',()=>{
  for(const f of [proof(),proof({verified:true,sha256:'invalid'}),proof({verified:true,sha256:undefined}),proof({verified:false,sha256:'invalid'}),proof({verified:false,sha256:null})]){
    const t=turn([item()],[f])
    assert.equal(view(t).verified,0)
    assert.equal(view(t).changed,0)
    assert.equal(effectEvidence(t.items[0],f),'unknown')
    assert.ok(checked(t).every(x=>!('sha256' in x)))
  }
})
test('R06: same filename/different call does not share proof, exact relation required',()=>{
  const t=turn([item(),item({id:'two'})],[proof({verified:true})])
  assert.equal(view(t).received,2)
  assert.equal(view(t).verified,1)
  for(const f of [proof({callId:'other',verified:true}),proof({file:'elsewhere.txt',verified:true}),proof({callId:undefined,verified:true})]){
    const u=turn([item()],[f])
    assert.equal(view(u).verified,0)
    assert.ok(checked(u).every(x=>x.state==='unknown'))
  }
})
test('R06b: duplicate proof orders or identical records never certify/declare changed',()=>{
  const a=proof({verified:true}),b=proof({verified:false})
  for(const pair of [[a,b],[b,a],[a,{...a}],[a,a]]){
    const t=turn([item()],pair)
    assert.equal(receiptHistory(t).evidence.has('one'),false)
    assert.equal(view(t).ambiguous,1)
    assert.equal(view(t).received,1)
    assert.equal(view(t).verified,0)
    assert.equal(view(t).changed,0)
    assert.ok(checked(t).every(x=>x.state==='unknown'&&!('sha256' in x)))
  }
})
test('R07: known failure, denied, unknown remain distinct',()=>{
  const t=turn([item({id:'err',failed:true}),item({id:'refused',denied:true}),item({id:'pending',tool:'mcp__synthetic__render',unconfirmed:true})])
  assert.equal(view(t).failed,1)
  assert.equal(view(t).denied,1)
  assert.equal(view(t).unknown,1)
  assert.equal(view(t).received,0)
  assert.equal(view(t).verified,0)
})
test('R08/R09: existing unknown and unfinished terminal affecting operation, not reclassified active',()=>{
  for(const mcpTask of [{checked:false},{cancel:'acknowledged',checked:false}]){
    const t=turn([item({tool:'mcp__synthetic__render',unconfirmed:true,mcpTask})],[proof({verified:true})])
    assert.equal(view(t).unknown,1)
    assert.equal(view(t).received,0)
    assert.equal(view(t).verified,0)
  }
  for(const status of ['done','stopped','error']){
    assert.equal(view(turn([item({done:false})],[],{status})).unknown,1)
  }
  const pending=item({done:false})
  assert.equal(receiptActionState(pending,'running',null),'running')
  assert.equal(view(turn([pending],[],{status:'running'})).unknown,0)
  assert.equal(receiptActionState(item({done:false,end:123}),'running',null),'unknown')
  assert.equal(receiptActionState(item({tool:'Read',done:false}),'stopped',null),'stopped')
})
test('R10: specialized verified item independent of artifact display, non-summary path neutral',()=>{
  for(const i of [item({tool:'CreateOffice',verifiedParagraphs:3,office:{sha256:digest}}),item({tool:'CreateVideo',video:{frames:5,sha256:digest}})]){
    assert.equal(view(turn([i])).verified,1)
    assert.equal(checked(turn([i],[proof()]))[0].state,'verified')
    assert.equal(view(turn([i],[proof({file:'different-output-name.txt'})])).verified,1)
    assert.equal(checked(turn([i],[proof({file:'different-output-name.txt'})]))[0].state,'unknown')
    assert.equal(checked(turn([i],[proof({sha256:'b'.repeat(64)})]))[0].state,'unknown')
    assert.equal(checked(turn([i],[proof({verified:false})]))[0].state,'unknown')
  }
})
test('R11: malformed invocation identity invalidates all certification',()=>{
  assert.equal(view(null).valid,false)
  assert.deepEqual(checked(null),[])
  for(const items of [[item(),item()],[item(),item({id:''})],[item(),item({id:undefined})],[item(),null],[item(),item({id:'  '})]]){
    const t=turn(items,[proof({verified:true})])
    assert.equal(view(t).valid,false)
    assert.equal(view(t).verified,0)
    assert.equal(view(t).changed,0)
    assert.deepEqual(checked(t),[])
  }
  const legacy=turn([item()],[null,{},proof({callId:undefined})])
  assert.equal(view(legacy).valid,true)
  assert.equal(view(legacy).verified,0)
  assert.equal(checked(legacy)[0].state,'unknown')
})
test('R12: malformed execution tape cannot certify even matching artifact',()=>{
  const t=turn([item()],[proof({verified:true})],{execution:{v:1,task:'test',run:'test',events:[]}})
  assert.equal(view(t).valid,false)
  assert.equal(view(t).verified,0)
  assert.deepEqual(checked(t),[])
})
