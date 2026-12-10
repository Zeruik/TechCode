import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {expectedFileTool,runAgent} from '../src/framework.mjs'

const draft='techcode-drafts/qa/chapter.md'
const docx='周报.docx'
const response=output=>new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
const tool=(name,args)=>[{type:'function_call',name,call_id:'fixture-'+name,arguments:JSON.stringify(args)}]
const say=text=>[{type:'message',content:[{type:'output_text',text}]}]

test('an explicit draft-only split never forces a Word file mentioned as future output',()=>{
  for(const [prompt,want] of [
    ['/分工 先只写分章草稿：供下轮生成 Word 周报.docx。',null],
    ['/team 仅撰写章节草稿，供下轮制作 PowerPoint。',null],
    ['/分工 写章节，再生成周报.docx。','CreateOffice'],
    ['生成周报.docx，不要封面。','CreateOffice']
  ])assert.equal(expectedFileTool({mode:'review',provider:'openai',prompt}),want,prompt)
})

test('draft-only split writes approved Markdown and rejects premature Office even if model requests it',async()=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'office-draft-phase-')),events=[]
  let lead=0,worker=0,approvals=0
  try{
    await runAgent({project,prompt:'/分工 先只写分章草稿：供下轮生成 Word 周报.docx。',controller:new AbortController(),
      mode:'review',provider:'openai',model:'gpt-6.2-astra',effort:'high',key:'sk-'+'K'.repeat(36),
      requireWordDraftReceipts:true,team:{enabled:true,provider:'openai',model:'gpt-6.1-sol',effort:'medium',limit:2},
      emit:e=>events.push(e),ask:q=>{approvals++;assert.equal(q.tool,'Write');return true},request:async(_url,{body})=>{
        const sent=JSON.parse(body)
        assert(!sent.tools.some(t=>t.name==='CreateOffice'))
        if(sent.model==='gpt-6.1-sol')return response(++worker===1?tool('Write',{file_path:draft,content:'# 周报章节\n复核完成。'}):say('已写入章节草稿。'))
        if(++lead===1)return response(tool('Delegate',{tasks:[{name:'周报章节',task:'写分章草稿。',files:[draft]}]}))
        if(lead===2)return response(tool('CreateOffice',{file_path:docx,paragraphs:['不应写入']}))
        return response(say('周报章已写入并核对。Word 成品留到下一轮。'.repeat(8)))
      }})
    assert.equal(approvals,1)
    assert.equal(lead,3)
    assert.equal(events.filter(e=>e.type==='worker').at(-1)?.worker.status,'done')
    assert(events.some(e=>e.type==='toolResult'&&e.failed&&e.text.includes('当前工具或参数不可用')))
    assert.equal(fs.readFileSync(path.join(project,draft),'utf8'),'# 周报章节\n复核完成。')
    assert(!fs.existsSync(path.join(project,docx)))
  }finally{fs.rmSync(project,{recursive:true,force:true})}
})
