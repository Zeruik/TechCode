import test from 'node:test'
import assert from 'node:assert/strict'
import {budgets,compressionFor,estimate,historyFor,limitLoop,occupancy,windowFor} from '../src/context.mjs'
import {Jobs} from '../src/jobs.mjs'

test('API windows use matching catalog metadata, verified models, then an explicit estimate',()=>{
  for(const id of ['deepseek-flash','deepseek-v4-flash','deepseek-v4-pro'])
    assert.equal(windowFor('deepseek',id).size,1048576)
  for(const id of ['gpt-6.2-sol','gpt-6.2-astra','gpt-6.1-sol'])
    assert.equal(windowFor('openai',id).size,1050000)
  const id='gpt-5.4-mini'
  assert.equal(windowFor('openai',id+'-2026-03-17').size,400000)
  assert.equal(windowFor('openai',id,{id,context:99000}).size,99000)
  for(const context of [-1,Infinity,1.5,NaN,'200000'])
    assert.equal(windowFor('openai',id,{id,context}).size,400000)
  assert.equal(windowFor('openai',id,{id:'gpt-6.2-astra',context:1050000}).size,400000)
  assert.equal(windowFor('deepseek','deepseek-v4-unknown').source,'保守估计')
  assert.equal(windowFor('local','gpt-6.2-sol',{context:1050000}).size,16384)
})

const turn=(prompt,answer)=>({prompt,status:'done',items:[{kind:'text',content:answer}]})
test('million-token windows retain long source text and chronological turns',()=>{
  const turns=Array.from({length:19},(_,i)=>turn('Question '+i,'hello'.repeat(20000)))
  const {messages,context}=historyFor(turns,windowFor('deepseek','deepseek-flash'),1000,false)
  assert.equal(context.count,0)
  assert.equal(messages.length,36)
  assert.equal(messages[0].content[0].text,'Question 0')
  assert.equal(messages.at(-2).content[0].text,'Question 17')
  assert.equal(messages.at(-1).role,'assistant')
})

test('summaries stay within the budget of smaller windows and leave originals intact',()=>{
  const turns=Array.from({length:90},(_,i)=>turn('主题 '+i,'内容\n'.repeat(400)))
  for(const size of [8192,16384,64000]){
    const {messages,context}=historyFor(turns,{size},1800)
    assert(context.count&&context.summary&&context.omitted)
    assert(estimate(messages)+1800<=budgets(size).loop)
    assert.equal(messages.at(-2).content[0].text,'主题 88')
    assert.equal(turns[0].items[0].content.length,1200)
    assert.throws(()=>historyFor(turns,{size},1800,false))
  }
})

test('tool compression stops when the oldest result is enough and preserves IDs',()=>{
  const pair=id=>[
    {role:'assistant',content:[{type:'tool_use',id,name:'Read',input:{}}]},
    {role:'user',content:[{type:'tool_result',tool_use_id:id,content:'字'.repeat(4000)}]}]
  const messages=[...pair('older'),...pair('newer')]
  const size=11000
  assert.throws(()=>limitLoop(messages,{size},100,false))
  assert.equal(messages[1].content[0].content.length,4000)
  const result=limitLoop(messages,{size},100,true)
  assert.equal(result.reduced,1)
  assert(result.used<=budgets(size).loop)
  assert.equal(messages[1].content[0].tool_use_id,'older')
  assert.match(messages[1].content[0].content,/已压缩/)
  assert.equal(messages[3].content[0].content.length,4000)
})

test('auto compression survives serialization, a larger window and disabling auto compression',()=>{
  const turns=Array.from({length:60},(_,i)=>({...turn('问题 '+i,'答案'.repeat(500)),id:'t'+i}))
  const chat={turns,compression:historyFor([...turns,null],{size:16384},1200).compression}
  const saved=compressionFor(JSON.parse(JSON.stringify(chat)))
  assert(saved.count&&saved.omitted&&saved.after<saved.before)
  const next=historyFor([...turns,null],{size:1050000},900,false,false,saved)
  assert.equal(next.compression,saved)
  assert.equal(next.context.summary,saved.summary)
  assert(!next.messages.some(m=>m.content[0].text.includes('问题 0')))
  const restored=historyFor([...turns,null],{size:1050000},900,false,false,null)
  assert.equal(restored.context.count,0)
  assert.equal(restored.messages[0].content[0].text,'问题 0')
  assert.equal(compressionFor({turns:turns.slice(0,1),compression:saved}),null)
  assert.equal(compressionFor({turns,compression:{...saved,through:'another-id'}}),null)
})

test('compression keeps the goal, progress and touched files verbatim',()=>{
  const turns=Array.from({length:90},(_,i)=>turn('主题 '+i,'内容\n'.repeat(400)))
  turns[0]={...turns[0],items:[{kind:'tool',tool:'Write',summary:'src/login.js',done:true,patch:{after:'x'}}]}
  turns.push({...turn('当前目标','进行中'),goal:{text:'完成登录页',state:'active',steps:[{state:'active',evidence:'已建路由'}]},
    workers:[{name:'前端实现',status:'running',task:'实现登录表单'}]})
  const {context}=historyFor(turns,{size:8192},1800)
  assert(context.summary.includes('完成登录页'))
  assert(context.summary.includes('已建路由')&&context.summary.includes('实现登录表单')&&context.summary.includes('src/login.js'))
})
test('manual compression never expands short turns; prior excerpts survive normal turns',()=>{
  const size={size:1048576}
  const short=turn('hi','yes')
  assert.equal(historyFor([short,null],size,1000,true,true).compression,null)
  const long={...turn('test','字'.repeat(2500)),id:'old'}
  const saved=historyFor([long,null],size,1000,true,true).compression
  assert.equal(saved.through,long.id)
  assert(saved.after<saved.before)
  const next=historyFor([long,short,null],size,1000,true,false,saved)
  assert.equal(next.messages.length,4)
  assert.equal(next.messages[2].content[0].text,'hi')
  const legacy={turns:[long,{...short,context:next.context}]}
  assert.equal(compressionFor(legacy).summary,saved.summary)
  assert.equal(compressionFor({...legacy,compression:null}),null)
})

test('per-request actual is cleared at each loop, excludes workers and does not override next-input estimate',async()=>{
  const t={...turn('问题','回复'),model:'model'}
  const chat={id:'test',project:process.cwd(),turns:[t],memory:'私有'}
  const job=new Jobs({save(){}},()=>{})
  job.launch(chat,'',{},async({emit})=>{
    emit({type:'context',info:{used:4300,baseline:1300}})
    emit({type:'usage',input:4290,output:80})
    assert.equal(occupancy(chat,'model').used,4370)
    emit({type:'context',info:{used:5500,part:'b'}})
    emit({type:'usage',input:999,output:100,worker:'worker'})
    assert.equal(t.context.actual,undefined)
    assert.equal(occupancy(chat,'model').used,5500)
    emit({type:'text',part:'b',delta:'新增内容'})
    assert.equal(occupancy(chat,'model').used,5500+estimate('新增内容'))
    emit({type:'usage',input:5200,output:200})
    return {session:'ok'}
  })
  await job.done
  assert.equal(t.status,'done',t.error)
  assert.equal(t.context.actual,5200)
  const next=occupancy(chat,'model','共享','草稿')
  assert.equal(next.fixed,1300+estimate('共享')+estimate('私有'))
  assert.equal(next.delta,estimate('草稿'))
  assert.equal(next.used,next.fixed+next.retained+next.delta)
  assert.equal(occupancy(chat,'other-model').c,null)
})

test('small-window compression preserves recent complete file paths and does not block the next prompt',()=>{
  for(const width of [2,65]){
    const lastProof='保留阶段一'
    const paths=Array.from({length:20},(_,i)=>'src/'+('部件图'.repeat(width))+'/'+i+'.txt')
    const turns=Array.from({length:32},(_,i)=>({
      ...turn('document-'+i,'合成设计记录'.repeat(160)),id:'id'+i
    }))
    paths.forEach((summary,i)=>turns[i].items.push({kind:'tool',done:true,patch:true,summary}))
    const goalText='完成合成验证，保持原文件路径'
    const current={goal:{text:goalText,steps:[{state:'active',evidence:lastProof}]},
      workers:[{status:'running',name:'整理员',task:'继续核对目录'}]}
    const capacity={size:8192}, overhead=2600
    const before=JSON.stringify(turns)
    const {messages,compression}=historyFor([...turns,current],capacity,overhead)
    messages.push({role:'user',content:[{type:'text',text:'请继续测试'}]})
    assert.doesNotThrow(()=>limitLoop(messages,capacity,overhead,true))
    assert(compression.summary.includes(goalText))
    assert(compression.summary.includes(lastProof))
    assert(compression.summary.includes('整理员 · 继续核对目录'))
    if(width===2) assert(paths.every(p=>compression.summary.includes(p)))
    else {
      assert(compression.summary.includes(paths.at(-1)))
      assert(!compression.summary.includes(paths[0]))
      const retained=paths.filter(p=>compression.summary.includes(p))
      assert(compression.summary.includes('另有 '+(20-retained.length)+' 项未列出'))
      const compact=compression.summary.split('已修改的关键文件：')[1].split('\n')[0]
      assert.equal(compact.split('、').filter(entry=>entry.startsWith('src/')).length,retained.length)
    }
    assert.deepEqual(messages.at(-1).content,[{type:'text',text:'请继续测试'}])
    assert.equal(JSON.stringify(turns),before)
  }
})
