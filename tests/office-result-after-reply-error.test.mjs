import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Jobs} from '../src/jobs.mjs'
import {strFromU8,unzipSync} from 'fflate'

const filename='交接.docx'
const response=output=>new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')

test('a reply failure reports an already approved and still present Word file without claiming the whole request done',async()=>{
  for(const state of ['saved','removed','none']){
    const project=fs.mkdtempSync(path.join(os.tmpdir(),'office-after-empty-reply-'))
    const file=path.join(project,filename),key='sk-'+'D'.repeat(36)
    const turn={id:'turn',items:[],prompt:'请先处理附件。然后生成 Word 文件 交接.docx，不要封面。',mode:'review',provider:'openai',model:'gpt-6.2-astra',effort:'high'}
    const chat={id:'chat',project,turns:[turn]}
    let steps=0,approvals=0
    try{
      const job=new Jobs({save(){}},()=>{
        if(!job.pending.size)return
        const {answer,question}=job.pending.values().next().value
        assert.equal(question.tool,'CreateOffice');assert(!fs.existsSync(file))
        approvals++;answer(true)
      },async()=>{
        if(++steps===1&&state!=='none')return response([{type:'function_call',call_id:'fixture',name:'CreateOffice',
          arguments:JSON.stringify({file_path:filename,paragraphs:['已经确认交接。']})}])
        if(state==='removed')fs.unlinkSync(file)
        return response([])
      })
      job.launch(chat,key)
      await job.done
      assert.equal(turn.status,'error',state)
      assert.equal(approvals,state==='none'?0:1,state)
      if(state==='saved'){
        assert.match(turn.error,/文档已生成/)
        assert.match(turn.error,/先打开成品/)
        const xml=strFromU8(unzipSync(fs.readFileSync(file))['word/document.xml'])
        assert.match(xml,/已经确认交接。/)
        assert.equal(steps,2)
      }else{
        assert.match(turn.error,/未返回可显示/)
        assert.doesNotMatch(turn.error,/文档已生成/)
        assert(!fs.existsSync(file))
      }
    }finally{fs.rmSync(project,{recursive:true,force:true})}
  }
})
