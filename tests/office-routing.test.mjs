import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {strFromU8,unzipSync} from 'fflate'
import {runAgent} from '../src/framework.mjs'

const filename='周报.docx'
const paragraphs=['# 现场验收','按约定复核 & 交班。']
const say=text=>[{type:'message',content:[{type:'output_text',text}]}]
const response=output=>new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')

test('Office routing can recover an omitted tool call without skipping the real write approval',async()=>{
  for(const approved of [false,true]){
    const project=fs.mkdtempSync(path.join(os.tmpdir(),'office-routing-'))
    const output=path.join(project,filename)
    let requests=0,approvals=0
    try{
      const run=()=>runAgent({project,prompt:'帮我生成周报.docx，不要封面。',controller:new AbortController(),
        emit(){},mode:'review',provider:'openai',model:'gpt-6.2-astra',effort:'high',
        key:'sk-'+'G'.repeat(36),
        ask:async q=>{
          approvals++
          assert.equal(q.tool,'CreateOffice')
          assert.equal(q.patch.after,paragraphs.join('\n'))
          assert(!fs.existsSync(output))
          return approved
        },request:async(_url,{body})=>{
          const sent=JSON.parse(body)
          if(++requests===1)return response(say('我不会写入。'))
          if(requests===2){
            assert.deepEqual(sent.tools.map(t=>t.name),['CreateOffice'])
            return response([{type:'function_call',call_id:'fixture-call',name:'CreateOffice',
              arguments:JSON.stringify({file_path:filename,paragraphs})}])
          }
          assert(approved)
          return response(say('已生成周报。'))
        }})
      if(approved){
        await run()
        const xml=strFromU8(unzipSync(fs.readFileSync(output))['word/document.xml'])
        assert.match(xml,/现场验收.*按约定复核 &amp; 交班。/)
        assert.equal((xml.match(/<w:p>/g)||[]).length,2)
      }else{
        await assert.rejects(run(),/文件操作未完成/)
        assert(!fs.existsSync(output))
      }
      assert.equal(approvals,1)
      assert.equal(requests,approved?3:2)
    }finally{fs.rmSync(project,{recursive:true,force:true})}
  }
})

test('a malformed slideshow can be corrected once before approval',async()=>{
  for(const outcome of ['correct','reject','invalid-again']){
    const project=fs.mkdtempSync(path.join(os.tmpdir(),'ppt-correction-'))
    const file_path='slides.pptx', output=path.join(project,file_path)
    let requests=0, approvals=0
    const run=()=>runAgent({project,prompt:'做个PPT，保存为 slides.pptx',controller:new AbortController(),
      emit(){},mode:'review',provider:'openai',model:'gpt-6.2-astra',key:'sk-'+'G'.repeat(36),
      ask:async()=>{approvals++;assert(!fs.existsSync(output));return outcome==='correct'},
      request:async(_url,{body})=>{
        requests++
        if(requests===3)return response(say('已完成'))
        const sent=JSON.parse(body)
        if(requests===2)assert.deepEqual(sent.tools.map(t=>t.name),['CreateOffice'])
        const slides=requests===1||outcome==='invalid-again'?['bad']:[{title:'验收',bullets:['完成']}]
        return response([{type:'function_call',call_id:'fixture-'+requests,name:'CreateOffice',arguments:JSON.stringify({file_path,slides})}])
      }})
    try{
      if(outcome==='correct')await run()
      else await assert.rejects(run(),/文件操作未完成/)
      assert.equal(fs.existsSync(output),outcome==='correct')
      assert.equal(requests,outcome==='correct'?3:2)
      assert.equal(approvals,outcome==='invalid-again'?0:1)
    }finally{fs.rmSync(project,{recursive:true,force:true})}
  }
})
