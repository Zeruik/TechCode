import test from 'node:test'
import assert from 'node:assert/strict'
import {openJournal} from './fixture-task-restart.mjs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {taskProbe} from '../src/mcp-task.mjs'

const version='2026-07-28',extension='io.modelcontextprotocol/tasks'
const discovery={capabilities:{extensions:{[extension]:{}}}}
const ack={resultType:'complete'}
const createdAt='2026-08-01T00:00:00Z'
const active={...ack,taskId:'probe-7',status:'working',createdAt,lastUpdatedAt:createdAt,ttlMs:5000,pollIntervalMs:50}
const task={...active,resultType:'task'}
const result={content:[{type:'text',text:'TEST_OUTPUT_NOT_LOGGED'}]}
const done={...active,status:'completed',result}
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'task-probe-'))
  let db,now=Date.parse(createdAt)
  const calls=[],replies=[]
  const env={operation:'test',binding:'server1/projectA/device1/grant2',version,discovery,
    clock:()=>now,authorize:()=>true,rpc(method,params){
      calls.push({method,params})
      assert.ok(replies.length,'Unexpected dispatch')
      return replies.shift()
    }}
  const open=(overrides={})=>{
    db?.close()
    db=openJournal(join(dir,'journal.sqlite'))
    return taskProbe({...env,journal:db,...overrides})
  }
  const crash=()=>spawnSync(process.execPath,[fileURLToPath(new URL('./fixture-task-restart.mjs',import.meta.url)),
    JSON.stringify({...env,now})],{cwd:dir,timeout:20000,windowsHide:true})
  t.after(()=>{db?.close();rmSync(dir,{recursive:true,force:true})})
  return {open,crash,calls,replies,advance:(ms=50)=>now+=ms,state:(id='test')=>db.get(id)}
}
const start=p=>p.start('synthetic',{data:'TEST_INPUT_NOT_LOGGED'})
test('negotiated task survives database reopen, input update is explicit, cancel needs terminal poll',async t=>{
  const f=fixture(t)
  const request={method:'elicitation/create',params:{mode:'form',message:'Continue?',requestedSchema:{type:'object',properties:{}}}}
  const pending={...active,status:'input_required',inputRequests:{q:request}}
  const answer={key:'q',request,response:{action:'decline'}}
  f.replies.push(task,pending,ack,pending,ack,{...active,status:'cancelled'})
  const p=f.open()
  assert.equal((await start(p)).taskId,'probe-7')
  assert.deepEqual(f.calls[0].params._meta,{'io.modelcontextprotocol/clientCapabilities':discovery.capabilities})
  const q=f.open()
  await start(q)
  await assert.rejects(q.get(),/early/)
  f.advance()
  await q.get()
  await assert.rejects(q.update({...answer,key:'obsolete'}),/outstanding/)
  await q.update(answer)
  assert.deepEqual(f.calls.at(-1).params,{taskId:'probe-7',inputResponses:{q:answer.response}})
  f.advance()
  await q.get()
  await assert.rejects(q.update(answer),/outstanding/)
  const r=await q.cancel()
  assert.equal(r.cancel,'acknowledged')
  assert.equal(r.status,'input_required')
  const restored=f.open()
  await assert.rejects(restored.cancel(),/already/)
  f.advance()
  assert.equal((await restored.get()).status,'cancelled')
  assert.deepEqual(f.calls.map(x=>x.method),['tools/call','tasks/get','tasks/update','tasks/get','tasks/cancel','tasks/get'])
  assert.doesNotMatch(JSON.stringify(f.state()),/NOT_LOGGED|Continue/)
})
test('late poll cannot undo cancellation intent, final completed receipt survives restart',async t=>{
  const f=fixture(t),p=f.open()
  let deliver
  f.replies.push(task,new Promise(resolve=>deliver=resolve),ack,done)
  await start(p)
  f.advance()
  const late=p.get()
  await p.cancel()
  deliver(active)
  await assert.rejects(late,/Stale/)
  const receipt=await p.get()
  assert.equal(receipt.status,'completed')
  assert.match(receipt.digest,/^[a-f0-9]{64}$/)
  assert.deepEqual(await start(f.open()),receipt)
  assert.doesNotMatch(JSON.stringify(f.state()),/NOT_LOGGED/)
  assert.equal(f.calls.length,4)
})
test('revocation while polling discards response, no implicit permission after restart',async t=>{
  const f=fixture(t)
  let allowed=true
  const p=f.open({authorize:()=>allowed})
  f.replies.push(task,done)
  await start(p)
  f.advance()
  const pending=p.get()
  allowed=false
  await assert.rejects(pending,/permission/)
  await assert.rejects(p.cancel(),/permission/)
  assert.equal(f.state().status,'working')
  await assert.rejects(f.open({binding:'server1/projectA/device1/grant3'}).get(),/scope/)
  f.advance(5000)
  await assert.rejects(f.open().get(),/expired/)
  assert.equal(f.calls.length,2)
})
test('lost initial receipt does not repeat action or accept a different operation payload',async t=>{
  const f=fixture(t),p=f.open()
  f.replies.push(Promise.reject(Error('offline')))
  await assert.rejects(start(p),/offline/)
  const q=f.open()
  assert.equal((await start(q)).status,'unknown')
  await assert.rejects(q.start('other',{}),/bound/)
  assert.equal(f.calls.length,1)
})
test('process exit after accepted cancellation leaves only a read-only reconciliation',async t=>{
  const f=fixture(t)
  f.replies.push(task,{...active,status:'cancelled'})
  await start(f.open())
  assert.equal(f.crash().status,73)
  const restored=f.open()
  assert.deepEqual(f.state('server'),{method:'tasks/cancel',params:{taskId:'probe-7'}})
  assert.equal((await start(restored)).cancel,'unknown')
  await assert.rejects(restored.cancel(),/already/)
  f.advance()
  assert.equal((await restored.get()).status,'cancelled')
  assert.deepEqual(f.calls.map(x=>x.method),['tools/call','tasks/get'])
})

test('connection loss after cancellation dispatch only allows reconciliation',async t=>{
  const f=fixture(t),p=f.open()
  f.replies.push(task)
  await start(p)
  f.replies.push(Promise.reject(Error('offline')),done)
  await assert.rejects(p.cancel(),/offline/)
  const reopened=f.open()
  assert.equal(f.state().cancel,'unknown')
  await assert.rejects(reopened.cancel(),/already/)
  f.advance()
  assert.equal((await reopened.get()).status,'completed')
  assert.deepEqual(f.calls.map(c=>c.method),['tools/call','tasks/cancel','tasks/get'])
})

test('legacy and no-extension servers use plain tools/call',async t=>{
  for(const opts of [{version:'2025-11-25'},{discovery:{capabilities:{}}}]){
    const f=fixture(t),p=f.open(opts)
    f.replies.push(opts.version?result:{...ack,...result})
    assert.equal((await start(p)).status,'completed')
    assert.equal(f.calls[0].params._meta,undefined)
    await assert.rejects(p.get(),/negotiated/)
  }
  const f=fixture(t)
  f.replies.push(task)
  await assert.rejects(start(f.open({discovery:{}})),/Unnegotiated/)
  const sync=fixture(t)
  sync.replies.push({...ack,...result})
  assert.equal((await start(sync.open())).status,'completed')
})
test('wrong task, tool failure and JSON-RPC failure remain distinct',async t=>{
  for(const [reply,status] of [[{...done,result:{...result,isError:true}},'tool_error'],
    [{...active,status:'failed',error:{code:-32603,message:'synthetic'}},'failed']]){
    const f=fixture(t),p=f.open()
    f.replies.push(task,{...done,taskId:'other'},reply)
    await start(p)
    f.advance()
    await assert.rejects(p.get(),/Invalid/)
    assert.equal((await p.get()).status,status)
  }
})
