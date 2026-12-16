import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Computer,stopKey} from '../src/desktop.mjs'
import {execute} from '../src/actions.mjs'
import {runAgent,identity} from '../src/framework.mjs'

// No OS windows. Only the fixture's selected target is ever in scope.
async function picker(t,{native,vision=true,register=true}={}){
  const keys=new Map(),log=[],calls=[]
  const denied='Elsewhere-'+randomUUID(),visible='Entry-'+randomUUID().slice(0,8)
  const jpeg=Buffer.concat([Buffer.from([255,216,255]),Buffer.from(randomUUID())]).toString('base64')
  const helper={stop(){},async run(cmd){
    if(cmd.op==='list')return [{id:'w1',app:'Test',label:'Demo'},{id:'w2',app:denied,label:denied}]
    if(cmd.op==='arm'){assert.deepEqual(cmd.others,[]);return true}
    calls.push(cmd.op)
    if(native)await native(cmd)
    if(cmd.op==='see')return {width:50,height:30,jpeg}
    return {foreground:true,controls:[{ref:1,name:visible,role:'button',enabled:true}]}
  }}
  const computer=new Computer({register:(key,fn)=>{if(register)keys.set(key,fn);return register},unregister:key=>keys.delete(key)},
    ()=>log.push(computer.state()),()=>log.push('stop'),()=>helper)
  t.after(()=>computer.stop())
  const scope={chat:null,provider:'local',model:'local/fixture',mode:'review',access:'full'}
  const rows=await computer.list()
  assert.equal(rows.length,2)
  const select=()=>computer.select({id:'w1',guide:false,auto:false},scope,()=>true,vision)
  if(!register)await assert.rejects(select(),/Ctrl\+Alt\+F8/)
  else{
    await select()
    computer.attach(computer.verify(computer.state().computerActive.token,scope),{id:'chat',turns:[{id:'turn'}]})
  }
  const c={...scope,computer,controller:new AbortController(),chatId:'chat',id:'turn',
    window:{size:64000},allowFull:()=>true,emit:e=>log.push(e),ask:async q=>{log.push(q);return true}}
  c.signal=c.controller.signal
  return {computer,c,denied,visible,jpeg,log,calls,keys}
}
async function inference(t,f,script,change=()=>{}){
  const {c,denied,jpeg,log}=f,requests=[]
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'tc-no-replay-'))
  t.after(()=>fs.rmdirSync(project))
  const server=createServer(async(req,res)=>{
    let body=''
    for await(const b of req)body+=b
    res.setHeader('Content-Type','application/json')
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:c.model,max_model_len:64000}]}))
    if(req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return}
    requests.push(body)
    const op=script[requests.length-1],id='call-'+requests.length
    change(requests.length)
    const message=op?{role:'assistant',tool_calls:[{id,type:'function',function:{name:'Computer',arguments:JSON.stringify({op})}}]}:{role:'assistant',content:'已结束'}
    res.end(JSON.stringify({choices:[{message,finish_reason:op?'tool_calls':'stop'}]}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();server.closeAllConnections()})
  const localService={kind:'compatible',url:'http://127.0.0.1:'+server.address().port+'/v1',model:c.model}
  const run=()=>runAgent({...c,prompt:'查看测试应用的界面状态，说明操作。',project,localService})
  function privacy(){
    assert.ok(!requests.join('').includes(denied))
    assert.ok(!JSON.stringify(log).includes(denied))
    assert.ok(!JSON.stringify(log).includes(jpeg))
    return requests.map(b=>b.includes(jpeg))
  }
  return {run,privacy,requests}
}

test('only one inference sees a selected capture and another window stays local',async t=>{
  const f=await picker(t)
  const {run,privacy,requests}=await inference(t,f,['see','inspect'])
  await run()
  assert.deepEqual(f.calls,['see','inspect'])
  assert.ok(requests.at(-1).includes(f.visible))
  assert.deepEqual(privacy(),[false,true,false])
})

test('revocation between native return and the next model call never transmits an unconsumed frame',async t=>{
  const f=await picker(t),emit=f.c.emit
  f.c.emit=e=>{emit(e);if(e.type==='toolResult'&&!e.failed)f.computer.stop()}
  const {run,privacy}=await inference(t,f,['see'])
  const result=await run().then(()=>true,()=>false)
  assert.deepEqual(f.calls,['see'])
  assert.deepEqual(privacy(),[false])
  assert.equal(result,false)
})

test('denied screen sharing still permits plain chat, without any desktop actions',async t=>{
  const f=await picker(t,{register:false})
  const {run,privacy,requests}=await inference(t,f,[])
  await run()
  assert.deepEqual(privacy(),[false])
  assert.ok(!JSON.parse(requests[0]).tools.some(x=>x.function?.name==='Computer'))
  assert.deepEqual(f.calls,[])
})

test('a native reply after stop cannot ship an image, rearm, or dispatch queued input',async t=>{
  for(let n=0;n<100;n++){
    const start=Promise.withResolvers(),release=Promise.withResolvers()
    const f=await picker(t,{native:()=>{start.resolve();return release.promise}})
    const late=f.computer.control(f.c,{op:'see'},async()=>true)
    await start.promise
    if(n%3===0)f.keys.get('Escape')()
    else if(n%3===1)f.keys.get(stopKey)()
    else f.computer.stop(true)
    release.resolve()
    await assert.rejects(late)
    await assert.rejects(f.computer.control(f.c,{op:'inspect'},async()=>true))
    assert.deepEqual(f.calls,['see'])
    assert.equal(f.keys.size,0)
    assert.ok(!f.computer.state().computerActive)
    assert.ok(!JSON.stringify(f.log).includes(f.jpeg))
  }
})


test('revoking while a frame is in flight rejects the delayed model action',async t=>{
  const f=await picker(t)
  const {run,privacy}=await inference(t,f,['see','inspect'],step=>{if(step===2)f.computer.stop()})
  await assert.rejects(run())
  assert.deepEqual(privacy(),[false,true])
  assert.deepEqual(f.calls,['see'])
  assert.equal(f.keys.size,0)
  assert.ok(!f.log.some(e=>e.type==='text'&&e.delta))
})

test('a second tool may not replay controls after the window is detached',async t=>{
  const f=await picker(t),emit=f.c.emit
  f.c.emit=e=>{emit(e);if(e.type==='toolResult'&&!e.failed)f.computer.stop()}
  const {run,privacy,requests}=await inference(t,f,['inspect','see'])
  await assert.rejects(run())
  assert.deepEqual(f.calls,['inspect'])
  assert.deepEqual(privacy(),[false])
  assert.ok(!requests.join('').includes(f.visible))
})

test('vision disabled permits only the selected control list on a text-only connection',async t=>{
  const f=await picker(t,{vision:false})
  const {run,privacy,requests}=await inference(t,f,['inspect'])
  await run()
  const first=JSON.parse(requests[0]).tools.find(tool=>tool.function?.name==='Computer')
  assert.ok(!first.function.parameters.properties.op.enum.includes('see'))
  assert.ok(requests.at(-1).includes(f.visible))
  assert.deepEqual(f.calls,['inspect'])
  assert.deepEqual(privacy(),[false,false])
})


test('process discovery is bounded by the selected session, even for a full-access model',async t=>{
  const f=await picker(t)
  const c={...f.c,openApps:[f.denied],lead:{name:'Example'},project:process.cwd()}
  const read=()=>execute(c,{name:'Environment',input:{windows:true}})
  assert.ok(!identity(c).includes(f.denied))
  const info=JSON.parse(await read())
  assert.deepEqual(info.openApps,['Test'])
  f.computer.stop()
  await assert.rejects(read(),/共享窗口/)
  assert.deepEqual(f.calls,[])
})

test('cloud discovery requires an explicit decision before reading process names',async()=>{
  let decisions=0
  const c={mode:'review',provider:'deepseek',project:process.cwd(),signal:new AbortController().signal,
    allowFull:()=>true,announce(){},confirm:async()=>{decisions++;return false}}
  const read=(windows)=>execute(c,{name:'Environment',input:{windows}})
  assert.equal(JSON.parse(await read(false)).openApps,undefined)
  assert.equal(decisions,0)
  await assert.rejects(read(true),/用户拒绝/)
  assert.equal(decisions,1)
})
