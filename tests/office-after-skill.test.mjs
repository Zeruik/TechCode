import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {expectedFileTool,runAgent} from '../src/framework.mjs'
import {strFromU8,unzipSync} from 'fflate'

const c={mode:'review',provider:'local'}
const cmd='先加载内置文档技能，再生成核对记录.docx，不要封面。'
test('an explicit Office action after loading a skill keeps the trailing layout omission local to that action',()=>{
  for(const prompt of [cmd,'请先引用 Office 技能，然后制作 PowerPoint，不要动画。','请先使用文档技能后再导出 Excel，无需插入图表。'])
    assert.equal(expectedFileTool({...c,prompt}),'CreateOffice',prompt)
  for(const prompt of [
    '先加载 PPT 技能，再生成 notes.md，不要封面。','先加载 Word 技能，再讨论怎么生成 DOCX，不要封面。',
    '先加载文档技能，再生成 Word 之前只给提纲，不要封面。','先加载文档技能，再生成 Word 之前只给提纲。','先加载文档技能，如果确认再生成 Word，不要封面。',
    '先加载文档技能，再生成 Word，但不要写入磁盘','不要加载文档技能，再生成 Word，不要封面。',
    '先加载文档技能，再生成 Word，不要封面。等我确认后再执行'
  ])assert.equal(expectedFileTool({...c,prompt}),null,prompt)
})
test('loaded skill and explicit Office sequence writes the precise approved Chinese sentence',async()=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'office-skill-then-'))
  const name='核对记录.docx',target=path.join(project,name),body='交接编号是二十九。'
  const say=text=>[{type:'message',content:[{type:'output_text',text}]}]
  const row={kind:'skill',id:'tc-docs',name:'documents',file:'techcode://skills/documents',body:'只使用 CreateOffice。',builtin:true}
  let steps=0,approvals=0
  const events=[]
  try{
    await runAgent({project,prompt:cmd+' 正文原样写入：\u201c'+body+'\u201d',mode:'review',provider:'openai',model:'gpt-6.2-astra',
      key:'sk-'+'G'.repeat(36),effort:'high',controller:new AbortController(),
      skillOptions:()=>({enabled:true,permitted:true}),skillCatalog:()=>[row],discover:()=>[row],
      emit:e=>events.push(e),ask:async q=>{
        assert(events.some(e=>e.type==='loadedSkill'&&e.ref.id===row.id))
        assert.equal(q.tool,'CreateOffice');assert.equal(q.patch.after,body);assert(!fs.existsSync(target))
        approvals++;return true
      },request:async(_url,{body:raw})=>{
        const sent=JSON.parse(raw)
        let output
        if(++steps===1)output=[{type:'function_call',call_id:'use',name:'UseSkill',arguments:'{"name":"tc-docs"}'}]
        else if(steps===2)output=say('我不知道怎么做。')
        else if(steps===3){
          assert.deepEqual(sent.tools.map(t=>t.name),['CreateOffice'])
          output=[{type:'function_call',call_id:'make',name:'CreateOffice',arguments:JSON.stringify({file_path:name,paragraphs:[body.slice(0,-1)]})}]
        }else output=say('已写入。')
        return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
      }})
    assert.equal(approvals,1);assert.equal(steps,4)
    const xml=strFromU8(unzipSync(fs.readFileSync(target))['word/document.xml'])
    assert.equal((xml.match(/<w:p>/g)||[]).length,1)
    assert(xml.includes('>'+body+'</w:t>'))
  }finally{fs.rmSync(project,{recursive:true,force:true})}
})
