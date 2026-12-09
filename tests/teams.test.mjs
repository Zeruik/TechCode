import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {runAgent} from '../src/framework.mjs'
import {validateTeam,teamFor,levelsFor,defaultAvatar,agentName,workerName} from '../src/team.mjs'
import {Slots} from '../src/slots.mjs'
import {historyFor,limitLoop,windowFor} from '../src/context.mjs'
const state={provider:'openai',models:{openai:'gpt-6.2-astra',local:'qwen:4b',deepseek:'deepseek-v4-pro'},
  catalog:{openai:{items:[{id:'gpt-6.1-sol'},{id:'gpt-6.2-astra'}]},local:{items:[{id:'qwen:4b',levels:['none','enabled']}]},
    deepseek:{items:[{id:'deepseek-flash',levels:['low','high','max']}]}}}
test('provider lock, local model pin, non-instant floor and limit enforced',()=>{
  for(const p of ['openai','deepseek','local']){
    const s={...state,provider:p},cfg={...teamFor(s),enabled:true}
    assert.equal(cfg.effort,{openai:'medium',deepseek:'high',local:'enabled'}[p])
    assert.equal(validateTeam(s,cfg).limit,10)
    for(const e of ['low','instant','auto','minimal','none'])assert.throws(()=>validateTeam(s,{...cfg,effort:e}))
    for(const other of ['openai','local','deepseek'].filter(v=>v!==p))assert.throws(()=>validateTeam(s,{...cfg,provider:other}))
    assert.throws(()=>validateTeam(s,{...cfg,limit:11}))
  }
  assert.deepEqual(levelsFor({...state,provider:'local'},'another'),[])
})
test('Placeholder sub-agent names are rejected in favour of functional roles',()=>{
  for(const name of ['甲','乙','丙','子任务一','子任务','Agent1','agent','worker 2','任务二'])assert.throws(()=>workerName(name),/按职能/)
  for(const name of ['架构师','前端实现','后端接口','测试核对','文档整理','小红'])assert.equal(workerName(name),name)
  // The lead keeps the user's chosen name, including short or numeric names.
  for(const name of ['甲','乙','小红'])assert.equal(agentName(name),name)
})
function reply(name,args,text){
  const output=name?[{type:'function_call',call_id:crypto.randomUUID(),name,arguments:JSON.stringify(args)}]:
    [{type:'message',content:[{type:'output_text',text}]}]
  return new Response('data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:7,output_tokens:13}}})+'\n\n')
}
export function fixture(opts={}){
  fs.mkdirSync('qa',{recursive:true})
  const root=fs.mkdtempSync(path.resolve('qa/team-')),events=[]
  return {project:root,prompt:'Plan',controller:new AbortController(),emit:e=>events.push(e),events,mode:'review',
    ask:async()=>false,provider:'openai',model:'gpt-6.2-astra',effort:'max',key:'sk-'+'G'.repeat(36),
    team:validateTeam(state,{...teamFor(state),enabled:true}),...opts}
}
for(const cap of [1,4,50])test('10 workers, unique portraits, follow-up context, concurrent limit '+cap,async()=>{
  let count=0,peak=0,live=0,n=0
  const f=fixture({slots:new Slots(()=>cap),request:async(url,{body})=>{
    const b=JSON.parse(body)
    assert.equal(new URL(url).hostname,'api.openai.com')
    if(b.model==='gpt-6.1-sol'){
      assert.equal(b.reasoning.effort,'medium')
      assert(!b.tools.some(t=>['Bash','Delegate','Edit','Write','Browser'].includes(t.name)))
      if(++n===11)assert(JSON.stringify(b.input).includes('earlier answer'))
      peak=Math.max(peak,++live)
      await new Promise(r=>setTimeout(r,18))
      live--
      return reply(null,null,'earlier answer')
    }
    assert.equal(b.reasoning.effort,'max')
    if(++count===1)return reply('Delegate',{tasks:Array.from({length:10},(_,i)=>({name:'研究'+i,task:'step',avatar:0}))})
    if(count===2)return reply('Delegate',{tasks:[{name:'研究3',task:'verify',avatar:1}]})
    if(count===3)return reply('Delegate',{tasks:[{name:'第十一人',task:'fail'}]})
    assert(JSON.stringify(b.input).includes('人数已满'))
    return reply(null,null,'Complete')
  }})
  await runAgent(f)
  assert.equal(n,11)
  assert.equal(peak,Math.min(10,cap))
  assert.equal(f.slots.used,0)
  const workers=f.events.filter(e=>e.type==='worker'&&e.worker.status==='done').map(e=>e.worker)
  assert.equal(workers.length,11)
  assert.equal(new Set([defaultAvatar,...workers.map(w=>w.avatar)]).size,11)
  assert.equal(f.events.filter(e=>e.type==='usage'&&e.worker).length,11)
})
test('duplicate files, escaping paths and changing the provider never dispatch',async()=>{
  let i=0
  const f=fixture({request:async(_,opts)=>{
    assert.equal(JSON.parse(opts.body).model,'gpt-6.2-astra')
    const tasks=[
      [{name:'A',task:'x',files:['a.txt']},{name:'B',task:'y',files:['A.txt']}],
      [{name:'A',task:'x',files:['../escape']}],[{name:'B',task:'y',provider:'deepseek'}]]
    return i<3?reply('Delegate',{tasks:tasks[i++]}):reply(null,null,'done')
  }})
  await runAgent(f)
  assert.equal(f.events.filter(e=>e.type==='toolResult'&&e.failed).length,3)
  assert.equal(f.events.filter(e=>e.type==='worker').length,0)
})
test('bounded history and local compression preserve full stored messages',()=>{
  const turns=Array.from({length:70},(_,i)=>({prompt:String(i),status:'done',items:[{kind:'text',content:'a'.repeat(1500)}]}))
  const {messages,context}=historyFor(turns,windowFor('local','model'),500)
  assert(context.count>0&&context.summary)
  assert.equal(turns[0].items[0].content.length,1500)
  assert(messages.length<140)
  assert.throws(()=>historyFor(turns,{size:15000},500,false))
  assert.equal(windowFor('deepseek','deepseek-flash',{context:1048576}).size,1048576)
})
