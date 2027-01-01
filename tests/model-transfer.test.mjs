import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {Store} from '../src/store.mjs'
import {runAgent} from '../src/framework.mjs'
import {excludedOnTransfer,continuationTitle,transferPlan} from '../src/model-transfer.mjs'
import {handoffTurns} from '../src/phone-policy.mjs'

const hash=text=>createHash('sha256').update(text).digest('hex')
const endpoint={kind:'ollama',url:'http://127.0.0.1:11434',model:'fixture:small',context:8192}
function setup(t){
  const base=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'tc-exchange-')))
  const project=path.join(base,'项目 A')
  fs.mkdirSync(project)
  const make=()=>new Store(path.join(base,'data'),path.join(base,'loose'))
  const store=make()
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  store.project(project)
  store.select('openai','gpt-6.2-sol')
  const goal={id:'RAW_PRIVATE_GOAL_ID',state:'paused',text:'完成校正',steps:[{state:'paused',evidence:'待复核第二节'}]}
  const chat=store.begin('校正图表',[],{goal})
  const turn=chat.turns[0]
  chat.workers=[{name:'图文编辑',avatar:1,history:[{content:'RAW_PRIVATE_WORKER'}]}]
  chat.grants=[{hash:'RAW_PRIVATE_GRANT'}]
  chat.memory='使用短标题'
  Object.assign(turn,{status:'stopped',end:Date.now(),workerTurns:['RAW_PRIVATE_JOB'],workPermit:{id:'RAW_PRIVATE_PERMIT'},access:'full',
    items:[{id:'w',kind:'tool',tool:'Write',done:true,summary:'notes.txt',patch:{after:'RAW_PRIVATE_PATCH'}},
      {id:'edit',kind:'tool',tool:'Edit',summary:'file.txt',done:true,failed:true},
      {kind:'text',id:'answer',content:'部分成果已提交核对'}],
    artifacts:[{file:'notes.txt',callId:'w',verified:true,sha256:hash('RAW_PRIVATE_PATCH'),bytes:17}],
    session:'RAW_PRIVATE_SESSION',companion:'RAW_PRIVATE_PHONE',media:[{id:'marker',name:'RAW_PRIVATE_BYTES'}]})
  store.save(chat)
  return {store,chat,turn,make,project}
}
test('a hidden or skipped turn in the last eight cannot pull older text or its title into the transfer',()=>{
  const old={status:'done',prompt:'outside the visible window'}
  const chat={title:old.prompt,turns:[old,...Array.from({length:8},(_,k)=>({status:'done',id:'note'+k,prompt:'recent '+k,omitMemory:k===6}))]}
  for(const turns of [transferPlan(chat,['local']).data.turns,handoffTurns(chat)]){
    assert.equal(turns.length,7)
    assert.equal(continuationTitle(chat,turns),'recent 0')
    assert.doesNotMatch(JSON.stringify(turns),/outside|recent 6/)
  }
  assert.equal(continuationTitle(chat,[{prompt:'another'}]),'another')
})

test('a stale modal cannot transfer another chat, different target or changed memory',t=>{
  const {store,chat}=setup(t)
  const {card}=store.prepareHandoff('local',endpoint.model,endpoint)
  const take=()=>store.handoff('local',endpoint.model,endpoint,card.stamp)
  assert.throws(()=>store.handoff('deepseek','deepseek-flash',null,card.stamp),/已更改/)
  assert.throws(()=>store.handoff('local',endpoint.model,{...endpoint,url:'http://127.0.0.1:11435'},card.stamp),/已更改/)
  chat.memory='修改后的约定'
  store.save(chat)
  assert.throws(take,/已更改/)
  store.newChat()
  const other=store.begin('另一段记录',[])
  other.turns[0].status='done'
  store.save(other)
  assert.throws(take,/已更改/)
  assert.equal(store.history.size,2)
})

test('the exact reviewed text, roles and receipt hashes cross two provider changes without tool content or approvals',async t=>{
  const {store,chat,turn,make,project}=setup(t)
  const {card}=store.prepareHandoff('local',endpoint.model,endpoint)
  assert.equal(card.verified,1)
  assert.equal(card.count,1)
  const next=store.handoff('local',endpoint.model,endpoint,card.stamp)
  assert.equal(next.options.access,'ask')
  assert.notEqual(next.turns[0].id,turn.id)
  assert.equal(next.turns[0].status,'stopped')
  assert.equal(next.workers[0].name,'图文编辑')
  assert.equal(next.turns[0].goal,undefined)
  assert.doesNotMatch(JSON.stringify(next),/RAW_PRIVATE/)
  assert.throws(()=>store.retryInput(next.id,next.turns[0].id))
  assert.match(JSON.stringify(store.get(chat.id)),/RAW_PRIVATE_PATCH/)
  const reopened=make()
  const passed=reopened.handoff('openai','gpt-6.2-sol')
  assert.equal(passed.turns[0].carried.files.length,1)
  const calls=[]
  const prompt='先核对上次的结果'
  await runAgent({...passed,provider:'openai',model:'gpt-6.2-sol',mode:'read',effort:'high',project,prompt,turns:[...passed.turns,{prompt,items:[]}],
    controller:new AbortController(),emit(){},key:'sk-'+'X'.repeat(40),request:async(_,o)=>{
      calls.push(o.body)
      const output=[{type:'message',role:'assistant',content:[{type:'output_text',text:'请先查看文件'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
    }})
  assert.equal(calls.length,1)
  assert.match(calls[0],/待复核第二节/)
  assert.match(calls[0],/notes\.txt/)
  assert.match(calls[0],/先只读核对/)
  assert.ok(calls[0].includes(hash('RAW_PRIVATE_PATCH')))
  assert.doesNotMatch(calls[0],/RAW_PRIVATE/)
  assert.ok(!fs.existsSync(path.join(project,'notes.txt')))
})

test('a PDF outside the eight-text window still constrains file tools after a text-only handoff',t=>{
  const {store,chat}=setup(t)
  const pdfHash=hash('LIMITED'),src=chat.turns[0]
  src.media=[{name:'图样.pdf',pdfHash,pdfScope:'2'}]
  store.save(chat)
  for(let i=1;i<=9;i++){
    const latest=store.begin('正常消息'+i,[])
    latest.turns.at(-1).status='done'
    store.save(latest)
  }
  const selected=store.get(chat.id)
  assert.ok(excludedOnTransfer(selected).includes(pdfHash))
  const next=store.handoff('local',endpoint.model,endpoint)
  assert.equal(next.turns.length,8)
  assert.ok(next.pdfExclusions.includes(pdfHash))
  assert.doesNotMatch(JSON.stringify(next),/图样|RAW_PRIVATE|校正图表/)
})
