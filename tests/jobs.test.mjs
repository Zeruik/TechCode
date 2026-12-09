import test from 'node:test'
import assert from 'node:assert/strict'
import {Store} from '../src/store.mjs'
import {Scheduler} from '../src/jobs.mjs'
import {localBody,responsesBody} from '../src/convert.mjs'
import {effortFor} from '../src/providers.mjs'
import fs from 'node:fs'
import path from 'node:path'

test('job scheduling, cancellation, approval binding and parallel read-only chats',async()=>{
  fs.mkdirSync('qa',{recursive:true})
  const root=fs.mkdtempSync(path.resolve('qa/pool-'))
  const first=path.join(root,'a'),second=path.join(root,'b')
  for(const p of [first,second,path.join(first,'sub')])fs.mkdirSync(p)
  const store=new Store(path.join(root,'data'),first),answers=[]
  store.select('local','test-model')
  const agent=async({ask,controller,prompt})=>{
    const result=await ask({callId:'dup',summary:prompt},controller.signal)
    answers.push([prompt,result]);return {session:prompt}
  }
  const sent=[]
  const scheduler=new Scheduler(store,e=>sent.push(e),null,agent)
  function launch(project,prompt,mode='review'){
    store.project(project);store.change({mode})
    const c=store.begin(prompt,[])
    scheduler.enqueue(c,'')
    return c
  }
  store.change({parallel:2})
  const tick=()=>new Promise(r=>setTimeout(r,12))
  const a=launch(first,'a'),b=launch(path.join(first,'sub'),'b'),cc=launch(second,'c')
  await tick()
  assert.deepEqual(scheduler.summary().map(x=>x.status),['approval','queued','approval'])
  // A switch must re-send the selected conversation's authoritative snapshot.
  scheduler.resync()
  assert.equal(sent.at(-1).type,'turn')
  assert.equal(sent.at(-1).chatId,cc.id)
  assert.equal(sent.at(-1).pending[0].callId,'dup')
  // Cross-conversation approval is allowed (the pet quick panel relies on it) as
  // long as the request still belongs to that conversation's live turn. A turn
  // from another conversation still cannot be used.
  scheduler.permission(a.id,a.turns[0].id,'dup',true)
  assert.throws(()=>scheduler.permission(cc.id,a.turns[0].id,'dup',true))
  scheduler.permission(cc.id,cc.turns[0].id,'dup',true)
  scheduler.stop(a.id)
  await tick()
  assert.deepEqual(answers,[['a',true],['c',true]])
  assert.deepEqual(scheduler.summary().map(x=>x.id),[b.id])
  const d=launch(first,'d')
  scheduler.stop(d.id)
  await scheduler.stopAll()
  assert.equal(store.get(d.id).turns[0].status,'stopped')
  assert.equal(answers.length,3)
  launch(first,'x','read');launch(first,'y','read');launch(first,'z','read')
  await tick()
  assert.deepEqual(scheduler.summary().map(x=>x.status),['approval','approval','queued'])
  await scheduler.stopAll()
  assert.equal(answers.length,5)
  assert(!scheduler.running)
})

test('reasoning compatibility across backends',()=>{
  const request={messages:[]}
  const s={effort:{'openai/gpt-6.2-sol':'none'}}
  assert.equal(effortFor(s,'openai','gpt-6.2-sol').value,'auto')
  assert.equal(responsesBody(request,'gpt-6.2-sol',new Map(),'medium').reasoning.effort,'medium')
  assert(!('reasoning' in responsesBody(request,'gpt-6.2-sol')))
  assert.equal(localBody(request,'qwen3.5:4b','enabled').think,true)
  assert.equal(localBody(request,'qwen3.5:4b','none').think,false)
})
