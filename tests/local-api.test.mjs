import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {localEndpoint,localProfile} from '../src/local-profile.mjs'
import {localItems,inspectModel} from '../src/local-transport.mjs'
import {modelStep} from '../src/gateway.mjs'
import {Store} from '../src/store.mjs'
import {Catalog} from '../src/catalog.mjs'
import {scope,matches} from '../src/companion-state.mjs'
import {workerLevels,teamKey,taskOptions} from '../src/team.mjs'
import {config} from '../src/workflows.mjs'

const model='local/fixture',signal=new AbortController().signal
const prompt={model,messages:[{role:'user',content:'hello'}],tools:[{name:'Read',input_schema:{type:'object'}}]}
const reply=(res,item)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(item))}
function dir(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'tc-local-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  return base
}
async function listen(t,fn){
  const server=http.createServer(async(req,res)=>{
    let body=''
    for await(const b of req)body+=b
    assert(!req.headers.authorization&&!req.headers.cookie)
    fn(req.url,res,body&&JSON.parse(body))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();server.closeAllConnections()})
  return {model,kind:'compatible',url:'http://127.0.0.1:'+server.address().port+'/v1'}
}
test('only numeric loopback, with no URL tricks, secret, credentials or redirect',async t=>{
  const endpoint=url=>localEndpoint({url,kind:'compatible'}).url
  assert.equal(endpoint('http://LOCALHOST:5555/llm/v1/'),'http://127.0.0.1:5555/llm/v1')
  assert.equal(endpoint('https://[::1]/api/v1'),'https://[::1]/api/v1')
  for(const url of ['http://127.1','http://127.0.0.1.example','http://localhost.','file:///x','http://a@localhost',
    'http://localhost:0','http://localhost:65536','http://localhost/../v1','http://localhost/#abc',
    'http://localhost/a%20','http://localhost:0023','http://[::ffff:127.0.0.1]','http://localhost\\x',
    'http://localhost?x','http://localhost/secret'])assert.throws(()=>endpoint(url))
  const blocked=await listen(t,()=>assert.fail('redirect followed'))
  const svc=await listen(t,(_,res)=>{res.writeHead(307,{location:blocked.url});res.end()})
  await assert.rejects(localItems(svc),/重定向/)
  assert.throws(()=>localProfile({...svc,context:1}))
})
test('SSE tool completion, effort gating each step, no raw thoughts, no partial calls',async t=>{
  let declared=true,complete=true,received
  const svc=await listen(t,(url,res,body)=>{
    if(url.endsWith('/models'))return reply(res,{data:[{id:model,max_model_len:4096,...(declared?{effort:{supported_levels:['medium','high']}}:{})}]})
    assert.equal(url,'/v1/chat/completions')
    received=body
    const part=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\n')
    part({reasoning_content:'hidden',tool_calls:[{index:0,function:{name:'Read',arguments:'{"path":'}}]})
    part({tool_calls:[{index:0,function:{arguments:'"test"}'}}]},'tool_calls')
    res.end(complete?'data: [DONE]\n\n':'')
  })
  const opts={provider:'local',model,signal,worker:true,effort:'medium',key:'never send',localService:{...svc,manual:true,context:20000},reasoning:new Map()}
  const go=()=>modelStep(prompt,opts,()=>{})
  const out=await go()
  assert.deepEqual(out.at(-1).input,{path:'test'})
  assert(!JSON.stringify(out).includes('hidden'))
  assert.equal(received.max_tokens,1024)
  assert.equal(received.reasoning_effort,'medium')
  complete=false
  await assert.rejects(go(),/不完整/)
  declared=false;received=null
  const info=await inspectModel(model,opts.localService)
  assert(info.levels.includes('medium'))
  assert.deepEqual(workerLevels('local',model,info),[])
  await assert.rejects(go(),/思考档位/)
  assert.equal(received,null)
})
test('LM Studio native metadata, JSON response and chat only',async t=>{
  const svc=await listen(t,(url,res,body)=>{
    if(url==='/v1/models')return reply(res,{data:[{id:model,owned_by:'lmstudio'}]})
    if(url==='/api/v1/models')return reply(res,{models:[{key:model,type:'llm',max_context_length:131072,
      loaded_instances:[{id:model,config:{context_length:8192}}],capabilities:{reasoning:{allowed_options:['off','on']}}}]})
    assert(!body.tools&&!body.reasoning_effort)
    reply(res,{choices:[{message:{content:'Done'},finish_reason:'stop'}]})
  })
  const info=await inspectModel(model,svc)
  assert.equal(info.localContext,8192)
  assert.deepEqual(info.levels,['auto','none','enabled'])
  const opts={provider:'local',model,signal,localService:{...svc,chatOnly:true}}
  assert.equal((await modelStep(prompt,opts,()=>{}))[0].text,'Done')
})
test('native Ollama verifies a model file and rejects a missing blob',async t=>{
  const file=path.join(dir(t),'sha256-'+'a'.repeat(64))
  fs.writeFileSync(file,'fixture')
  const meta={model,size:2e6,details:{format:'gguf'},modelfile:'FROM "'+file+'"',capabilities:['tools','thinking']}
  const service=await listen(t,(url,res)=>reply(res,url.endsWith('show')?meta:{models:[meta,{...meta,model:'cloud'}]}))
  const svc={...service,kind:'ollama',context:24000}
  assert.equal((await localItems(svc)).length,1)
  assert((await inspectModel(model,svc)).workerSafe)
  fs.unlinkSync(file)
  await assert.rejects(inspectModel(model,svc),/本机/)
})
test('manual long context reaches the Ollama request and survives switching models',async t=>{
  const base=dir(t), file=path.join(base,'sha256-'+'d'.repeat(64))
  fs.writeFileSync(file,'fixture')
  const data={model,size:2e6,details:{format:'gguf'},modelfile:'FROM "'+file+'"',capabilities:['tools'],model_info:{'test.context_length':1048576}}
  let requested
  const endpoint=await listen(t,(url,res,body)=>{
    if(url.endsWith('/chat')){
      requested=body.options.num_ctx
      return reply(res,{model,message:{role:'assistant',content:'ok'},done:true,done_reason:'stop'})
    }
    reply(res,url.endsWith('show')?data:{models:[data]})
  })
  const localService={...endpoint,kind:'ollama',model,context:983040}
  await modelStep(prompt,{provider:'local',model,localService,signal},()=>{})
  assert.equal(requested,983040)
  const store=new Store(base,base)
  store.select('local',model,localService)
  store.select('local','second-model',{...localService,model:'second-model',context:131072})
  const again=new Store(base,base)
  again.select('local',model)
  assert.equal(again.prefs.localService.context,983040)
})
test('same model on two ports isolates history, permissions, schedule, scope and catalog',async t=>{
  const base=dir(t),first=path.join(base,'project')
  fs.mkdirSync(first)
  const store=new Store(path.join(base,'data'),first)
  const cat=new Catalog(base,store,{status:()=>({})},null,()=>{})
  const mk=()=>listen(t,(_,res)=>reply(res,{data:[{id:model,effort:{supported_levels:['medium']}}]}))
  const [a,b]=await Promise.all([mk(),mk()])
  const state=()=>({...store.prefs,...cat.view()})
  await cat.activate({...a,context:8192},model)
  const ak=teamKey(state())
  store.change({access:'full',effort:{[ak]:'medium'}})
  const chat=store.begin('hello',[],taskOptions(state()))
  const stamp=scope(state()),cfg=config(state(),{chat:chat.id},store)
  await cat.activate(b,model)
  assert(!matches(scope(state()),stamp))
  assert.notEqual(teamKey(state()),ak)
  assert.notEqual(store.prefs.access,'full')
  assert.equal(store.prefs.chat,null)
  assert.equal(cfg.localService.url,a.url)
  assert.throws(()=>config(state(),{chat:chat.id,project:chat.project},store))
  store.open(chat.id)
  assert(!cat.view().local.length)
  await cat.refresh('local')
  assert.equal(store.prefs.localService.url,a.url)
  assert.equal(state().catalog.local.items[0].localContext,8192)
  assert(matches(scope(state()),stamp))
})

test('explicit compatible output limit preserves visible text but never dispatches truncated calls',async t=>{
  let terminal=true
  const svc=await listen(t,(url,res)=>{
    if(url.endsWith('/models'))return reply(res,{data:[{id:model,max_model_len:4096}]})
    const part=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\n')
    part({content:'visible-part',tool_calls:[{index:0,function:{name:'Read',arguments:'{"path":'}}]},'length')
    res.end(terminal?'data: [DONE]\n\n':'')
  })
  const opts={provider:'local',model,signal,localService:{...svc,manual:true,context:8192}}
  let seen=''
  await assert.rejects(modelStep(prompt,opts,s=>{seen+=s}),/达到本轮输出上限/)
  assert.equal(seen,'visible-part')
  terminal=false;seen=''
  await assert.rejects(modelStep(prompt,opts,s=>{seen+=s}),/响应不完整/)
  assert.equal(seen,'visible-part')
})
test('handoff uses the saved context for its local endpoint and model',t=>{
  const base=dir(t),store=new Store(base,base)
  const endpoint={kind:'ollama',url:'http://127.0.0.1:11434'}
  store.select('local','worker-a',{...endpoint,model:'worker-a',context:250000})
  store.select('local','worker-b',{...endpoint,model:'worker-b',context:65536})
  const first=store.begin('Plan',[])
  first.turns[0].status='done'
  store.save(first)
  const next=store.handoff('local','worker-a')
  assert.equal(next.options.localService.context,250000)
  assert.equal(next.options.access,'ask')
  assert.equal(store.prefs.localService.context,250000)
  assert.equal(store.get(first.id).turns[0].localService.context,65536)
})


test('revocation during local model inspection never sends a prompt, even on the next retry',async t=>{
  const paths=[]
  let valid=true
  const svc=await listen(t,(url,res)=>{
    paths.push(url)
    if(url==='/v1/models'){
      valid=false
      return reply(res,{data:[{id:model,max_model_len:8192}]})
    }
    reply(res,{choices:[{message:{content:'unexpected'},finish_reason:'stop'}]})
  })
  const opts={provider:'local',signal,model,localService:svc,phoneLive:()=>valid}
  for(let i=0;i<2;i++)
    await assert.rejects(modelStep(prompt,opts,()=>{}),/手机授权已结束/)
  assert.deepEqual(paths,['/v1/models'])
})


test('Ollama checks phone plan authorization again after inspecting the blob',async t=>{
  const file=path.join(dir(t),'sha256-'+'a'.repeat(64))
  fs.writeFileSync(file,'fixture')
  const meta={model,size:2e6,details:{format:'gguf'},modelfile:'FROM "'+file+'"',capabilities:['tools']}
  const paths=[]
  let active=true
  const svc=await listen(t,(url,res)=>{
    paths.push(url)
    if(url.endsWith('/show'))active=false
    reply(res,url.endsWith('/show')?meta:{models:[meta]})
  })
  const opts={provider:'local',signal,model,localService:{...svc,kind:'ollama',context:8192},phoneLive:()=>active}
  await assert.rejects(modelStep(prompt,opts,()=>{}),/手机授权已结束/)
  assert.deepEqual(paths,['/v1/api/tags','/v1/api/show'])
})
