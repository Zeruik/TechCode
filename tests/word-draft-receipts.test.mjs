import fs from 'node:fs'
import os from 'node:os'
import assert from 'node:assert/strict'
import path from 'node:path'
import {test} from 'node:test'
import {runAgent} from '../src/framework.mjs'
const model='gpt-6.2-astra',file='techcode-drafts/qa/chapter.md'
const say=text=>[{type:'message',content:[{type:'output_text',text}]}]
const tool=(name,args)=>[{type:'function_call',name,call_id:'test-'+name,arguments:JSON.stringify(args)}]
test('opt-in Word drafting requires a present, freshly verified write before reporting a worker complete',async()=>{
  for(const kind of ['ordinary','missing','old','changed','denied','malformed','written']){
    const project=fs.mkdtempSync(path.join(os.tmpdir(),'draft-receipts-')),events=[]
    const full=path.join(project,file)
    const content='# 独立章节\n核对完成'
    if(kind==='old'){fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,content)}
    let lead=0,worker=0,asks=0
    try{
      await runAgent({project,controller:new AbortController(),prompt:'/分工 先只派一个子 Agent 写入分章草稿。',mode:'review',provider:'openai',model,effort:'high',
        requireWordDraftReceipts:kind!=='ordinary',key:'sk-'+'F'.repeat(36),team:{enabled:true,provider:'openai',model:'gpt-6.1-sol',effort:'medium',limit:2},
        emit:e=>events.push(e),ask:q=>{asks++;assert.equal(q.summary.split(path.sep).join('/'),file);return kind!=='denied'},
        request:async(_url,{body})=>{
          const sent=JSON.parse(body)
          let output
          if(sent.model==='gpt-6.1-sol'){
            if(++worker===1&&['written','changed','denied','malformed'].includes(kind))
              output=tool('Write',{file_path:file,content:kind==='malformed'?'没有章标题':content})
            else{
              if(kind==='changed')fs.appendFileSync(full,'\n确认后的第三方改动')
              output=say('已经写入章节文件。')
            }
          }else if(++lead===1)output=tool('Delegate',{tasks:[{name:'资料章节',task:'必须写入分章草稿。',files:[file]}]})
          else output=say('已核对章节负责人的汇报。'.repeat(14))
          return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
        }})
      assert.equal(asks,['written','changed','denied','malformed'].includes(kind)?1:0)
      const final=events.filter(e=>e.type==='worker').at(-1)?.worker
      assert.equal(final.status,kind==='written'?'done':'error',kind)
      if(kind==='ordinary'){
        assert.match(final.result,/尚未核实分派的新文件已写入/)
        assert(!fs.existsSync(full))
      }
      if(kind==='written')assert.equal(fs.readFileSync(full,'utf8'),content)
      if(['missing','denied'].includes(kind))assert(!fs.existsSync(full))
      if(kind==='malformed')assert(fs.existsSync(full),'preserve the approved draft for repair, but do not report completion')
    }finally{fs.rmSync(project,{recursive:true,force:true})}
  }
})
