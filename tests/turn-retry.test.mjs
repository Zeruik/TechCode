import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import {Store} from '../src/store.mjs'
import {ollamaFailure} from '../src/local-transport.mjs'
import {modelStep} from '../src/gateway.mjs'

test('Retry restores inputs, keeps the last failure in place, and preserves subsequent turns',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-retry-'))
  t.after(()=>fs.rmSync(root,{force:true,recursive:true}))
  const project=path.join(root,'project');fs.mkdirSync(project)
  const store=new Store(path.join(root,'data'),project)
  store.select('openai','gpt-4.1');store.project(project)
  fs.writeFileSync(path.join(project,'context.txt'),'reference')
  const first=store.begin('original',['context.txt'],{mediaInput:[{name:'notes.txt',text:'one'}]})
  const a=first.turns[0];a.status='error';a.error='fixture';a.items=[{kind:'tool',tool:'Write',summary:'out',done:true}]
  a.workers=[{name:'A',status:'done',result:'finished section'}]
  store.save(first)
  const input=store.retryInput(first.id,a.id,'edited')
  assert.equal(input.media[0].text,'one');assert.deepEqual(input.files,['context.txt'])
  const second=store.begin(input.prompt,input.files,{mediaInput:input.media},null,a.id)
  assert.equal(second.turns.length,1)
  const b=second.turns[0];assert.equal(b.attempts[0].id,a.id);assert.deepEqual(b.media,a.media)
  assert(b.hasDelegated);assert.match(b.retryNotes,/Write · out · 已完成/);assert.match(b.retryNotes,/finished section/)
  assert.throws(()=>store.retryInput(second.id,a.id))
  b.status='stopped';store.save(second)
  const later=store.begin('later',[]);later.turns.at(-1).status='done';store.save(later)
  const orig=store.retryInput(second.id,b.id)
  const follow=store.begin(orig.prompt,orig.files,{mediaInput:orig.media},null,b.id)
  assert.deepEqual(follow.turns.map(x=>x.prompt),['edited','later','edited'])
  assert.equal(store.mediaPreview(second.id,follow.turns.at(-1).id,follow.turns.at(-1).media[0].id).text,'one')
  assert.throws(()=>store.retryInput(second.id,later.turns.at(-1).id))
})
test('Generation uses caller cancellation without creating a wall-clock deadline',async t=>{
  const ctrl=new AbortController()
  t.mock.method(AbortSignal,'timeout',()=>{throw Error('unexpected generation deadline')})
  const request=async(_url,opts)=>{
    assert.equal(opts.signal,ctrl.signal);ctrl.abort()
    opts.signal.throwIfAborted()
  }
  await assert.rejects(modelStep({messages:[]},{provider:'openai',model:'gpt-4.1',key:'sk-'+'x'.repeat(45),signal:ctrl.signal,request},()=>{}),{name:'AbortError'})
})
test('Ollama diagnostics distinguish a service timeout, memory pressure and a stopped runner',()=>{
  assert.match(ollamaFailure('context deadline exceeded'),/超时/)
  assert.match(ollamaFailure('CUDA out of memory'),/内存/)
  assert.match(ollamaFailure('runner process has terminated'),/中断/)
  assert(!ollamaFailure('private path or text').includes('private'))
})
