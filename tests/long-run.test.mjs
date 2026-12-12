import test from 'node:test'
import assert from 'node:assert/strict'
import {runAgent} from '../src/framework.mjs'
import {Slots} from '../src/slots.mjs'
import {modelStep} from '../src/gateway.mjs'
import {limitLoop,budgets} from '../src/context.mjs'

const lead='gpt-6.2-astra',child='gpt-6.1-sol'
const key='sk-'+'x'.repeat(42)
const call=(name,args)=>({type:'function_call',call_id:crypto.randomUUID(),name,arguments:JSON.stringify(args)})
const read=i=>call('Read',{file_path:'src/context.mjs',offset:i%120,limit:1})
const finish=()=>[{type:'message',content:[{type:'output_text',text:'已核实。'.repeat(36)}]}]
const delegate=i=>call('Delegate',{tasks:[{name:'核验员',task:'逐项核验 '+i}]})
function runner(next,size=8192){
  const events=[],window={size},slots=new Slots(()=>1),controller=new AbortController()
  const args={project:process.cwd(),mode:'read',prompt:'查看记录，保留原始目标 TC-START',controller,slots,
    emit:e=>events.push(e),provider:'openai',model:lead,effort:'medium',key,window,
    team:{provider:'openai',model:child,effort:'medium',enabled:true,limit:1,window},
    request:async(_,opts)=>{
      const output=next(JSON.parse(opts.body))
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
    }}
  return {run:()=>runAgent(args),args,events,slots,controller}
}

test('lead finishes after 205 consecutive tool steps and compacts complete pairs in 8K',async()=>{
  let n=0
  const f=runner(({input})=>{
    assert.match(input[0].content,/TC-START/)
    assert.deepEqual(input.filter(x=>x.type==='function_call').map(x=>x.call_id),
      input.filter(x=>x.type==='function_call_output').map(x=>x.call_id))
    if(n>0)assert.equal(input.at(-1).type,'function_call_output')
    return ++n<=205?[read(n)]:finish()
  })
  await f.run()
  assert.equal(n,206)
  assert.equal(f.events.filter(e=>e.type==='toolResult'&&!e.failed).length,205)
  assert(f.events.some(e=>e.type==='context'&&e.info.reduced>0))
  assert.equal(f.slots.used,0)
})

test('a single worker passes 1000 calls and hands the result back to the lead',async()=>{
  let n=0,leadCalls=0
  const f=runner(({model})=>model===child?(++n<=1002?[read(n)]:finish()):++leadCalls===1?[delegate(1)]:finish())
  await f.run()
  assert.equal(n,1003)
  assert.equal(leadCalls,2)
  assert.equal(f.events.filter(e=>e.type==='worker').at(-1).worker.status,'done')
  assert.equal(f.slots.used,0)
})

test('one reusable role can be dispatched more than 100 times',async()=>{
  let n=0,m=0
  const f=runner(({model,input})=>{
    if(model===lead)return ++n<=105?[delegate(n)]:finish()
    m++
    if(m>1)assert(input.some(x=>x.content==='逐项核验 '+(m-1)))
    return finish()
  },16384)
  await f.run()
  assert.equal(m,105)
  const snapshot=f.events.findLast(e=>e.type==='workerMemory').workers
  assert.equal(snapshot.length,1)
  assert.equal(snapshot[0].history.length,10)
  assert.equal(f.slots.used,0)
})

test('a large batch remains ordered and cancellable between tools',async()=>{
  let n=0
  const f=runner(()=>++n===1?Array.from({length:40},(_,i)=>read(i)):finish(),64000)
  await f.run()
  assert.equal(f.events.filter(e=>e.type==='toolResult'&&!e.failed).length,40)
  let done=0
  const g=runner(()=>Array.from({length:40},(_,i)=>read(i)),64000)
  g.args.emit=e=>{if(e.type==='toolResult'&&++done===26)g.controller.abort()}
  await assert.rejects(g.run())
  assert.equal(done,26)
  assert.equal(g.slots.used,0)
})

test('compatible streams accept dense batches beyond 32 but reject sparse or duplicate ids',async()=>{
  const stream=tool_calls=>modelStep({system:'fixture',tools:[{name:'Read',input_schema:{type:'object'}}],messages:[]},
    {provider:'relay',relay:'https://relay.example/v1',key:'test-1234567890',model:'demo',signal:new AbortController().signal,
     request:async()=>Response.json({choices:[{message:{tool_calls},finish_reason:'tool_calls'}]})},()=>{})
  const make=i=>({id:'id'+i,index:i,function:{name:'Read',arguments:'{}'}})
  assert.equal((await stream(Array.from({length:42},(_,i)=>make(i)))).length,42)
  await assert.rejects(stream([make(0),make(900000000)]))
  await assert.rejects(stream([make(0),{...make(1),id:'id0'}]))
})

test('rolling compaction keeps the task, steer, writes and latest calls, and drops only retired reasoning',()=>{
  const request={role:'user',content:[{type:'text',text:'TC-REQUEST'}]}
  const messages=[request],reasoning=new Map()
  for(let i=0;i<100;i++){
    const id='call'+i
    if(i===30)messages.push({role:'user',content:[{type:'text',text:'TC-STEER'}]})
    messages.push({role:'assistant',content:[{type:'tool_use',id,name:i?'Read':'Write',input:{file_path:i?'other':'报告.md'}}]},
      {role:'user',content:[{type:'tool_result',tool_use_id:id,content:'r'.repeat(110)}]})
    reasoning.set(id,[{type:'reasoning',encrypted_content:'not-for-display'}])
  }
  const frozen=structuredClone(messages)
  assert.throws(()=>limitLoop(messages,{size:8192},500,false,{request,reasoning}),/上下文/)
  assert.deepEqual(messages,frozen)
  const result=limitLoop(messages,{size:8192},500,true,{request,reasoning})
  assert(result.used<=budgets(8192).loop)
  for(const text of ['TC-REQUEST','TC-STEER','报告.md','call99'])assert(JSON.stringify(messages).includes(text))
  assert(!JSON.stringify(messages).includes('not-for-display'))
  assert(!reasoning.has('call0'))
  assert(reasoning.has('call99'))
})

test('a large model window also rolls before serialized tool arguments exceed the gateway guard',()=>{
  const request={role:'user',content:[{type:'text',text:'TC-LARGE'}]}
  const messages=[request],reasoning=new Map()
  for(let i=0;i<32;i++){
    const id='bulk'+i
    messages.push({role:'assistant',content:[{type:'tool_use',id,name:'Write',input:{file_path:'part'+i+'.txt',content:'x'.repeat(72000)}}]},
      {role:'user',content:[{type:'tool_result',tool_use_id:id,content:'ok'}]})
  }
  assert(JSON.stringify(messages).length>2200000)
  const result=limitLoop(messages,{size:1050000},500,true,{request,reasoning})
  assert(result.reduced>0)
  assert(JSON.stringify(messages).length<2190000)
  assert.equal(messages.at(-1).content[0].tool_use_id,'bulk31')
  assert.equal(request.content[0].text,'TC-LARGE')
})

test('a rejected local tool is not prompted again after a successful read',async t=>{
  const fs=await import('node:fs'),http=await import('node:http'),path=await import('node:path')
  fs.mkdirSync('qa',{recursive:true})
  const project=fs.mkdtempSync(path.resolve('qa/long-reject-')),model='test/long-reject'
  let asked=0,n=0
  const server=http.createServer(async(req,res)=>{
    res.setHeader('content-type','application/json')
    for await(const chunk of req)void chunk
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:model,max_model_len:16384}]}))
    const read=++n===2
    const fn={name:read?'Glob':'Write',arguments:JSON.stringify(read?{pattern:'*.txt'}:{file_path:'denied.txt',content:'sample'})}
    const message={role:'assistant',tool_calls:[{type:'function',id:'t'+n,index:0,function:fn}]}
    res.end(JSON.stringify({choices:[{message,finish_reason:'tool_calls'}]}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();server.closeAllConnections();if(!fs.readdirSync(project).length)fs.rmdirSync(project)})
  await assert.rejects(runAgent({provider:'local',model,project,prompt:'检查本地文件',mode:'review',
    controller:new AbortController(),ask:()=>{asked++;return false},emit:()=>{},
    localService:{kind:'compatible',url:'http://127.0.0.1:'+server.address().port+'/v1',model}}),/停止重试/)
  assert.equal(n,3)
  assert.equal(asked,1)
  assert(!fs.existsSync(path.join(project,'denied.txt')))
})
