import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {unzipSync,strFromU8} from 'fflate'
import {fileURLToPath} from 'node:url'
import {spawn,fork} from 'node:child_process'
import {join} from 'node:path'
import {host} from './fixture-plugin-host.mjs'
import {provider,label} from './fixture-plugin-service.mjs'
import {historyFor} from '../src/context.mjs'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'

const prompt='请用已经选择的 Atlas 插件执行 renderOne 一次，回复返回的编号。'
function local(t,f){
  const h=host(f.root)
  h.select(f.model.model,f.model)
  f.closeHost=h.close
  return h
}
const count=(f,method)=>f.calls.filter(x=>x===method).length
for(const mode of ['midway','after-write','lost','recycled','lost-after-write','expired-after-write']){
  test('restart both plugin service and host: '+mode,{timeout:60000},async t=>{
    const root=mkdtempSync(join(tmpdir(),'tc-dual-'))
    const f={root,port:0}
    const audit=()=>readFileSync(join(root,'events.ndjson'),'utf8').trim().split('\n').map(s=>JSON.parse(s).kind)
    let active
    async function stop(){
      if(active?.p.connected)active.p.disconnect()
      await active?.exit
    }
    t.after(async()=>{await stop();rmSync(root,{recursive:true,force:true,maxRetries:3})})
    async function start(scenario=mode){
      const p=fork(new URL('./fixture-plugin-durable.mjs',import.meta.url),[root,String(f.port),scenario],
        {windowsHide:true,execArgv:[],stdio:['ignore','ignore','inherit','ipc']})
      const exit=once(p,'exit')
      active={p,exit}
      const [port]=await Promise.race([once(p,'message'),exit.then(()=>{throw Error('service exited before ready')})])
      assert.ok(port>0&&(!f.port||port===f.port))
      f.port=port
      return {exit,pid:p.pid}
    }
    const first=await start()
    const interrupted=await child(f,'start')
    assert.equal((await first.exit)[0],73)
    assert.ok(interrupted.unknown&&interrupted.identified)
    const before=audit()
    assert.equal(before.filter(k=>k.startsWith('batch-')).length,mode.endsWith('after-write')?60:17)
    assert.equal((await child(f,'open')).operation,interrupted.operation)
    assert.deepEqual(audit(),before)
    const output=join(root,'project','report.docx')
    const saved=existsSync(output)?readFileSync(output):null
    const second=await start()
    if(mode==='expired-after-write'){
      assert.ok(saved?.length)
      const h=host(root)
      try{
        const marker=()=>h.conversation().turns[0].items.find(i=>i.id===interrupted.operation).mcpTask
        assert.ok(marker().expires>Date.now()&&!marker().cancel)
        await assert.rejects(h.check(),/不会重新执行/)
        assert.deepEqual(h.events,['get'])
        assert.equal(h.summary().operation,interrupted.operation)
        assert.equal(marker().lookupFailed,true)
      }finally{h.close()}
      const reopened=await child(f,'open')
      assert.equal(reopened.operation,interrupted.operation)
      assert.equal(reopened.lookupFailed,true)
      assert.ok(reopened.unknown&&!reopened.receipt&&!reopened.checked&&!reopened.cancel)
      assert.deepEqual(readFileSync(output),saved)
      assert.deepEqual(audit().slice(before.length),['server/discover','tools/list','tasks/get','handle-expired'])
    }else if(mode.startsWith('lost')||mode==='recycled'){
      const h=host(root)
      try{await assert.rejects(h.check(),/未重发原操作|不会重新执行/)}finally{h.close()}
      const reopened=await child(f,'open')
      assert.equal(reopened.unknown,true)
      assert.ok(!reopened.receipt&&!reopened.checked)
      assert.equal(existsSync(output),!!saved)
      if(saved){
        assert.deepEqual(readFileSync(output),saved)
        await stop()
        await start('restored')
      }
    }
    if(existsSync(output)&&mode!=='expired-after-write'){
      const original=saved??readFileSync(output)
      const result=await child(f,'get')
      assert.equal(result.operation,interrupted.operation)
      assert.deepEqual(result.approvals,['get'])
      assert.equal(result.response,label)
      assert.ok(result.checked&&!result.unknown)
      const again=await child(f,'open')
      assert.equal(again.receipt,result.receipt)
      assert.equal((await child(f,'continue')).latest,'done')
      assert.deepEqual(readFileSync(output),original)
      const xml=strFromU8(unzipSync(original)['word/document.xml'])
      assert.deepEqual([...xml.matchAll(/合成记录 (\d+)/g)].map(m=>Number(m[1])),Array.from({length:600},(_,i)=>i+1))
      assert.deepEqual(audit().filter(k=>k.startsWith('batch-')),Array.from({length:60},(_,i)=>'batch-'+i))
    }
    const events=audit()
    const total=k=>events.filter(x=>x===k).length
    assert.equal(total('tools/call'),1)
    assert.equal(total('tasks/get'),mode==='lost-after-write'?3:2)
    assert.equal(existsSync(output),!['lost','recycled'].includes(mode))
    assert.equal(total('attempt'),existsSync(output)?1:0)
    assert.equal(total('written'),total('attempt'))
    t.diagnostic(JSON.stringify({mode,first:first.pid,second:second.pid,calls:total('tools/call'),queries:total('tasks/get'),writes:total('written')}))
  })
}
function child(f,phase,crash=false){
  const script=fileURLToPath(new URL('./fixture-plugin-restart.mjs',import.meta.url))
  return new Promise((resolve,reject)=>{
    const p=spawn(process.execPath,[script,f.root,phase,String(f.port)],{windowsHide:true,stdio:['ignore','ignore','pipe'],timeout:120000})
    let diagnostic=''
    p.stderr.on('data',buf=>{diagnostic+=buf})
    p.on('error',reject)
    if(crash)f.onGet=()=>{
      f.record('host-interrupted')
      p.kill('SIGKILL')
    }
    p.on('close',(code,signal)=>{
      if(crash&&signal==='SIGKILL')return resolve()
      if(phase.startsWith('cut-')){
        if(code===73)return resolve()
        return reject(Error('snapshot crash point not reached '+code+' '+diagnostic))
      }
      if(code!==0||crash)return reject(Error('child code '+code+' signal '+signal+' '+diagnostic))
      resolve(JSON.parse(readFileSync(join(f.root,'runs.ndjson'),'utf8').trim().split('\n').at(-1)))
    })
  })
}

test('a dropped status connection can be reconciled in a new host without replaying tools/call',async t=>{
  const f=await provider(t)
  f.onGet=({res})=>res.destroy()
  const lost=await child(f,'start')
  assert.equal(lost.state,'working',JSON.stringify(lost))
  assert.equal(lost.requests,1)
  assert.equal(lost.unknown,true)
  assert.equal(lost.identified,true)
  assert.deepEqual(f.calls,['server/discover','tools/list','tools/call','tasks/get'])
  f.finish()
  f.onGet=null
  const reopened=await child(f,'open')
  assert.equal(reopened.unknown,true)
  assert.equal(reopened.operation,lost.operation)
  assert.equal(f.calls.length,4)
  const found=await child(f,'get')
  assert.equal(found.checked,true)
  assert.equal(found.unknown,false)
  assert.equal(found.response,label)
  assert.equal(found.status,'error')
  assert.match(found.receipt,/^[0-9a-f]{64}$/)
  assert.deepEqual(found.approvals,['get'])
  assert.equal(readFileSync(f.output,'utf8'),'synthetic receipt '+label+'\n')
  assert.deepEqual(f.calls.slice(4),['server/discover','tools/list','tasks/get'])
  assert.equal(f.writes,1)
  assert.equal(f.models.length,1)
  const next=await child(f,'continue')
  assert.equal(next.latest,'done',JSON.stringify(next))
  assert.equal(next.turns,2)
  assert.equal(f.models.length,2)
  const context=JSON.stringify(f.models[1].messages)
  assert.ok(context.includes(label)&&context.includes(found.receipt)&&context.includes(found.operation))
  assert.ok(!context.includes(f.task))
  assert.equal(count(f,'tools/call'),1)
  assert.deepEqual(f.errors,[])
})

test('an abrupt host exit with a write in progress never replays the action after restart',async t=>{
  const f=await provider(t)
  f.onStart=({reply,state})=>{f.finish();reply({...state(),resultType:'task'})}
  await child(f,'start',true)
  assert.equal(f.events().at(-1).kind,'host-interrupted')
  f.onGet=null
  const after=await child(f,'get')
  assert.equal(after.status,'stopped')
  assert.equal(after.response,label)
  assert.equal(after.checked,true)
  assert.equal(after.unknown,false)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,1)
  assert.deepEqual(f.errors,[])
})

test('missing initial task receipt and missing read status do not turn into a second action',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onStart=({res})=>{f.finish();res.destroy()}
  await h.launch(prompt)
  const lost=h.summary()
  assert.equal(lost.unknown,true,JSON.stringify(lost))
  assert.equal(lost.identified,false)
  await assert.rejects(h.check(),/原任务编号/)
  assert.throws(()=>h.store.begin('继续',[]),/待核对/)
  assert.equal(f.models.length,1)
  assert.equal(f.writes,1)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(count(f,'tasks/get'),0)
  assert.deepEqual(f.errors,[])
})

for(const partial of [false,true])test('failed watch remains unconfirmed after returning from a different workspace, partial='+partial,async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  const first=h.summary(),id=h.conversation().id
  const other=mkdtempSync(join(f.root,'other-'))
  // Returning to the same conversation does not revive the previous view.
  f.onGet=({res})=>{
    h.store.project(other)
    h.store.open(id)
    res.destroy()
  }
  await assert.rejects(h.check('watch',{waitId:randomUUID()}))
  assert.ok(!h.summary().lookupFailed&&!h.summary().checked)
  assert.equal(h.summary().operation,first.operation)
  let reads=0
  f.onGet=({res,reply,state})=>{
    reads++
    if(partial&&reads===1)return reply(state())
    res.destroy()
  }
  await assert.rejects(h.check('watch',{waitId:randomUUID()}),/不会重新执行/)
  assert.equal(reads,partial?2:1)
  const calls=f.calls.length
  h.store.project(other)
  assert.equal(h.store.prefs.chat,null)
  h.store.open(id)
  assert.equal(f.calls.length,calls)
  const returned=h.summary()
  assert.equal(returned.operation,first.operation)
  assert.ok(returned.unknown&&!returned.checked)
  assert.equal(returned.lookupFailed,true,'show failed lookup instead of the old working state')
  assert.equal(f.writes,0)
  h.close()
  const reopened=host(f.root)
  f.closeHost=reopened.close
  assert.equal(reopened.summary().lookupFailed,true)
  assert.equal(reopened.summary().operation,first.operation)
  assert.equal(f.calls.length,calls)
  f.finish()
  f.onGet=null
  await reopened.check()
  const result=reopened.summary()
  assert.equal(result.operation,first.operation)
  assert.ok(result.checked&&!result.lookupFailed&&!result.unknown)
  assert.equal(result.response,label)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,1)
  assert.deepEqual([...h.events,...reopened.events],['watch','watch','get'])
})

test('a confirmed readback clears the previous lookup failure without resubmitting',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  const operation=h.summary().operation
  await assert.rejects(h.check(),/不会重新执行/)
  assert.equal(h.summary().lookupFailed,true)
  f.finish()
  f.onGet=null
  await h.check()
  const result=h.summary()
  assert.equal(result.operation,operation)
  assert.ok(result.checked&&!result.lookupFailed&&!result.unknown)
  assert.equal(result.response,label)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,1)
})

test('an invalid-params error from a poll is not a reason to replay the tool',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({reject})=>reject(-32602)
  await h.launch(prompt)
  assert.equal(h.summary().unknown,true)
  assert.equal(f.models.length,1)
  assert.equal(count(f,'tools/call'),1)
  f.onGet=({reply,state})=>reply({...state(),taskId:'different'})
  await assert.rejects(h.check())
  assert.equal(h.summary().state,'working')
  assert.equal(count(f,'tools/call'),1)
  assert.deepEqual(f.errors,[])
})

test('the actual task can require a user response, be cancelled and return a later definitive state',async t=>{
  const f=await provider(t),h=local(t,f)
  f.sse=true
  f.onStart=({reply,question})=>reply({...question(),resultType:'task'})
  f.onGet=({reply,question})=>reply(question())
  await h.launch(prompt)
  assert.equal(h.summary().state,'input_required',JSON.stringify(h.summary()))
  const before=f.calls.length
  await h.check('answer',{confirm:async()=>false})
  assert.equal(f.calls.length,before)
  await h.check('answer',{answer:async({field})=>{assert.equal(field,'short');return false}})
  assert.equal(h.summary().update,'acknowledged')
  assert.equal(h.summary().state,'input_required')
  assert.deepEqual(f.inputs,[{compact:{action:'accept',content:{short:false}}}])
  await assert.rejects(h.check('answer'))
  assert.equal(count(f,'tasks/update'),1)
  await h.check('cancel')
  assert.equal(h.summary().cancel,'acknowledged')
  assert.equal(h.summary().unknown,true)
  await assert.rejects(h.check('cancel'))
  f.onGet=({reply,state})=>reply({...state(),status:'cancelled'})
  await h.check('get')
  assert.equal(h.summary().checked,true)
  assert.equal(h.summary().state,'cancelled')
  await assert.rejects(h.check('cancel'))
  assert.equal(count(f,'tasks/cancel'),1)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,0)
  assert.deepEqual(f.errors,[])
})

for(const outcome of ['cancelled','failed','completed']){
  test('cancellation survives restart and later '+outcome+' without replay',async t=>{
    const f=await provider(t)
    const part=join(f.root,'project','partial.txt')
    f.onStart=({reply,state})=>{
      writeFileSync(part,'first batch',{flag:'wx'})
      reply({...state(),resultType:'task'})
    }
    f.onGet=({res})=>res.destroy()
    const start=await child(f,'start')
    f.onGet=null
    const pending=await child(f,'cancel')
    assert.equal(pending.cancel,'acknowledged')
    assert.equal(pending.unknown,true)
    const before=f.calls.slice()
    assert.equal((await child(f,'open')).cancel,'acknowledged')
    assert.deepEqual(f.calls,before)
    if(outcome==='completed')f.finish()
    else f.onGet=({reply,state})=>reply({...state(),status:outcome,
      ...(outcome==='failed'?{error:{code:1,message:'synthetic failure'}}:{})})
    const result=await child(f,'get')
    assert.equal(result.operation,start.operation)
    assert.equal(result.state,outcome)
    assert.equal(result.checked,true)
    assert.equal(result.cancel,'acknowledged')
    const seen=f.calls.slice()
    const h=host(f.root)
    try{
      assert.equal(h.summary().state,outcome)
      assert.equal(h.summary().cancel,'acknowledged')
      await assert.rejects(h.check('cancel'))
      await assert.rejects(h.check('get'))
    }finally{h.close()}
    assert.deepEqual(f.calls,seen)
    assert.equal(readFileSync(part,'utf8'),'first batch')
    assert.equal(count(f,'tools/call'),1)
    assert.equal(count(f,'tasks/cancel'),1)
    assert.equal(f.models.length,1)
    assert.equal(f.writes,outcome==='completed'?1:0)
  })
}

test('expiry after requesting cancellation keeps the decision and ignores a late result',async t=>{
  const f=await provider(t)
  f.onGet=({res})=>res.destroy()
  await child(f,'start')
  f.onGet=null
  const pending=await child(f,'cancel')
  assert.equal(pending.cancel,'acknowledged')
  const before=f.calls.slice()
  const expired=Date.parse(f.created)+600001
  t.mock.method(Date,'now',()=>expired)
  f.finish()
  const h=host(f.root)
  try{
    await assert.rejects(h.check(),/过期/)
    const mark=h.summary()
    assert.equal(mark.cancel,'acknowledged')
    assert.ok(mark.unknown&&!mark.checked&&!mark.receipt)
    assert.deepEqual(f.calls,before)
    assert.equal(f.writes,1)
  }finally{h.close()}
})

test('cancellation lost after the side effect can only be followed by a readback',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  f.onCancel=({res})=>{f.finish();res.destroy()}
  await h.launch(prompt)
  f.onGet=null
  await assert.rejects(h.check('cancel'))
  assert.equal(h.summary().cancel,'unknown')
  await assert.rejects(h.check('cancel'))
  await h.check()
  assert.equal(h.summary().state,'completed')
  assert.equal(h.summary().response,label)
  assert.equal(count(f,'tasks/cancel'),1)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,1)
  assert.deepEqual(f.errors,[])
})

test('no recovery with a different model, a stale view, an untrusted extension or a changed tool',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  const {models,extTrust}=h.store.prefs
  const before=f.calls.length
  h.store.change({models:{local:'other'}})
  await assert.rejects(h.check())
  h.store.change({models,extTrust:[]})
  await assert.rejects(h.check())
  h.store.change({extTrust})
  await assert.rejects(h.check('get',{confirm:async()=>{
    h.store.change({mode:'read'})
    h.store.change({mode:'review'})
    return true
  }}))
  await assert.rejects(h.check('get',{permitted:()=>false}))
  assert.equal(f.calls.length,before)
  f.description='changed tool schema'
  await assert.rejects(h.check())
  assert.equal(count(f,'tasks/get'),1)
  delete f.description
  f.noTasks=true
  await assert.rejects(h.check())
  assert.equal(count(f,'tasks/get'),1)
  f.noTasks=false
  f.onGet=({reply,done})=>{
    h.store.change({extTrust:[]})
    reply(done())
  }
  await assert.rejects(h.check())
  assert.equal(h.summary().unknown,true)
  assert.ok(!JSON.stringify(h.conversation()).includes(label))
  assert.equal(count(f,'tools/call'),1)
  assert.deepEqual(f.errors,[])
})

test('two clients cannot confirm the same action concurrently or read a task past expiry',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  let conflict
  const before=count(f,'tasks/get')
  await h.check('get',{confirm:async()=>{
    conflict=await h.check('cancel').catch(()=>true)
    f.onGet=({reply,state})=>reply({...state(),ttlMs:0})
    return true
  }})
  assert.equal(conflict,true)
  assert.equal(count(f,'tasks/cancel'),0)
  await assert.rejects(h.check(),/过期/)
  await assert.rejects(h.check('cancel'),/过期/)
  assert.equal(count(f,'tasks/get'),before+1)
  assert.equal(count(f,'tools/call'),1)
  assert.deepEqual(f.errors,[])
})

test('a live task completes over the negotiated path, without an extra user prompt',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({reply,done})=>{f.finish();reply(done())}
  const chat=await h.launch(prompt)
  assert.equal(chat.turns[0].status,'done',JSON.stringify(h.summary()))
  assert.equal(h.summary().state,'completed')
  assert.equal(h.summary().requests,1)
  assert.equal(f.models.length,2)
  assert.equal(f.writes,1)
  assert.deepEqual(f.calls,['server/discover','tools/list','tools/call','tasks/get'])
  assert.ok(!JSON.stringify(chat).includes(f.task))
  assert.ok(!JSON.stringify(f.models).includes(f.task))
  assert.deepEqual(f.errors,[])
})

test('stdio process loss restores a durable job using a new process and never runs the tool again',async t=>{
  const f=await provider(t)
  const path=name=>join(f.root,'project',name)
  writeFileSync(path('.isolated-stdio-case'),'')
  const script=fileURLToPath(new URL('./fixture-plugin-pipe.mjs',import.meta.url))
  writeFileSync(path('.mcp.json'),JSON.stringify({mcpServers:{Atlas:{command:process.execPath,args:[script]}}}))
  const h=local(t,f)
  await h.launch(prompt)
  assert.equal(h.summary().state,'working',JSON.stringify(h.summary()))
  await h.check()
  const entries=readFileSync(path('pipe-events.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
  assert.deepEqual(entries.map(x=>x.method),['server/discover','tools/list','tools/call','write','tasks/get',
    'server/discover','tools/list','tasks/get'])
  assert.notEqual(entries[0].generation,entries.at(-1).generation)
  assert.equal(h.summary().response,'SINGLE-WRITE-42')
  assert.equal(h.summary().state,'completed')
  assert.equal(h.summary().turns,1)
})

test('a stopped wait keeps the two queued messages intact, never infers cancellation or consumes a queued draft',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>{
    const chat=h.conversation()
    for(const text of ['first draft','second draft'])
      h.scheduler.follow(chat.id,chat.turns.at(-1).id,'queue',text)
    h.scheduler.stop(chat.id)
    res.destroy()
  }
  await h.launch(prompt)
  const a=h.conversation(),turn=a.turns.at(-1)
  assert.equal(a.paused,true)
  assert.equal(turn.status,'stopped')
  assert.equal(turn.runNeedsReview,true)
  assert.deepEqual(a.followups.map(m=>m.text),['first draft','second draft'])
  assert.equal(count(f,'tasks/cancel'),0)
  f.onGet=null
  f.finish()
  await h.check()
  const restored=h.conversation()
  assert.equal(restored.turns.length,1)
  assert.equal(restored.paused,true)
  assert.equal(restored.turns.at(-1).pluginReconciled,true)
  assert.deepEqual(restored.followups,a.followups)
  assert.throws(()=>h.store.retryInput(a.id,turn.id),/避免重复调用/)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,1)
})

test('a checked receipt survives forced compression but never supplies an automatic grant',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt+'\n合成参考资料\n'+'项目样本，保留测试顺序。'.repeat(110))
  f.onGet=null
  f.finish()
  await h.check()
  const restored=h.conversation(),row=h.summary()
  const {compression}=historyFor([...restored.turns,{items:[]}],{size:4096},100,true,true)
  assert.ok(compression.count>0)
  assert.ok(!JSON.stringify(compression).includes(f.task))
  restored.compression=compression
  h.store.save(restored)
  await h.launch('继续，只回复编号。',false)
  const input=JSON.stringify(f.models.at(-1).messages)
  assert.ok(input.includes(label)&&input.includes(row.receipt)&&input.includes(row.operation))
  assert.ok(!input.includes(f.task))
  assert.equal(f.models.at(-1).tools.some(t=>t.function.name.includes('__renderOne')),false)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(h.asks.length,1)
})

test('on revocation a checked receipt is still visible locally but absent from the next model input',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  f.onGet=null
  f.finish()
  await h.check()
  const {receipt,operation}=h.summary()
  h.store.change({extTrust:[]})
  await h.launch('继续，只回复编号。',false)
  assert.equal(f.models.length,2)
  const input=JSON.stringify(f.models.at(-1).messages)
  for(const marker of [f.task,label,operation,receipt])assert.ok(!input.includes(marker))
  assert.equal(h.summary().response,label)
  assert.equal(count(f,'tools/call'),1)
})

test('expired tickets are discarded on journal access but cannot become fresh actions',async t=>{
  const f=await provider(t),h=local(t,f)
  f.ttl=0
  await h.launch(prompt)
  await assert.rejects(h.check(),/过期/)
  const file=join(h.store.dir(h.conversation().id),'plugin-tasks.sqlite')
  const db=new DatabaseSync(file,{readOnly:true})
  try{
    const entry=db.prepare('SELECT ticket,state FROM receipts').get()
    const data=JSON.parse(entry.state)
    assert.equal(entry.ticket,null)
    assert.equal(data.taskId,undefined)
    assert.ok(data.fingerprint&&data.owner)
    assert.ok(!entry.state.includes(f.task)&&!entry.state.includes(prompt))
  }finally{db.close()}
  assert.equal(h.summary().unknown,true)
  assert.equal(f.calls.length,3)
})

test('unsupported journal versions block reconciliation without modifying the plugin or transcript',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  const file=join(h.store.dir(h.conversation().id),'plugin-tasks.sqlite')
  const db=new DatabaseSync(file)
  db.exec('PRAGMA user_version=77')
  db.close()
  const before=readFileSync(file),previous=h.summary()
  await assert.rejects(h.check(),/记录不可用/)
  assert.deepEqual(readFileSync(file),before)
  assert.deepEqual(h.summary(),previous)
  assert.equal(f.calls.length,4)
})

test('cancellation first checks task identity and cannot cancel an already finished or reused task',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  f.onGet=({reply,state})=>reply({...state(),createdAt:new Date(Date.parse(f.created)-5000).toISOString()})
  await assert.rejects(h.check('cancel'))
  assert.equal(count(f,'tasks/cancel'),0)
  f.finish()
  f.onGet=null
  await h.check('cancel')
  assert.equal(h.summary().state,'completed')
  assert.equal(count(f,'tasks/cancel'),0)
  assert.equal(count(f,'tools/call'),1)
})

test('a model proposing identical arguments in a different order on continue is stopped before approval',async t=>{
  const f=await provider(t),h=local(t,f)
  f.schema={type:'object',properties:{batch:{type:'integer'},format:{type:'string'}}}
  f.args={batch:1,format:'text'}
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  f.finish()
  f.onGet=null
  await h.check()
  f.args={format:'text',batch:1}
  f.forceCall=true
  const c=await h.launch('继续完成上一轮工作，不重复已有成果。')
  assert.equal(c.turns.at(-1).status,'error')
  assert.match(c.turns.at(-1).error,/相同或待核对/)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(h.asks.length,1)
  assert.equal(f.writes,1)
})

test('4K Ollama single invocation needs one real receipt, ignores false claims and rejects multiple proposed calls',async t=>{
  for(const behavior of ['ok','no call','two calls']){
    const f=await provider(t),h=host(f.root,{effort:'none'})
    f.closeHost=h.close
    h.select('local:tiny',{kind:'ollama',model:'local:tiny',url:'http://127.0.0.1:'+f.port,context:4096})
    f.onGet=({reply,done})=>{f.finish();reply(done())}
    f.onChat=msg=>{
      if(f.models.length>1)return {role:'assistant',content:label}
      const call={function:{name:msg.tools?.[0]?.function?.name,arguments:{}}}
      return behavior==='no call'?{role:'assistant',content:'已经完成 ABC-FAKE'}:
        {role:'assistant',content:'',tool_calls:behavior==='two calls'?[call,call]:[call]}
    }
    const chat=await h.launch('请调用已选本地插件 Atlas 的工具 renderOne，生成测试记录。仅调用一次。')
    assert.equal(f.models[0]?.tools?.length,1,JSON.stringify(h.summary()))
    assert.match(f.models[0].tools[0].function.name,/__renderOne$/)
    assert.equal(f.models[0].options.num_ctx,4096)
    assert.equal(h.summary().status,behavior==='ok'?'done':'error',JSON.stringify(h.summary()))
    assert.equal(f.writes,behavior==='ok'?1:0)
    assert.equal(h.asks.length,f.writes)
    assert.ok(!JSON.stringify(chat.turns[0].items).includes('ABC-FAKE'))
    assert.equal(f.models[1]?.tools?.length||0,0)
  }
})


test('local lookup after ticket commit only restores the card until the user requests a connection',async t=>{
  const f=await provider(t)
  f.onStart=({reply,state})=>{f.finish();reply({...state(),resultType:'task'})}
  await child(f,'cut-working')
  const original=f.calls.slice()
  const h=host(f.root)
  f.closeHost=h.close
  assert.equal(h.summary().identified,false)
  await h.check('local')
  assert.equal(h.summary().identified,true)
  assert.equal(h.summary().unknown,true)
  assert.equal(h.summary().checked,false)
  assert.ok(!JSON.stringify(h.conversation()).includes('server-id-'))
  await assert.rejects(h.check('local'))
  assert.deepEqual(h.events,[])
  let decisions=0
  assert.equal(await h.check('get',{confirm:async()=>{decisions++;return false}}),false)
  assert.equal(decisions,1)
  assert.equal(h.summary().identified,true)
  assert.equal(h.summary().unknown,true)
  assert.deepEqual(f.calls,original)
  const found=await child(f,'get')
  assert.equal(found.response,label)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,1)
})

test('crash after either ticket or final digest is durable but before the chat snapshot can recover without a new action',async t=>{
  for(const cut of ['working','completed']){
    const f=await provider(t)
    f.onStart=({reply,state})=>{f.finish();reply({...state(),resultType:'task'})}
    await child(f,'cut-'+cut)
    const original=f.calls.slice()
    const open=await child(f,'open')
    assert.equal(open.status,'stopped')
    assert.equal(open.unknown,true)
    assert.deepEqual(f.calls,original)
    const found=await child(f,'get')
    assert.equal(found.operation,open.operation)
    assert.equal(found.checked,true)
    assert.equal(found.response,label)
    assert.equal(found.unknown,false)
    assert.equal(found.status,'stopped')
    assert.deepEqual(f.calls.slice(original.length),['server/discover','tools/list','tasks/get'])
    assert.equal(f.writes,1)
    assert.equal(count(f,'tools/call'),1)
    assert.equal(f.models.length,1)
    assert.deepEqual(f.errors,[])
  }
})

test('a changed remote result after journal commit cannot replace the original receipt or restart work',async t=>{
  const f=await provider(t)
  f.onGet=({reply,done})=>{f.finish();reply(done())}
  await child(f,'cut-completed')
  const h=host(f.root)
  f.closeHost=h.close
  f.onGet=({reply,done})=>reply({...done(),result:{content:[{type:'text',text:'different-result'}]}})
  await assert.rejects(h.check(),/未核对到/)
  assert.equal(h.summary().unknown,true)
  assert.ok(!JSON.stringify(h.conversation()).includes('different-result'))
  f.onGet=null
  await h.check()
  assert.equal(h.summary().checked,true)
  assert.equal(h.summary().response,label)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,1)
})

test('disconnect before the ticket, then fresh host: no lookup by a guessed ID and no replay',async t=>{
  const f=await provider(t)
  f.onStart=({res})=>{f.finish();res.destroy()}
  const first=await child(f,'start')
  const h=host(f.root)
  f.closeHost=h.close
  assert.equal(h.summary().operation,first.operation)
  const methods=f.calls.slice()
  await assert.rejects(h.check('local'),/原任务编号/)
  await assert.rejects(h.check(),/原任务编号/)
  assert.equal(h.summary().unknown,true)
  assert.equal(h.summary().identified,false)
  assert.throws(()=>h.store.begin('继续',[]),/待核对/)
  assert.equal(f.writes,1)
  assert.equal(count(f,'tools/call'),1)
  assert.deepEqual(f.calls,methods)
  assert.deepEqual(h.events,[])
})


test('model transport drops after a successful tool receipt: retain proof and prevent destructive turn retry',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({reply,done})=>{f.finish();reply(done())}
  f.dropAfterTool=true
  const chat=await h.launch(prompt)
  assert.equal(h.summary().state,'completed')
  assert.equal(h.summary().status,'error')
  assert.throws(()=>h.store.retryInput(chat.id,chat.turns[0].id),/插件结果/)
  f.dropAfterTool=false
  await h.launch('继续，只给出已经取回的编号。',false)
  const input=JSON.stringify(f.models.at(-1).messages)
  assert.ok(input.includes(h.summary().receipt)&&input.includes(label))
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,1)
})

test('two continuation turns cannot lose the replay fence or inherit execution approval',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  f.finish()
  f.onGet=null
  await h.check()
  f.forceCall=true
  for(const text of ['继续，只需前一轮结果。','接着做，不要再发起同一插件任务。']){
    await h.launch(text)
    assert.equal(h.summary().latest,'error')
    assert.equal(h.asks.length,1)
    assert.equal(count(f,'tools/call'),1)
  }
  f.forceCall=false
  await h.launch('继续，回复已核实的编号。',false)
  const input=JSON.stringify(f.models.at(-1).messages)
  assert.ok(input.includes(label)&&input.includes(h.summary().receipt))
  assert.ok(!input.includes(f.task))
  assert.equal(f.writes,1)
  assert.deepEqual(f.errors,[])
})


test('100 simultaneous cancellation requests yield one confirmation and one wire request',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  f.onGet=null
  const ack=await Promise.allSettled(Array.from({length:100},()=>h.check('cancel')))
  assert.equal(ack.filter(r=>r.status==='fulfilled').length,1)
  assert.deepEqual(h.events,['cancel'])
  assert.equal(count(f,'tasks/cancel'),1)
  assert.equal(h.summary().unknown,true)
  f.onGet=({reply,state})=>reply({...state(),status:'cancelled'})
  await h.check()
  assert.equal(h.summary().state,'cancelled')
  assert.equal(h.summary().checked,true)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,0)
})

test('configuration removed while a plugin question is on screen invalidates the reply',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onStart=({reply,question})=>reply({...question(),resultType:'task'})
  f.onGet=({reply,question})=>reply(question())
  await h.launch(prompt)
  let shown=false
  await assert.rejects(h.check('answer',{answer:async()=>{
    shown=true
    writeFileSync(join(f.root,'project','.mcp.json'),JSON.stringify({mcpServers:{}}))
    return true
  }}))
  assert.equal(shown,true)
  assert.equal(count(f,'tasks/update'),0)
  assert.equal(count(f,'tasks/cancel'),0)
  assert.equal(h.summary().unknown,true)
  assert.equal(f.writes,0)
})

test('submillisecond difference in creation timestamp rejects cancellation of a recycled task id',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onStart=({reply,state})=>{
    f.created=f.created.replace(/Z$/, '001Z')
    reply({...state(),lastUpdatedAt:f.created,resultType:'task'})
  }
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  assert.equal(h.summary().state,'working')
  f.onGet=({reply,state})=>reply({...state(),createdAt:f.created.replace(/001Z$/,'002Z')})
  await assert.rejects(h.check('cancel'))
  assert.equal(count(f,'tasks/cancel'),0)
  assert.equal(h.summary().unknown,true)
  assert.equal(count(f,'tools/call'),1)
})


test('one consent watches a pending task through final readback, with no implicit cancellation or replay',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  let reads=0
  f.onGet=({reply,state,done})=>{
    if(++reads===1)return reply(state())
    f.finish();reply(done())
  }
  await h.check('watch',{waitId:randomUUID()})
  assert.deepEqual(h.events,['watch'])
  assert.equal(h.summary().checked,true)
  assert.equal(h.summary().response,label)
  assert.equal(reads,2)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(count(f,'tasks/cancel'),0)
  assert.equal(f.writes,1)
})

test('stopping a wait interrupts a pending read, does not cancel the job and cannot stop a later wait',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  const old=randomUUID(),next=randomUUID()
  let arrived
  const reading=new Promise(resolve=>{arrived=resolve})
  f.onGet=()=>arrived()
  const waiting=h.check('watch',{waitId:old})
  await reading
  assert.equal(await h.check('stopWaiting',{waitId:next}),false)
  assert.equal(await h.check('stopWaiting',{waitId:old}),true)
  await waiting
  assert.equal(h.summary().unknown,true)
  assert.ok(!h.summary().lookupFailed,'stopping a wait is not a failed lookup')
  f.onGet=async({reply,done})=>{
    f.late=await h.check('stopWaiting',{waitId:old})
    f.finish()
    reply(done())
  }
  await h.check('watch',{waitId:next})
  assert.equal(f.late,false)
  assert.equal(h.summary().checked,true)
  assert.equal(count(f,'tasks/cancel'),0)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(f.writes,1)
})

test('watching stops at a question without selecting an answer and cannot continue after a scope switch',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  f.onGet=({reply,question})=>reply(question())
  const opts={waitId:randomUUID(),answer:async()=>{throw Error('unexpected prompt')}}
  await h.check('watch',opts)
  assert.equal(h.summary().state,'input_required')
  f.onGet=({reply,state})=>{
    reply(state())
    h.store.change({mode:'read'})
    h.store.change({mode:'review'})
  }
  await assert.rejects(h.check('watch',{waitId:randomUUID()}))
  assert.equal(h.summary().unknown,true)
  assert.equal(count(f,'tasks/get'),3)
  assert.equal(count(f,'tasks/update'),0)
  assert.equal(count(f,'tasks/cancel'),0)
  assert.equal(count(f,'tools/call'),1)
})


test('invalid mapped arguments are rejected locally before approval, without an unknown action',async t=>{
  const f=await provider(t),h=local(t,f)
  f.schema={type:'object',properties:{edition:{type:'integer','x-mcp-header':'edition'}}}
  f.args={edition:'not-a-number'}
  await h.launch(prompt)
  const mark=h.summary()
  assert.equal(mark.status,'error')
  assert.equal(count(f,'tools/call'),0)
  assert.equal(mark.unknown,false)
  assert.equal(mark.operation,undefined)
  assert.equal(mark.requests,0)
  assert.match(mark.error,/插件参数/)
})


test('on reopening discard expired server ids without reconnecting, even when the user never checks again',async t=>{
  const f=await provider(t),h=local(t,f)
  f.ttl=0
  await h.launch(prompt)
  const file=join(h.store.dir(h.conversation().id),'plugin-tasks.sqlite')
  h.close()
  const calls=[...f.calls]
  const reopened=host(f.root)
  f.closeHost=reopened.close
  const db=new DatabaseSync(file,{readOnly:true})
  try{
    const entry=db.prepare('SELECT ticket,state FROM receipts').get()
    assert.equal(entry.ticket,null)
    assert.equal(JSON.parse(entry.state).taskId,undefined)
    assert.ok(JSON.parse(entry.state).fingerprint)
    assert.ok(!entry.state.includes(f.task))
  }finally{db.close()}
  assert.equal(reopened.summary().unknown,true)
  assert.deepEqual(f.calls,calls)
  await assert.rejects(reopened.check(),/过期/)
  assert.deepEqual(f.calls,calls)
})

for(const stage of ['journal','snapshot']){
  test('a local '+stage+' failure before dispatch cannot be reported as an unconfirmed external action',async t=>{
    const f=await provider(t),h=local(t,f)
    const save=h.store.save.bind(h.store)
    let blocked=false
    h.store.save=chat=>{
      const item=chat.turns[0].items.find(i=>i.tool?.startsWith('mcp__'))
      if(item&&!blocked){
        if(stage==='journal'){
          const db=new DatabaseSync(join(h.store.dir(chat.id),'plugin-tasks.sqlite'))
          try{db.exec('PRAGMA user_version=77')}finally{db.close()}
          blocked=true
        }else if(item.mcpTask?.status==='unknown'){
          blocked=true
          throw Object.assign(Error('synthetic storage failure'),{code:'ENOSPC'})
        }
      }
      return save(chat)
    }
    await h.launch(prompt)
    assert.ok(blocked)
    assert.equal(count(f,'tools/call'),0)
    assert.equal(f.writes,0)
    const summary=h.summary()
    assert.equal(summary.status,'error')
    assert.equal(summary.unknown,false)
    assert.equal(summary.operation,undefined)
    assert.match(summary.error,/未发出/)
  })
}

test('a model repeating a completed asynchronous call in the same turn cannot ask for another grant',async t=>{
  const f=await provider(t),h=local(t,f)
  f.forceCall=true
  f.onGet=({reply,done})=>{f.finish();reply(done())}
  await h.launch(prompt)
  assert.equal(f.writes,1)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(h.asks.length,1)
  assert.equal(h.summary().checked,true)
  assert.match(h.summary().error,/相同操作/)
})

test('removing an active service before the first automatic poll stops further requests',async t=>{
  const f=await provider(t),h=local(t,f)
  f.onStart=({reply,state})=>{
    reply({...state(),resultType:'task'})
    writeFileSync(join(f.root,'project','.mcp.json'),JSON.stringify({mcpServers:{}}))
  }
  f.onGet=({res})=>res.destroy()
  await h.launch(prompt)
  assert.equal(h.summary().unknown,true)
  assert.equal(count(f,'tools/call'),1)
  assert.equal(count(f,'tasks/get'),0)
})
