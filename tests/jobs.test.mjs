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

test('a missing final reply keeps the turn incomplete but identifies a verified write',async()=>{
  fs.mkdirSync('qa',{recursive:true})
  const root=fs.mkdtempSync(path.resolve('qa/finish-receipt-'))
  const project=path.join(root,'Project');fs.mkdirSync(project)
  const store=new Store(path.join(root,'data'),project);store.select('local','test-model')
  const agent=async({emit,prompt,project})=>{
    const file=path.join(project,prompt+'.txt')
    fs.writeFileSync(file,prompt==='match'?'draft ready':'different content')
    emit({type:'tool',callId:'write',tool:'Write',summary:path.basename(file),worker:'文档工程师'})
    emit({type:'automatic',callId:'write',patch:{before:null,after:'draft ready'}})
    emit({type:'toolResult',callId:'write',failed:false,text:'文件已保存。'})
    throw Error('模型未返回可显示的内容，请重试或更换模型。')
  }
  const scheduler=new Scheduler(store,()=>{},null,agent)
  for(const tag of ['match','mismatch']){
    store.newChat()
    const c=store.begin(tag,[]);scheduler.enqueue(c,'')
    for(let i=0;i<60&&scheduler.running;i++)await new Promise(r=>setTimeout(r,10))
    const turn=store.get(c.id).turns.at(-1)
    assert.equal(turn.status,'error')
    assert.equal(turn.error.includes('已核实有文件写入'),tag==='match')
  }
})

test('visible stream progress checkpoints while still running',async()=>{
  fs.mkdirSync('qa',{recursive:true})
  const root=fs.mkdtempSync(path.resolve('qa/stream-checkpoint-'))
  const data=path.join(root,'data'), proj=path.join(root,'Project')
  fs.mkdirSync(proj)
  const store=new Store(data,proj)
  store.select('local','fixture-model')
  const chat=store.begin('checkpoint test',[])
  let release
  const gate=new Promise(r=>{release=r})
  const agent=async({emit})=>{
    for(const delta of ['first','-','visible','-','part'])emit({type:'text',part:'t1',delta})
    await gate
    return {session:'done'}
  }
  const scheduler=new Scheduler(store,()=>{},null,agent)
  scheduler.enqueue(chat,'')
  const readTurn=()=>JSON.parse(fs.readFileSync(path.join(data,'chats',chat.id,'chat.json'),'utf8')).turns.at(-1)
  try{
    const until=Date.now()+4200
    while(Date.now()<until&&readTurn().items.at(-1)?.content!=='first-visible-part')await new Promise(r=>setTimeout(r,40))
    assert.equal(readTurn().status,'running')
    assert.equal(readTurn().items.at(-1)?.content,'first-visible-part')
  }finally{release();await scheduler.get(chat.id)?.job?.done}
})