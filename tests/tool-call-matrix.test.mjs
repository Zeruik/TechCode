import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {strFromU8,unzipSync} from 'fflate'
import {modelStep} from '../src/gateway.mjs'
import {runAgent} from '../src/framework.mjs'

// The HTTP transports here are fixtures, not real service requests. The
// model translators, permissions, file creation and OOXML readback are real.
const stream=events=>new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
const models={openai:'gpt-6.2-astra',deepseek:'deepseek-flash',anthropic:'claude-sonnet-4-6',relay:'qa-custom'}
const opts=provider=>({model:models[provider],provider,key:'sk-'+(provider==='deepseek'?'0'.repeat(32):'Z'.repeat(36)),effort:'none',
  relay:provider==='relay'?'https://relay.example/v1':undefined})
const file='测试回执.docx',name='CreateOffice'
const args={file_path:file,paragraphs:['# 晨间交接','河道编号 Q-893，请核对。']}
const ok='正文已写入。'
const one=id=>({name,id,input:args})
const start=(index,tool)=>({type:'content_block_start',index,content_block:{type:'tool_use',...tool}})
const finish=reason=>[{type:'message_delta',delta:{stop_reason:reason}},{type:'message_stop'}]

function answer(provider,calls){
  if(provider==='openai'){
    const output=calls.length?calls.map(t=>({type:'function_call',name:t.name,call_id:t.id,arguments:JSON.stringify(t.input)})):
      [{type:'message',content:[{type:'output_text',text:ok}]}]
    return stream([{type:'response.completed',response:{output}}])
  }
  if(provider==='relay'){
    const message=calls.length?{tool_calls:calls.map(t=>({type:'function',id:t.id,
      function:{name:t.name,arguments:JSON.stringify(t.input)}}))}:{content:ok}
    return Response.json({choices:[{message,finish_reason:calls.length?'tool_calls':'stop'}]})
  }
  return calls.length?stream([...calls.map((t,i)=>start(i,t)),...finish('tool_use')]):
    stream([{type:'content_block_start',index:0,content_block:{type:'text',text:ok}},...finish('end_turn')])
}
const read=provider=>({messages:[{role:'user',content:'synthetic'}],tools:[{name,input_schema:{type:'object',properties:{}}}],model:models[provider]})
for(const provider of Object.keys(models)){
  test(provider+' cannot return two operations with one id, even if each is individually valid',async()=>{
    const request=async()=>answer(provider,[one('same'),one('same')])
    await assert.rejects(modelStep(read(provider),{...opts(provider),request,signal:new AbortController().signal},()=>{}),/模型响应不完整或工具参数无效/)
  })
  test(provider+' requires a complete Word approval and writes only the approved article',async t=>{
    for(const approved of [false,true]){
      const root=fs.mkdtempSync(path.join(os.tmpdir(),'tc-office-')),out=path.join(root,file)
      t.after(()=>{if(fs.existsSync(out))fs.unlinkSync(out);fs.rmdirSync(root)})
      const config=opts(provider)
      let asks=0,count=0
      const run=()=>runAgent({...config,project:root,mode:'review',prompt:'帮我生成测试回执.docx，不要封面。',
        emit(){},controller:new AbortController(),ask:async q=>{
          asks++
          assert.equal(q.tool,name)
          assert(!fs.existsSync(out))
          assert.match(q.patch.after,/Q-893/)
          return approved
        },request:async(url,options)=>{
          const sent=JSON.parse(options.body)
          assert(!options.body.includes(config.key))
          if(provider==='relay')assert.equal(new URL(url).host,'relay.example')
          if(!count++)assert(sent.tools.some(t=>(t.name||t.function?.name)===name))
          assert(count<=2)
          return answer(provider,count===1?[one('one')]:[])
        }})
      if(approved){
        await run()
        const xml=strFromU8(unzipSync(fs.readFileSync(out))['word/document.xml'])
        assert.match(xml,/晨间交接.*河道编号 Q-893，请核对。/)
        assert.equal((xml.match(/<w:p>/g)||[]).length,2)
      }else{
        await assert.rejects(run(),/文件操作未完成/)
        assert(!fs.existsSync(out))
      }
      assert.equal(asks,1)
    }
  })
}
for(const [label,blocks,reason] of [
  ['replacing an already started block',[start(0,one('a')),start(0,one('b'))],'tool_use'],
  ['sparse block ids',[start(9,one('c'))],'tool_use'],
  ['contradictory stop reason',[start(0,one('a'))],'end_turn'],
  ['tool payload after the block ended',[start(0,one('e')),{type:'content_block_stop',index:0},
    {type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:'{}'}}],'tool_use']
])test('Messages API rejects '+label,async()=>{
  const request=async()=>stream([...blocks,...finish(reason)])
  await assert.rejects(modelStep(read('deepseek'),{...opts('deepseek'),request,signal:new AbortController().signal},()=>{}),/模型响应不完整或工具参数无效/)
})

test('an Office repair round cannot silently execute an unsolicited write instead',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tc-office-')),proposals=[],menus=[]
  const out=path.join(root,'unexpected.txt')
  t.after(()=>{if(fs.existsSync(out))fs.unlinkSync(out);fs.rmdirSync(root)})
  await assert.rejects(runAgent({...opts('deepseek'),project:root,mode:'review',prompt:'帮我生成测试回执.docx，不要封面。',
    emit(){},controller:new AbortController(),ask:async q=>{proposals.push(q.tool);return true},
    request:async(url,options)=>{
      const sent=JSON.parse(options.body)
      menus.push(sent.tools.map(t=>t.name))
      if(menus.length>2)throw Error('end fixture')
      return answer('deepseek',menus.length===1?[]:[{name:'Write',id:'other',input:{file_path:'unexpected.txt',content:'not requested'}}])
    }}))
  assert(menus[0].includes('Write')&&menus[0].includes(name))
  assert.deepEqual(menus[1],[name])
  assert.deepEqual(proposals,[])
  assert(!fs.existsSync(out))
})
