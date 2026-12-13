import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {runAgent} from '../src/framework.mjs'

for(const [name,prompt,raw,expected,existing] of [
  ['named output in a new project','Create final.txt in this project','试验 站/final.txt','final.txt'],
  ['explicit subfolder across slashes','Write 试验 站\\final.txt','试验 站/final.txt','试验 站/final.txt'],
  ['a pre-existing namesake folder','Write final.txt','试验 站/final.txt','试验 站/final.txt','folder'],
  ['unknown basename','Write a report','试验 站/final.txt','试验 站/final.txt'],
  ['another named folder','Write final.txt in drafts','drafts/final.txt','drafts/final.txt'],
  ['never replace existing root file','Create final.txt','试验 站/final.txt','试验 站/final.txt','root']
])test('phone text approval targets '+name,async t=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-output-'))
  t.after(()=>fs.rmSync(parent,{recursive:true,force:true}))
  const project=path.join(parent,'试验 站')
  fs.mkdirSync(project)
  if(existing==='folder')fs.mkdirSync(path.join(project,'试验 站'))
  if(existing==='root')fs.writeFileSync(path.join(project,'final.txt'),'keep me')
  let approvals=0,calls=0
  await runAgent({project,companion:'paired-device',prompt,controller:new AbortController(),emit(){},
    mode:'review',provider:'openai',model:'gpt-6.2-astra',effort:'high',key:'sk-'+'Z'.repeat(36),
    ask:async q=>{
      approvals++
      assert.equal(q.tool,'Write')
      assert.equal(q.summary.replaceAll('\\','/'),expected)
      assert(!fs.existsSync(path.join(project,expected)))
      return true
    },request:async()=>{
      if(++calls>3)throw Error('unexpected retry')
      const output=calls===1?[{type:'function_call',call_id:'fixture-call',name:'Write',
        arguments:JSON.stringify({file_path:raw,content:'tested'})}]:
        [{type:'message',content:[{type:'output_text',text:'OK'}]}]
      return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
    }})
  assert.equal(approvals,1)
  assert.equal(fs.readFileSync(path.join(project,expected),'utf8'),'tested')
  if(existing==='root')assert.equal(fs.readFileSync(path.join(project,'final.txt'),'utf8'),'keep me')
})
