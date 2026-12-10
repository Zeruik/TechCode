import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {runAgent} from '../src/framework.mjs'

test('isolated staged route only accepts the exact named output and supplied chapter order',async()=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'word-route-'))
  const files=['techcode-drafts/qa/b.md','techcode-drafts/qa/a.md']
  fs.mkdirSync(path.dirname(path.join(project,files[0])),{recursive:true})
  for(const [i,file] of files.entries())fs.writeFileSync(path.join(project,file),'# '+i+'\n正文')
  try{
    for(const kind of ['wrong-order','wrong-dest','ordinary','steered']){
      const prompt=kind==='ordinary'?'请生成 report.docx':'/合并Word report.docx\n'+files.join('\n')
      let asks=0,insert=false
      await assert.rejects(runAgent({project,prompt,controller:new AbortController(),enableWordSections:true,
        mode:'review',provider:'openai',model:'gpt-6.2-astra',effort:'high',key:'sk-'+'G'.repeat(36),
        emit(){},hasInserts:()=>insert,ask:()=>{asks++;insert=true;return true},
        request:async(_url,{body})=>{
          const {tools}=JSON.parse(body)
          if(kind!=='ordinary')assert.deepEqual(tools.map(t=>t.name),['CreateOffice'])
          else assert(tools.some(t=>t.name==='Write'))
          const args=kind==='steered'?{}:{file_path:kind==='wrong-dest'?'unexpected.docx':'report.docx',sections:kind==='wrong-order'?[...files].reverse():files}
          return new Response('data: '+JSON.stringify({type:'response.completed',response:{output:[
            {type:'function_call',name:'CreateOffice',call_id:'fixture',arguments:JSON.stringify(args)}]}})+'\n\n')
        }}),/文件操作未完成/)
      assert.equal(asks,kind==='steered'?1:0)
      assert(!fs.existsSync(path.join(project,'report.docx')))
      assert(!fs.existsSync(path.join(project,'unexpected.docx')))
    }
  }finally{fs.rmSync(project,{recursive:true,force:true})}
})
