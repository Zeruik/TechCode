import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {Store,Vault} from '../src/store.mjs'
import {providers,relayURL,validateKey,cloudBase,visionFor} from '../src/providers.mjs'
import {checkCloud} from '../src/models.mjs'
import {modelStep} from '../src/gateway.mjs'
import {localProfile} from '../src/local-profile.mjs'
import {tuneLocal} from '../src/local-transport.mjs'
import {leadFor,validateTeam} from '../src/team.mjs'
import {wave,voices} from '../src/audio.mjs'
import {asr,speak,listVoices} from '../src/voice.mjs'
const signal=new AbortController().signal
const key='synthetic-only-000000000'
const relay='https://relay.example/v1'
const picture={type:'image',source:{type:'base64',media_type:'image/jpeg',data:'QUJD'}}
function message(){return {system:'fixture',messages:[{role:'user',content:[{type:'text',text:'Inspect'},picture]}],
  tools:[{name:'Read',description:'Read a file',input_schema:{type:'object'}}]}}
const stream=events=>new Response(events.map(v=>'data: '+JSON.stringify(v)+'\n\n').join(''))
test('Relay addresses, keys, chats, and dialogs remain distinct',async t=>{
  assert.equal(relayURL('https://Relay.example:443/v1/'),relay)
  for(const bad of ['http://relay.example','https://u:p@relay.example','https://127.0.0.1','https://[::1]','https://relay.example?key=x','https://relay.example/%2e%2e','https://relay.example/x/../v1','https://relay.example/#a','https://relay.example:65536','https://host.local','https://relay.example/chat/completions'])assert.throws(()=>relayURL(bad))
  assert.throws(()=>validateKey('relay','sk-proj-'+'o'.repeat(32)))
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'provider-test-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const store=new Store(path.join(root,'Data'),root),vault=new Vault(root)
  assert.equal(store.prefs.models.local,'')
  assert.deepEqual(leadFor(store.prefs),{name:'小红',avatar:17,automatic:false})
  const other=relay+'/v2'
  await vault.set('relay',key,false,relay)
  await assert.rejects(vault.key('relay',other))
  await assert.rejects(vault.key('kimi'))
  assert.equal(await vault.key('relay',relay),key)
  assert.equal(vault.status(other).relay,false)
  store.change({relay});store.select('relay','custom')
  const chat=store.begin('hello',[])
  store.change({relay:other})
  assert.throws(()=>store.begin('no',[]),/接口/)
  store.open(chat.id)
  assert.equal(store.prefs.relay,relay)
})
test('Cloud discovery sorts Astra first, deduplicates, filters speech and uses dates',async()=>{
  const rows=await checkCloud('openai','sk-'+'a'.repeat(40),async ()=>Response.json({data:[
    {id:'gpt-6.1-sol',created:100},{id:'gpt-6.2-astra',created:40},{id:'gpt-6.2-sol',created:120},{id:'gpt-tts'},{id:'gpt-6.1-sol'}]}))
  assert.deepEqual(rows.map(r=>r.id),['gpt-6.2-astra','gpt-6.2-sol','gpt-6.1-sol'])
  assert(visionFor('deepseek','deepseek-flash'))
  assert(!visionFor('deepseek','deepseek-v4-pro'))
  assert(!visionFor('local','gpt-6.2-astra'))
})
test('Mixed teams require explicit selection, availability and safe effort',()=>{
  const s={models:{openai:'gpt-6.2-astra',deepseek:'deepseek-flash'},provider:'openai',saved:{deepseek:'session'}}
  const c={provider:'deepseek',model:'deepseek-flash',effort:'high',limit:2,enabled:true}
  assert.throws(()=>validateTeam(s,c))
  assert(validateTeam(s,{...c,cross:true}).enabled)
  assert.throws(()=>validateTeam(s,{...c,cross:true,effort:'low'}))
  assert.throws(()=>validateTeam({...s,saved:{}},{...c,cross:true}))
})
test('Ollama tuning is optional, bounded, with driver-controlled placement by default',()=>{
  const profile=localProfile({kind:'ollama',url:'http://127.0.0.1:11434',tune:true})
  const sys={ram:8*2**30,free:2**30,cpus:8}
  const result=tuneLocal(profile,1e9,sys)
  assert.equal(result.window,8192)
  assert(!('num_gpu' in result.options))
  assert.equal(tuneLocal({...profile,layers:0},1e9,sys).options.num_gpu,0)
  const nearLimit={ram:16*2**30,free:3.5*2**30,cpus:20}
  assert.deepEqual(tuneLocal({...profile,layers:0},3*2**30,nearLimit).options,
    {num_gpu:0,use_mmap:true,num_batch:64,num_thread:4})
  assert(!('use_mmap' in tuneLocal(profile,3*2**30,nearLimit).options))
  assert.equal(tuneLocal({...profile,tune:false},1e9,sys),undefined)
  assert.throws(()=>localProfile({...profile,layers:-3}))
})
for(const provider of ['glm','mimo','grok','kimi','relay','anthropic','minimax'])test(provider+' tool and image loop, fixed endpoint and transient reasoning',async()=>{
  const model=providers[provider].models[0]||'custom',msg=message(),native=['anthropic','minimax'].includes(provider)
  const opts={provider,model,key,relay,signal,effort:provider==='mimo'?'enabled':'high',reasoning:new Map()}
  let calls=0
  opts.request=async (url,o)=>{
    assert.equal(url,cloudBase(provider,relay)+(native?'/messages':'/chat/completions'))
    assert.equal(o.redirect,'error')
    assert.equal(o.credentials,'omit')
    const b=JSON.parse(o.body)
    assert.match(o.body,/QUJD/)
    if(calls++){
      assert.match(o.body,/transient/)
      assert.match(o.body,/answer-id/)
      assert.match(o.body,/RUVF/)
      return native?stream([{type:'content_block_start',index:0,content_block:{type:'text',text:'done'}},{type:'message_delta',delta:{stop_reason:'end_turn'}},{type:'message_stop'}]):
        Response.json({choices:[{message:{content:'done'},finish_reason:'stop'}]})
    }
    if(native){
      if(provider==='minimax')assert.equal(o.headers.Authorization,'Bearer '+key)
      else assert.equal(o.headers['x-api-key'],key)
      assert.equal(b.output_config.effort,'high')
      assert.equal(b.thinking.type,'adaptive')
      return stream([{type:'content_block_start',index:0,content_block:{type:'thinking',thinking:'transient'}},
        {type:'content_block_delta',index:0,delta:{type:'signature_delta',signature:'sig'}},
        {type:'content_block_start',index:1,content_block:{type:'tool_use',id:'answer-id',name:'Read',input:{}}},
        {type:'message_delta',delta:{stop_reason:'tool_use'}},{type:'message_stop'}])
    }
    if(provider==='mimo')assert.equal(b.thinking.type,'enabled')
    else assert.equal(b.reasoning_effort,'high')
    return Response.json({choices:[{message:{tool_calls:[{id:'answer-id',type:'function',function:{name:'Read',arguments:'{}'}}],reasoning_content:'transient'},finish_reason:'tool_calls'}]})
  }
  const content=await modelStep(msg,opts,()=>{})
  assert.equal(content[0].type,'tool_use')
  assert.doesNotMatch(JSON.stringify(content),/transient/)
  msg.messages.push({role:'assistant',content},{role:'user',content:[{type:'tool_result',tool_use_id:content[0].id,content:[{...picture,source:{...picture.source,data:'RUVF'}}]}]})
  assert.equal((await modelStep(msg,opts,()=>{}))[0].text,'done')
  msg.messages.push({role:'user',content:[{type:'image',source:{type:'url',url:'https://blocked.example'}}]})
  await assert.rejects(modelStep(msg,opts,()=>{}),/图片/)
  assert.equal(calls,2)
})
for(const provider of ['glm','mimo','minimax','grok'])test(provider+' audio routing and dynamic voice filtering',async()=>{
  let n=0
  const bytes=wave(Buffer.from([1,2]),16000)
  const request=async(url,o)=>{
    assert.equal(o.redirect,'error')
    assert.equal(new URL(url).host,providers[provider].endpoint)
    if(n++===0)return Response.json(provider==='mimo'?{choices:[{message:{content:'hello'}}]}:{text:'hello'})
    if(n===2){
      const raw=Buffer.from(bytes)
      return provider==='minimax'?Response.json({data:{audio:raw.toString('hex')}}):
        provider==='mimo'?Response.json({choices:[{message:{audio:{data:raw.toString('base64')}}}]}):new Response(bytes)
    }
    return Response.json({[provider==='minimax'?'system_voice':'voices']:[{voice_id:'narrator'},{voice_id:'../not-valid'}]})
  }
  assert.equal(await asr(provider,key,bytes,request,signal),'hello')
  assert.deepEqual(await speak(provider,voices[provider][0],key,'hello',request,signal),bytes)
  if(['grok','minimax'].includes(provider))assert.deepEqual(await listVoices(provider,key,request,signal),[['narrator','narrator']])
  await assert.rejects(asr('anthropic',key,bytes,request,signal))
  await assert.rejects(speak('relay','',key,'hello',request,signal))
})

test('message provider output limit preserves display and rejects incomplete tool use',async()=>{
  const request=async()=>stream([
    {type:'content_block_start',index:0,content_block:{type:'text',text:'partial message'}},
    {type:'content_block_start',index:1,content_block:{type:'tool_use',id:'unfinished',name:'Read',input:{}}},
    {type:'content_block_delta',index:1,delta:{type:'input_json_delta',partial_json:'{"path":'}},
    {type:'message_delta',delta:{stop_reason:'max_tokens'}},{type:'message_stop'}
  ])
  let seen=''
  await assert.rejects(modelStep({messages:[{role:'user',content:'read an example'}]},
    {provider:'anthropic',model:'claude-sonnet-4-6',key,signal,request},s=>{seen+=s}),/达到本轮输出上限/)
  assert.equal(seen,'partial message')
})
test('Astra 6.3 follows account availability, Responses effort and separate input budget',async()=>{
  const {efforts,displayModel}=await import('../src/providers.mjs')
  const {windowFor,budgets}=await import('../src/context.mjs')
  const {responsesBody}=await import('../src/convert.mjs')
  const id='gpt-6.3-astra',old='gpt-6.2-astra'
  const discover=async data=>checkCloud('openai','sk-'+'G'.repeat(36),async url=>{
    assert.equal(url,'https://api.openai.com/v1/models')
    return Response.json({data})
  })
  assert.deepEqual((await discover([{id:old}])).map(m=>m.id),[old])
  assert.deepEqual((await discover([{id:old},{id},{id}])).map(m=>m.id),[id,old])
  assert.equal(displayModel(id),'GPT-6.3 Astra')
  assert.equal(visionFor('openai',id),true)
  assert.deepEqual(efforts('openai',id),['auto','low','medium','high','xhigh','max'])
  assert.deepEqual(efforts('openai',id,{levels:['medium']}),['auto','medium'])
  const b=responsesBody(message(),id,new Map(),'max')
  assert.equal(b.model,id)
  assert.equal(b.reasoning.effort,'max')
  assert.equal(b.tools[0].name,'Read')
  assert.equal(responsesBody(message(),id).reasoning,undefined)
  for(const model of [id,id+'-2026-12-12']){
    const cap=windowFor('openai',model)
    assert.equal(cap.size,1050000)
    assert.equal(budgets(cap.size,cap.maxInput).loop,922000)
  }
  assert.equal(windowFor('openai',id,{id,context:64000}).size,64000)
  assert.equal(windowFor('relay',id).size,64000)
})

test('A rejected DeepSeek request never changes thinking or retries without consent',async()=>{
  for(const status of [400,422]){
    let calls=0
    await assert.rejects(modelStep(message(),{signal,provider:'deepseek',key:'sk-'+'a'.repeat(32),effort:'high',model:'deepseek-v4-pro',
      request:async(url,init)=>{
        calls++
        assert.equal(JSON.parse(init.body).thinking.type,'enabled')
        return new Response('rejected',{status})
      }},()=>{}),/未自动重发/)
    assert.equal(calls,1)
  }
})
test('Record service-reported model aliases separately from selection, omitting arbitrary strings',async()=>{
  for(const model of ['glm-5.4-2026','private string with spaces']){
    let usage
    await modelStep(message(),{signal,provider:'glm',key,effort:'none',model:'glm-5.4',usage:e=>{usage=e},
      request:async()=>Response.json({model,usage:{prompt_tokens:7,completion_tokens:1},choices:[{message:{content:'done'},finish_reason:'stop'}]})},()=>{})
    assert.equal(usage.reported,model.includes(' ')?undefined:model)
    assert.equal(usage.input,7)
  }
})
