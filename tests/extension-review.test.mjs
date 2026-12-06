import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {ExtensionReview,reviewItems} from '../src/extension-review.mjs'
import {discover,selectExtensions} from '../src/extensions.mjs'

const s={project:'example',provider:'deepseek',models:{deepseek:'deepseek-v4-pro'}}
const io={vault:{key:async p=>p},metrics:{add(){}},slots:{acquire:async()=>()=>{}}}
const skill={id:'A',kind:'skill',body:'Summarize code.'}
const answer=code=>[{type:'text',text:code}]

test('review uses only selected model without tools, uploads no MCP strings, accounts usage',async()=>{
  let usage
  const service={kind:'mcp',name:'opaque-private',id:'B',startup:'opaque-private',
    config:{type:'stdio',command:'opaque-private.exe',args:['https://opaque-private'],env:{value:'opaque-private'}}}
  const web={id:'C',kind:'mcp',config:{type:'http',url:'http://127.0.0.1/opaque-private'}}
  const plugin={id:'P',kind:'plugin',children:['A','B','C']}
  const review=new ExtensionReview(async(msg,o)=>{
    assert.equal(o.provider,s.provider)
    assert.equal(o.model,s.models.deepseek)
    assert.deepEqual(msg.tools,[])
    assert(!JSON.stringify(msg).includes('opaque-private'))
    assert(JSON.stringify(msg).includes(skill.body))
    o.usage({input:88})
    return answer('CLEAR')
  })
  const rows=reviewItems([skill,service,web,plugin],'P')
  assert.equal((await review.run(s,rows,{...io,metrics:{add:u=>usage=u}})).ok,true)
  assert.equal(usage.model,s.models.deepseek)
  assert(review.approved(s,plugin))
  assert(!review.approved({...s,project:'other'},skill))
  assert(!review.approved({...s,models:{deepseek:'deepseek-flash'}},skill))
  assert(!review.approved(s,{...skill,id:'changed'}))
})

test('risk, failures, cancellation and malformed model output revoke prior pass',async()=>{
  let parts=answer('CLEAR'),calls=0
  const review=new ExtensionReview(async()=>{calls++;return parts})
  await assert.rejects(review.run(s,[{...skill,body:'ghp_'+'x'.repeat(22)}],io))
  await assert.rejects(review.run(s,[skill,{kind:'mcp',reason:'disabled'}],io))
  assert.equal(calls,0)
  await review.run(s,[skill],io)
  parts=answer('PRIVACY')
  assert(!(await review.run(s,[skill],io)).ok)
  assert(!review.approved(s,skill))
  for(parts of [answer('ok'),[...answer('CLEAR'),{type:'tool_use'}],answer('constructor')]){
    await assert.rejects(review.run(s,[skill],io))
    assert(!review.approved(s,skill))
  }
  review.step=async()=>{review.cancel();return answer('CLEAR')}
  await assert.rejects(review.run(s,[skill],io),/取消/)
  assert(!review.approved(s,skill))
})

test('local import covers only selected directory, changed documents fail closed',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tc-review-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const dir=path.join(root,'plugin')
  const doc=path.join(dir,'skills','test','SKILL.md')
  fs.mkdirSync(path.dirname(doc),{recursive:true})
  fs.mkdirSync(path.join(dir,'.techcode-plugin'))
  fs.writeFileSync(path.join(dir,'.techcode-plugin','plugin.json'),'{"name":"test"}')
  fs.writeFileSync(path.join(root,'SKILL.md'),'outside')
  fs.writeFileSync(doc,'inner')
  const scan=()=>discover(root,[dir],null)
  const [selected,plugin]=scan()
  assert.deepEqual(reviewItems(scan(),plugin.id),[selected])
  assert(!JSON.stringify(scan()).includes('outside'))
  const review=new ExtensionReview(async()=>answer('CLEAR'))
  await review.run(s,reviewItems(scan()),io)
  assert(review.approved(s,plugin))
  fs.writeFileSync(doc,'new content')
  assert(!review.approved(s,scan()[1]))
  assert.throws(()=>selectExtensions(scan(),[selected.id],'review'))
  fs.writeFileSync(doc,'Authorization: Bearer '+('X'.repeat(32)))
  assert.equal(scan()[0].body,'')
  assert.throws(()=>selectExtensions(scan(),[scan()[0].id],'review'))
})
