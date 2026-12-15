import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Computer,stopKey} from '../src/desktop.mjs'
import {runAgent} from '../src/framework.mjs'

// Only the native window boundary and local inference endpoint are fixtures.
// Exercise the actual framework, tool checks, approval path and lease lifecycle.
async function fixture(t,{guide=false,multi=false,auto=false,initial=false,snapshot}={}){
  const requests=[],ops=[],events=[],approvals=[],keys=new Map()
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'tc-direct-'))
  t.after(()=>fs.rmdirSync(project))
  const model='local/fixture'
  const server=createServer((req,res)=>{
    req.resume()
    requests.push(req.url)
    res.setHeader('content-type','application/json')
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:model,max_model_len:64000}]}))
    if(req.url==='/v1/chat/completions')return res.end(JSON.stringify({
      choices:[{message:{content:'普通模型路径'},finish_reason:'stop'}]}))
    res.writeHead(404);res.end()
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();server.closeAllConnections()})
  let ref=0,checked=initial
  const helper={stop(){},async run(cmd){
    if(cmd.op==='list')return ['a','b'].map(id=>({id,app:'Demo',label:'Sample'}))
    if(cmd.op==='arm')return true
    ops.push(cmd)
    if(cmd.op==='indicate')return {indicated:true}
    if(cmd.op==='activate')checked=!checked
    const controls=[
      {role:'button',name:'继续',enabled:true,ref:++ref},
      {role:'checkbox',name:'同步',enabled:true,checked,ref:++ref}
    ]
    return {foreground:true,controls,...snapshot?.(cmd,controls)}
  }}
  const computer=new Computer({register:(k,fn)=>{keys.set(k,fn);return true},unregister:k=>keys.delete(k)},
    ()=>{},()=>{},()=>helper)
  t.after(()=>computer.stop())
  const scope={project,chat:null,provider:'local',model,mode:'review',access:'full'}
  await computer.list()
  await computer.select({id:'a',guide,ids:multi?['a','b']:['a'],auto},scope,()=>true,false)
  computer.attach(computer.verify(computer.state().computerActive.token,scope),{id:'chat',turns:[{id:'turn'}]})
  const run=(prompt,options={})=>runAgent({
    ...scope,prompt,computer,controller:new AbortController(),chatId:'chat',id:'turn',
    localService:{kind:'compatible',url:'http://127.0.0.1:'+server.address().port+'/v1',model},
    window:{size:64000},emit:e=>events.push(e),allowFull:()=>true,
    ask:async q=>{approvals.push(q);return true},...options
  })
  return {run,requests,ops,events,approvals,keys,computer,stop:()=>keys.get(stopKey)(),
    text:()=>events.filter(e=>e.type==='text').map(e=>e.delta).join('')}
}

test('guide mode can locate but never activate even the explicit shortcut',async t=>{
  const f=await fixture(t,{guide:true})
  assert.equal(f.keys.has('Escape'),false)
  assert.ok(f.keys.has(stopKey))
  assert.equal(f.computer.state().computerActive.guide,true)
  await f.run('点击「继续」')
  assert.deepEqual(f.ops.map(c=>c.op),['inspect','indicate'])
  assert.equal(f.ops[1].ref,1)
  assert.equal(f.approvals.length,1)
  assert.equal(f.requests.length,0)
  assert.match(f.text(),/由你点击/)
})

test('ambiguous or unconfirmed native highlights are not reported as actions',async t=>{
  const f=await fixture(t,{guide:true,snapshot:(_,controls)=>({controls:[...controls,{...controls[0],ref:200}]})})
  await assert.rejects(f.run('指一下「继续」'),/无法唯一/)
  assert.deepEqual(f.ops.map(c=>c.op),['inspect'])
  assert(!f.text())
})

test('single explicit click stays on device and uses the actual reference and both approvals',async t=>{
  const f=await fixture(t)
  await f.run('请点击「继续」！')
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.ops,[{op:'inspect'},{op:'activate',ref:1}])
  assert.deepEqual(f.approvals.map(q=>q.tool),['Computer','Computer'])
  assert.deepEqual(f.events.filter(e=>e.type==='toolResult').map(e=>e.callId),f.approvals.map(q=>q.callId))
  assert(!f.events.some(e=>e.type==='usage'))
  assert.match(f.text(),/发送一次点击/)
})

test('check and uncheck verify the new state, never toggle an already satisfied checkbox',async t=>{
  const f=await fixture(t,{auto:true})
  await f.run('勾选“同步”。')
  await f.run('check "同步"')
  await f.run('取消勾选「同步」')
  await f.run('uncheck "同步".')
  assert.deepEqual(f.ops.map(c=>c.op),['inspect','activate','inspect','inspect','activate','inspect'])
  assert.deepEqual(f.ops.filter(c=>c.ref).map(c=>c.ref),[2,8])
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.approvals,[])
  assert.equal(f.events.filter(e=>e.type==='automatic').length,6)
  assert.equal((f.text().match(/无需点击/g)||[]).length,2)
  assert.match(f.text(),/已勾选.*未勾选/)
})

test('ambiguous, incomplete, disabled or unavailable snapshots never dispatch or fall back to a model',async t=>{
  for(const [reason,change] of [
    ['duplicate',([a])=>({controls:[a,{...a,ref:3}]})],
    ['truncated',()=>({truncated:true})],
    ['filtered',([a])=>({controls:[a,{...a,role:'unknown',ref:3}]})],
    ['disabled',([a])=>({controls:[{...a,enabled:false}]})],
    ['occluded',([a])=>({controls:[{...a,actionable:false}]})]
  ]){
    const f=await fixture(t,{snapshot:(_,controls)=>change(controls)})
    await assert.rejects(f.run('点击「继续」'),/未点击/,reason)
    assert.deepEqual(f.ops,[{op:'inspect'}],reason)
    assert.equal(f.approvals.length,1,reason)
    assert.deepEqual(f.requests,[],reason)
  }
})

test('a failed or missing checkbox readback is not retried and cannot claim success',async t=>{
  for(const missing of [true,false]){
    const f=await fixture(t,{snapshot:(cmd,[a,b])=>cmd.op==='activate'?
      {controls:missing?[a]:[{...b,checked:false}]}:{}})
    await assert.rejects(f.run('勾选「同步」'),/请核对/)
    assert.deepEqual(f.ops.map(c=>c.op),['inspect','activate'])
    assert.deepEqual(f.requests,[])
    assert.equal(f.text(),'')
  }
})

test('a missing initial state or stale reference never triggers a guess or a second click',async t=>{
  const unknown=await fixture(t,{snapshot:(_,[,b])=>({controls:[{...b,checked:undefined}]})})
  await assert.rejects(unknown.run('勾选「同步」'),/无法确认/)
  assert.deepEqual(unknown.ops,[{op:'inspect'}])
  assert.deepEqual(unknown.requests,[])
  const stale=await fixture(t,{snapshot:cmd=>cmd.op==='activate'?{blocked:'窗口已变化，未发送输入。'}:{}})
  await assert.rejects(stale.run('click "继续"'),/未发送输入/)
  assert.deepEqual(stale.ops,[{op:'inspect'},{op:'activate',ref:1}])
  assert.deepEqual(stale.requests,[])
  assert.equal(stale.text(),'')
  assert.equal(stale.events.filter(e=>e.type==='toolResult'&&e.failed).length,1)
})

test('stop, refusal, new instructions and read-only changes during activation approval invalidate that input',async t=>{
  for(const revoke of ['stop','reject','readonly','insert']){
    const f=await fixture(t)
    let asked=0,readOnly=false,inserted=false
    await assert.rejects(f.run('点击「继续」',{readOnly:()=>readOnly,hasInserts:()=>inserted,ask:async()=>{
      if(++asked===1)return true
      if(revoke==='stop')f.stop()
      if(revoke==='readonly')readOnly=true
      if(revoke==='insert')inserted=true
      return revoke!=='reject'
    }}),revoke==='insert'?/已收到新指令/:undefined,revoke)
    assert.equal(asked,2)
    assert.deepEqual(f.ops,[{op:'inspect'}])
    assert.deepEqual(f.requests,[])
    assert.equal(f.text(),'')
  }
})

test('revoking full access after automatic approval prevents dispatch without a fallback request',async t=>{
  const f=await fixture(t,{auto:true})
  let full=true,n=0
  await assert.rejects(f.run('点击「继续」',{allowFull:()=>full,emit:e=>{
    if(e.type==='automatic'&&++n===2)full=false
  }}))
  assert.equal(n,2)
  assert.deepEqual(f.ops,[{op:'inspect'}])
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.approvals,[])
})

test('multiple connected windows, complex instructions and contextual commands take the normal model path',async t=>{
  const multi=await fixture(t,{multi:true})
  await multi.run('点击「继续」')
  assert.equal(multi.text(),'普通模型路径')
  assert.deepEqual(multi.ops,[])
  const f=await fixture(t)
  for(const [prompt,extra] of [
    ['请点击「继续」，然后勾选「同步」'],['如果条件满足，点击「继续」'],['不要点击「继续」'],
    ['点击「继续」',{retryNotes:'上次结果未知'}],['点击「继续」',{files:['notes.md']}],
    ['请解释这条指令',{memory:'点击「继续」'}]
  ])await f.run(prompt,extra)
  assert.equal(f.requests.filter(x=>x==='/v1/chat/completions').length,6)
  assert.deepEqual(f.ops,[])
  assert.deepEqual(f.approvals,[])
})
