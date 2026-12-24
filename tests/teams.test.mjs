import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {runAgent,resumeCheckpoint} from '../src/framework.mjs'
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

test('delegate root guidance and rejected dispatch provide distinct recovery actions',async()=>{
  let round=0,workers=0
  const f=fixture({lead:{name:'协调员',automatic:false,avatar:0},request:async(_,opts)=>{
    const b=JSON.parse(opts.body),msg=JSON.stringify(b.input)
    if(b.model==='gpt-6.1-sol'){workers++;assert.match(msg,/Source[\\/]+src/);return reply(null,null,'done')}
    switch(++round){
      case 1:assert.match(JSON.stringify(b),/不从 Bash 临时 cd/);return reply('Delegate',{tasks:[{name:'协调员',task:'检查'}]})
      case 2:assert.match(msg,/不能与主 Agent 相同/);return reply('Delegate',{tasks:[{name:'前端审查',task:'检查'},{name:'前端审查',task:'核对'}]})
      case 3:assert.match(msg,/职能名重复/);return reply('Delegate',{tasks:[{name:'前端审查',task:' '}]})
      case 4:assert.match(msg,/非空任务说明/);return reply('Delegate',{tasks:[{name:'前端审查',task:'核对 Source/src/demo.mjs',files:['Source/src/demo.mjs']}]})
      default:return reply(null,null,'done')
    }
  }})
  fs.mkdirSync(path.join(f.project,'Source','src'),{recursive:true})
  fs.writeFileSync(path.join(f.project,'Source','src','demo.mjs'),'export const one=1')
  await runAgent(f)
  assert.equal(workers,1)
  assert.equal(f.events.filter(e=>e.type==='toolResult'&&e.failed).length,3)
  const result=f.events.find(e=>e.type==='worker'&&e.worker.status==='done')
  assert.deepEqual(result.worker.files,['Source/src/demo.mjs'])
  assert.equal(fs.existsSync(path.join(f.project,'src')),false)
})
for(const approved of [true,false])test('worker output failure reports only actual writes to the lead ('+approved+')',async()=>{
  const target='Source/notes/handoff.txt', text='Checked stage one.\n'
  let workers=0, parent=0, approvals=0
  const f=fixture({ask:async q=>{
    assert.equal(q.requestedBy,'交接记录员')
    approvals++
    return approved
  },request:async(_,{body})=>{
    const b=JSON.parse(body)
    if(b.model==='gpt-6.1-sol'){
      if(++workers===1)return reply('Write',{file_path:target,content:text})
      return new Response('data: [DONE]\n\n')
    }
    if(++parent===1)return reply('Delegate',{tasks:[{name:'交接记录员',task:'写入交接记录，然后汇报。',files:[target]}]})
    const input=JSON.stringify(b.input)
    assert(input.includes('未完成'))
    assert.equal(input.includes('已确认落盘'),approved)
    return reply(null,null,'Reviewed.')
  }})
  await runAgent(f)
  const file=path.join(f.project,target)
  const failed=f.events.find(e=>e.type==='worker'&&e.worker.status==='error')
  assert(failed,'invalid stream must not mark worker done')
  assert.equal(approvals,1)
  assert.equal(fs.existsSync(file),approved)
  if(approved){
    assert.equal(fs.readFileSync(file,'utf8'),text)
    assert.match(failed.worker.result,/已确认落盘/)
    assert.match(failed.worker.result,/handoff\.txt/)
  }else assert.doesNotMatch(failed.worker.result,/已确认落盘/)
})
test('completed worker memory reaches durable storage before a sibling finishes',async()=>{
  let release
  const pending=new Promise(resolve=>{release=resolve})
  let snapshot
  const f=fixture()
  f.emit=e=>{
    f.events.push(e)
    if(e.type==='workerMemory')snapshot=e.workers
    if(e.type==='worker'&&e.worker.name==='资料核对'&&e.worker.status==='done'){
      f.controller.abort()
      release()
    }
  }
  f.request=async(url,{body})=>{
    const b=JSON.parse(body)
    if(b.model===f.model)return reply('Delegate',{tasks:[{name:'资料核对',task:'check source'},{name:'排版整理',task:'slow job'}]})
    if(JSON.stringify(b.input).includes('slow job'))await pending
    return reply(null,null,'checked source 917')
  }
  await assert.rejects(runAgent(f))
  assert(snapshot?.some(w=>w.name==='资料核对'&&JSON.stringify(w.history).includes('checked source 917')))
  assert(!snapshot.some(w=>w.name==='排版整理'))
})

test('interrupted tasks preserve worker outcomes and distinguish uncertain side effects',()=>{
  const note=resumeCheckpoint({workers:[{name:'资料核对',status:'done',result:'verified 917'},{name:'排版整理',status:'stopped'}],
    items:[{kind:'tool',tool:'Write',summary:'ready.md',done:true},{kind:'tool',tool:'Bash',summary:'private command'},
      {kind:'tool',tool:'Browser',denied:true,summary:'private URL'}]})
  assert.match(note,/verified 917/)
  assert.match(note,/ready.md/)
  assert.match(note,/unknown/)
  assert.match(note,/denied/)
  assert.doesNotMatch(note,/private/)
})

test('resume distinguishes a bounded excerpt from an interrupted worker',()=>{
  const note=resumeCheckpoint({workers:[{name:'文案创作员',status:'done',result:'开头'+'x'.repeat(900)+'结尾'}]})
  const [worker]=JSON.parse(note.split('\n').at(-1)).workers
  assert.equal(worker.state,'done')
  assert.equal(worker.excerptOnly,true)
  assert.equal(worker.characters,904)
  assert(worker.end.endsWith('结尾'))
  assert(!worker.receipt)
})

test('a worker cannot deliver a missing project file by claiming completion',async()=>{
  let requests=0
  const f=fixture({request:async(_,{body})=>{
    const b=JSON.parse(body)
    if(b.model==='gpt-6.1-sol')return reply(null,null,'文件已创建。')
    if(++requests===1)return reply('Delegate',{tasks:[{name:'资料编辑',task:'新建报告',files:['report.md']}]})
    const input=JSON.stringify(b.input)
    assert.match(input,/未完成：资料编辑/)
    assert.match(input,/尚未核实分派的新文件已写入/)
    return reply(null,null,'未找到报告，需检查写入。'.repeat(14))
  }})
  await runAgent(f)
  assert.equal(requests,3)
  assert(!fs.existsSync(path.join(f.project,'report.md')))
  assert(f.events.some(e=>e.type==='worker'&&e.worker.status==='error'))
  assert(!f.events.some(e=>e.type==='worker'&&e.worker.status==='done'))
})

test('explicit text-only delegation cannot expand into inspecting project files',async()=>{
  let calls=0,workers=0
  const f=fixture({prompt:'/分工 校对和写作。只输出文字，不调用文件工具。',request:async(_,{body})=>{
    const b=JSON.parse(body)
    if(b.model==='gpt-6.1-sol'){
      workers++
      assert.equal(b.tools?.length??0,0)
      assert(!JSON.stringify(b.input).includes('unrequested project data'))
      return reply(null,null,'文字核对完成。')
    }
    assert.deepEqual(b.tools.map(t=>t.name),['Delegate'])
    if(++calls===1)return reply('Delegate',{tasks:[{name:'校对员',task:'校对短文'}]})
    return reply(null,null,'以下是核对结果。'.repeat(20))
  }})
  fs.writeFileSync(path.join(f.project,'AGENTS.md'),'unrequested project data')
  await runAgent(f)
  assert.equal(calls,2)
  assert.equal(workers,1)
  assert.deepEqual(f.events.filter(e=>e.type==='tool').map(e=>e.tool),['Delegate'])
})

test('a returned tool error is not proof that a desktop action did not happen, even after a long interruption',()=>{
  const lost={kind:'tool',id:'a',tool:'Computer',unconfirmed:true,done:true,failed:true,summary:'private screen label'}
  const pending=resumeCheckpoint({items:[lost,{kind:'tool',tool:'Computer',done:true,failed:true}]})
  assert.match(pending,/"tool":"Computer","state":"unknown"/)
  assert.match(pending,/"tool":"Computer","state":"failed"/)
  const old=resumeCheckpoint({items:[lost,...Array.from({length:20},(_,id)=>({id,tool:'Search',kind:'tool',done:true}))]})
  assert.match(old,/"tool":"Computer","state":"unknown"/)
  const stopped=resumeCheckpoint({items:[{kind:'tool',tool:'Computer',end:123},...Array.from({length:18},()=>({kind:'tool',tool:'Search',done:true}))]})
  assert.match(stopped,/"tool":"Computer","state":"unknown"/)
  assert.doesNotMatch(old+pending,/private screen label/)
})
