import {test} from 'node:test'
import assert from 'node:assert/strict'
import {proposeApi} from '../src/logic-api.mjs'
const c={provider:'openai',models:{openai:'gpt-6.2-astra'}}
const answer=output=>new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
test('API repair sends only the synthetic function problem, never attaches tools, rejects code calls',async()=>{
 const controller=new AbortController()
 const problem={arguments:['text'],original:'function demo(text) { return "," }',failures:[{input:['a;b'],expected:';'}]}
 const key='sk-'+'G'.repeat(36)
 let count=0
 const request=async(url,opts)=>{
  count++;assert.equal(new URL(url).hostname,'api.openai.com')
  const body=JSON.parse(opts.body)
  assert(!body.tools?.length);assert(!JSON.stringify(body).includes(key))
  assert(JSON.stringify(body).includes('a;b'))
  assert(!JSON.stringify(body).includes('workspace'))
  if(count===1)return answer([{type:'message',content:[{type:'output_text',text:'{"expression":"text.includes(\';\') ? \';\' : \',\'"}'}]}])
  return answer([{type:'function_call',name:'Read',call_id:'fixture',arguments:'{"file_path":"hidden"}'}])
 }
 assert.match(await proposeApi(c,problem,controller.signal,{key,request}),/return/)
 await assert.rejects(proposeApi(c,problem,controller.signal,{key,request}),/可测试/)
})