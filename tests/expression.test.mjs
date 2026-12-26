import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import {atStart,expressionChange,responseGuidance,feedback,expressionName} from '../src/expression.mjs'
import {discover,selectExtensions} from '../src/extensions.mjs'
import {onDemand} from '../src/extension-review.mjs'

const source=fs.readFileSync(new URL('../assets/builtin/techcode-plain-language/SKILL.md',import.meta.url),'utf8')
const rules=['ZH','EN'].map(k=>source.split(/\r?\n/).find(l=>l.startsWith(k+' ')).slice(3))

test('brief style is on by default, updated for the next run only, and scoped to the named project',()=>{
  const chat={project:'docs'}
  let p={projects:['docs','code']}
  assert.equal(atStart(p,chat),'brief')
  p={...p,...expressionChange(p,{project:'docs',style:'handoff'})}
  assert.equal(atStart(p,{project:'code'}),'brief')
  assert.equal(atStart(p,{...chat,standalone:true}),'brief')
  const start=atStart(p,chat)
  p=JSON.parse(JSON.stringify({...p,...expressionChange(p,{enabled:false})}))
  assert.equal(atStart(p,chat),null)
  assert.equal(start,'handoff')
  p={...p,...expressionChange(p,{enabled:true})}
  assert.equal(atStart(p,chat),'handoff')
  assert.throws(()=>expressionChange(p,{enabled:'false'}))
  assert.throws(()=>expressionChange(p,{enabled:true,style:'formal',project:'docs'}))
  assert.throws(()=>expressionChange(p,{project:'other',style:'brief'}))
  assert.throws(()=>expressionChange(p,{project:'docs',style:'__proto__'}))
  assert.equal(atStart(p,{project:'toString'}),'brief')
})

test('guidance selects only fixed local language, task and tone phrases',()=>{
  const cn={deliveryStyle:'handoff',prompt:'进度怎样？SensitiveMarker'}
  const en={deliveryStyle:'formal',prompt:'Give a status update on SensitiveMarker'}
  for(const c of [cn,en]){
    const s=responseGuidance(c,rules)
    assert.ok(s.length&&s.length<275)
    assert.doesNotMatch(s,/SensitiveMarker/)
    assert.equal(responseGuidance({...c,provider:'deepseek'},rules),responseGuidance({...c,provider:'local'},rules))
    for(const patch of [{deliveryStyle:null},{deliveryStyle:'invalid'},{worker:{}},{timer:true},{textTeam:true},{chatSearch:true},
      {goal:{verifyOnly:true}},{wordRequest:{}},{prompt:'只输出代码'},{prompt:'return only JSON'},{prompt:'Repeat this verbatim'}])
      assert.equal(responseGuidance({...c,...patch},rules),'')
  }
  assert.match(responseGuidance(cn,rules),/还.*确认。交接/)
  assert.match(responseGuidance(en,rules),/checking.*formal/)
  assert.match(responseGuidance({...cn,prompt:'起草一封邮件'},rules),/收件人/)
  assert.match(responseGuidance({...en,prompt:'you were wrong'},rules),/disagree/)
})

test('a local or project skill cannot shadow the built-in communication layer',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'tc-guidance-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  for(const title of [expressionName,'TeCHcode_PLAIN_Language']){
    const file=path.join(tmp,'project','.techcode','skills','copy','SKILL.md')
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,'---\nname: '+title+'\n---\nPRIVATE_TEST\n')
    const rows=discover(path.join(tmp,'project'),[],path.join(tmp,'home'),path.join(tmp,'shared'))
    const match=rows.find(x=>x.name===title)
    assert.match(match.reason,/重名/)
    assert.equal(match.body,'')
    assert.equal(onDemand({enabledSkills:[match.id]},match),false)
    assert.throws(()=>selectExtensions(rows,[match.id],'read'))
  }
})

test('new tool receipts contain counts only, never infer success from text or announce the same tool twice',()=>{
  const next=feedback(),items=[
    {id:'a',kind:'tool',done:true,summary:'PRIVATE',failed:true},
    {id:'b',kind:'tool',done:true,denied:true,failed:true},
    {id:'c',kind:'tool',done:false},
    {id:'d',kind:'text',done:true,content:'已全部完成'}
  ]
  assert.equal(next(items),'\n新增工具回执（成功／失败／拒绝） 0/1/1。')
  assert.equal(next(items),'')
  items[2].done=true
  assert.equal(next(items,true),'\nNew tool receipts (success / failure / denied): 1/0/0.')
  assert.equal(next([...items,...items]),'')
  const other=feedback()
  assert.match(other(items),/1\/1\/1/)
})

test('editing and status requests avoid canned tool and delivery text',()=>{
  const reply=prompt=>responseGuidance({deliveryStyle:'brief',prompt},rules)
  for(const [n,lang] of rules.entries()){
    assert(lang.length>15&&lang.length+3<=180,n)
    assert.doesNotMatch(lang,/工具返回|receipt/iu)
  }
  assert.match(reply('给客户写简短通报'),/收件人/)
  assert.match(reply('Edit an email to the client'),/edited text alone/)
  assert.match(reply('What is the status update'),/checking/)
  assert.match(reply('给新手两步教程'),/界面原词/)
  assert.match(reply('Return a status update for incident E-71'),/promises/)
  assert.doesNotMatch(reply('Report error E-71 exported in a client email'),/E-71|diagnostic/)
})

test('an unverified desktop action is not described as success or failure to the next model request',()=>{
  for(const failed of [true,false]){
    for(const english of [true,false]){
      const next=feedback(),item={id:'a',kind:'tool',tool:'Computer',unconfirmed:true,summary:'private desktop',failed}
      assert.equal(next([item],english),'')
      item.done=true
      const summary=next([item],english)
      assert.match(summary,english?/unconfirmed/i:/未确认/)
      assert.doesNotMatch(summary,/private desktop|1\/0\/0|0\/1\/0/)
      assert.equal(next([item],english),'')
    }
  }
})

test('the optional language comparison is offline by default with a fixed bilingual holdout',async()=>{
  const {execFileSync}=await import('node:child_process')
  const s=execFileSync(process.execPath,['tools/expression-lab.mjs'],{encoding:'utf8'})
  const data=JSON.parse(s.slice(0,s.lastIndexOf('\n36 isolated turns')))
  assert.equal(data.matrix.length,12)
  assert.equal(data.model,'qwen3.5:4b')
  for(const row of data.matrix){
    assert.equal(row.prompts.length,3)
    assert.equal(row.prompts[0]===row.prompts[2],row.exact)
    assert(!row.prompts.some(s=>s.includes(row.prompt)))
  }
  assert.match(s,/No model contacted\. Manifest [a-f0-9]{64}/)
})

test('pending readbacks are differentiated from failed requests without prompting for another write',()=>{
  const check=prompt=>responseGuidance({deliveryStyle:'brief',prompt},rules)
  const cn=check('副本写完后连接断开，没读到文件，还要再写一次吗？')
  const en=check('The copy operation returned but the connection was lost before verification. What now?')
  assert.match(cn,/只读核对/)
  assert.match(en,/read-only/i)
  assert.ok(cn.length<240&&en.length<275)
  assert.doesNotMatch(check('I am disconnected on the train.'),/read-only/i)
  assert.doesNotMatch(check('修改邮件，副本已写完，回读失败。'),/只读核对/)
  assert.doesNotMatch(check('写入明确失败，排查原因。'),/只读核对/)
  assert.doesNotMatch(check('副本写入后回读成功，内容一致。'),/只读核对/)
  assert.doesNotMatch(check('The copy was verified by readback. Summarize it.'),/read-only/i)
  assert.match(check('已发出点击，回读还在路上。'),/只读核对/)
  assert.match(check('I clicked Save and have no readback yet.'),/read-only/i)
  assert.equal(check('回读失败，点击是否已送达？只回复 JSON'),'')
})
