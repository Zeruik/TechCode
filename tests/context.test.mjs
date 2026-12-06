import test from 'node:test'
import assert from 'node:assert/strict'
import {budgets,estimate,historyFor,limitLoop,windowFor} from '../src/context.mjs'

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
