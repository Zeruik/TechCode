import test from 'node:test'
import assert from 'node:assert/strict'
import {composerSlots,composerFields,composerKey,consumeList,fitsQueuedDraft} from '../src/composer-slot.mjs'
import {reconcileWindowState} from '../src/companion-state.mjs'

test('queue retrieval reserves the separator before removal, matching textarea limits',()=>{
  assert.equal(fitsQueuedDraft('x'.repeat(63998),'QUEUE-B'),false)
  assert.equal(fitsQueuedDraft('x'.repeat(63992),'QUEUE-B'),true)
  assert.equal(fitsQueuedDraft('x'.repeat(63998),'🙂'),false)
  assert.equal(fitsQueuedDraft('','x'.repeat(64000)),true)
})
function desk(){
  let slots=new Map()
  const dispatch=e=>{slots=composerSlots(slots,e)}
  return {get:k=>slots.get(k),fields:k=>composerFields(dispatch,k),
    ack:(key,sent,nextKey)=>dispatch({type:'accepted',key,sent,nextKey}),dispatch}
}
test('a late response only consumes the submitted revision and its references',()=>{
  const d=desk(),a=d.fields('a'),b=d.fields('b')
  const skill={name:'A'},other={name:'B'}
  a.D('sent');a.F(['one']);a.C([skill]);a.hideTurn(true)
  const sent=d.get('a')
  b.D('neighbor')
  a.D('unsent');a.C(v=>[...v,other]);a.F(v=>[...v,'two'])
  d.ack('a',sent)
  const result=d.get('a')
  assert.equal(result.draft,'unsent')
  assert.equal(result.omitMemory,true)
  assert.deepEqual(result.files,['two'])
  assert.deepEqual(result.chosen,[other])
  assert.equal(d.get('b').draft,'neighbor')
  d.ack('a',result)
  assert.equal(d.get('a'),undefined)
  assert.deepEqual(sent.files,['one'])
})
test('identical text retyped before the receipt stays unsent; privacy toggles do not repeat an accepted prompt',()=>{
  const d=desk(),a=d.fields('a')
  a.D('again')
  const sent=d.get('a')
  a.D('');a.D('again')
  d.ack('a',sent)
  assert.equal(d.get('a').draft,'again')
  const second=d.get('a')
  a.hideTurn(true)
  d.ack('a',second)
  assert.equal(d.get('a').draft,'')
  assert.equal(d.get('a').omitMemory,true)
})
test('a newly allocated thread receives the changed buffer, without overwriting another buffer',()=>{
  const d=desk(),k=composerKey({provider:'relay',project:'d/x',relay:'r'})
  assert.notEqual(k,composerKey({provider:'relay',project:'d/y',relay:'r'}))
  assert.notEqual(k,composerKey({provider:'relay',project:'d/x',relay:'r2'}))
  const a=d.fields(k)
  a.D('sent')
  const sent=d.get(k)
  a.D('new')
  d.ack(k,sent,'first')
  assert.equal(d.get(k),undefined)
  assert.equal(d.get('first').draft,'new')
  a.D('next')
  const next=d.get(k)
  a.D('after')
  d.ack(k,next,'first')
  assert.equal(d.get(k).draft,'after')
  assert.equal(d.get('first').draft,'new')
})
test('only the sent PDF selection is consumed, preserving a later scope change and unrelated editors',()=>{
  const pdf={name:'x.pdf',pages:'2'},later={...pdf,pages:'3'}
  const old=new Map([['one',[later]],['other',[pdf]]])
  const now=consumeList(old,'one',[pdf],'new')
  assert.deepEqual(now.get('new'),[later])
  assert.deepEqual(now.get('other'),[pdf])
  assert.ok(old.has('one'))
  assert.equal(consumeList(now,'new',[later]).has('new'),false)
})
test('moving a conversation strips out-of-scope references without changing its draft or memory opt-out',()=>{
  const d=desk(),a=d.fields('a')
  a.D('line');a.F(['doc']);a.C([{id:1}]);a.hideTurn(true)
  d.dispatch({type:'move',key:'a'})
  assert.equal(d.get('a').draft,'line')
  assert.equal(d.get('a').omitMemory,true)
  assert.deepEqual(d.get('a').files,[])
  assert.deepEqual(d.get('a').chosen,[])
  d.dispatch({type:'drop',key:'a'})
  assert.equal(d.get('a'),undefined)
})
test('an older whole-window reply cannot take focus back from the selected conversation',()=>{
  const now={snapshotSeq:34,chat:'B',taskSeq:6}
  assert.equal(reconcileWindowState(now,{snapshotSeq:33,chat:'A',taskSeq:6}),now)
  const next={snapshotSeq:35,chat:'C',taskSeq:6}
  assert.equal(reconcileWindowState(now,next),next)
  assert.equal(reconcileWindowState(now,s=>({...s,theme:'dark'})).theme,'dark')
})


test('recalling old messages keeps unrelated text, attachments and pending skill choices',async()=>{
  const {blankComposer,recallMessage}=await import('../src/composer-slot.mjs')
  const old={prompt:'远端那句话',files:['a.txt'],media:[{}],extensions:['draft']}
  const incoming={...blankComposer,draft:'本机没发的内容'}
  assert.deepEqual(recallMessage(incoming,false,old),{value:'本机没发的内容\n远端那句话',occupied:true,skipExtras:true,copyExtras:false})
  for(const slot of [incoming,{...blankComposer,chosen:['other']},{...blankComposer,files:['b.txt']}]){
    assert(!recallMessage(slot,false,old).copyExtras)
  }
  assert(!recallMessage(blankComposer,true,old).copyExtras)
  assert(!recallMessage(blankComposer,false,old,false).copyExtras)
  assert(recallMessage(blankComposer,false,old).copyExtras)
  assert.equal(recallMessage(incoming,false,{prompt:incoming.draft}).value,incoming.draft)
  assert.equal(recallMessage({...incoming,draft:'a'.repeat(64000)},false,old),undefined)
})
