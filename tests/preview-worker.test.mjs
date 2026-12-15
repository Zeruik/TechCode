import test from 'node:test'
import assert from 'node:assert/strict'
import {officeParts} from '../src/preview-worker.mjs'

function run(signal,bytes=new Uint8Array([7,11,19]),fail=false){
  let closed=0,data
  const worker={
    postMessage(message,transfer){
      if(fail)throw Error('failed to start')
      data=structuredClone(message,{transfer})
    },
    terminate(){closed++}
  }
  const result=officeParts('xlsx',bytes,signal,()=>worker)
  return {worker,result,bytes,data,closed:()=>closed}
}
test('preview abort releases its worker on refresh or close and ignores late completion',async()=>{
  const a=new AbortController(),t=run(a.signal),late=t.worker.onmessage
  assert.deepEqual([...t.data.bytes],[7,11,19])
  assert.equal(t.bytes.byteLength,0)
  a.abort()
  assert.equal(t.closed(),1)
  late({data:{legacy:'old result'}})
  await assert.rejects(t.result,{name:'AbortError'})
  assert.equal(t.closed(),1)
  await assert.rejects(officeParts('xlsx',null,a.signal,()=>assert.fail('already cancelled')),{name:'AbortError'})
})
test('attachments and slices keep their original bytes, worker closes exactly once',async()=>{
  const a=new AbortController()
  const cases=[run(),run(a.signal,new Uint8Array([9,7,11,19]).subarray(1))]
  for(const t of cases){
    t.worker.onmessage({data:{legacy:'ok'}})
    assert.equal((await t.result).legacy,'ok')
    assert.deepEqual([...t.bytes],[7,11,19])
    assert.equal(t.closed(),1)
    assert.equal(t.worker.onmessage,null)
  }
  a.abort()
  for(const t of cases)assert.equal(t.closed(),1)
})
test('office worker exits on clone failure, message errors, or timeout',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const early=run(undefined,undefined,true)
  await assert.rejects(early.result,/failed to start/)
  assert.equal(early.closed(),1)
  for(const event of ['onmessageerror','onerror']){
    const bad=run()
    bad.worker[event]({})
    await assert.rejects(bad.result,/无法读取/)
    assert.equal(bad.closed(),1)
  }
  const hung=run()
  t.mock.timers.tick(12001)
  await assert.rejects(hung.result,/预览超时/)
  assert.equal(hung.closed(),1)
})
