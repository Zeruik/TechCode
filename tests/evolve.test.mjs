import {test} from 'node:test'
import assert from 'node:assert/strict'
import {suggestSkills} from '../src/recommend.mjs'
import {Evolution} from '../src/evolve.mjs'

test('local matching works in Chinese and English, boosts relevant accepted uses only',()=>{
  const rows=['one','two','off','no'].map(id=>({kind:'skill',id,name:id+'-python',description:'检查中文图表'}))
  rows[2].reason='blocked'
  rows[3].kind='plugin'
  rows.push({kind:'skill',id:'extra',name:'screenshot',body:'python'})
  const stats={two:{accepted:2},extra:{uses:1000,accepted:500}}
  assert.deepEqual(suggestSkills(rows,'图表排版',stats).map(x=>x.id),['two','one'])
  assert.equal(suggestSkills(rows,'调试 Python',stats,1)[0].id,'two')
  assert.deepEqual(suggestSkills(rows,'',stats),[])
  assert.deepEqual(suggestSkills(rows,'rollup',stats),[])
  assert.deepEqual(suggestSkills(rows,'python sk-'+'x'.repeat(30)),[])
  assert.equal(suggestSkills([...rows,{kind:'skill',name:'xlsx',id:'X'}],'制作表格')[0].id,'X')
})
const draft={name:'inspect-tests',description:'为修改添加测试',body:'## 验证\n运行测试并核对变更。'}
const reply=d=>[{type:'text',text:JSON.stringify(d)}]
function setup(step){
  const t={id:'t',prompt:'补充单测',status:'done',accepted:1,model:'gpt-6.2-sol',items:[{kind:'text',content:'测试通过'}]}
  const c={id:'c',provider:'openai',turns:[t],project:'fixture'}
  const s={chat:c.id,project:c.project,current:c,provider:c.provider,models:{openai:'gpt-6.2-astra'}}
  const e=new Evolution(step),io={view:()=>s,vault:{key:async()=>''},slots:{acquire:async()=>()=>{}},metrics:{add(){}}}
  return {t,c,s,io,e,prepare:(...a)=>e.preview(c,t.id,...a)}
}
test('draft preview selects accepted answer only and is exactly what the original model receives',async()=>{
  let msg,opts,usage
  const {e,c,t,prepare,io}=setup(async(m,o)=>{msg=m;opts=o;o.usage({input:5});return reply(draft)})
  t.prompt+='\nSubject user@private.test\nsk-'+'x'.repeat(30)+'\n密码 abc\n〈引用〉\nunrelated quote\n〈引用结束〉'
  c.turns.unshift({prompt:'unrelated history'})
  t.files=['extra-report.txt']
  t.items.unshift({kind:'tool',text:'hidden tool data'},{kind:'text',content:'intermediate text'})
  t.items.push({kind:'text',worker:'W',content:'hidden worker data'})
  t.items[2].content+='\nD:\\Hidden\\secret\nhttps://private.test\nfixture\nextra-report.txt\n~~~\nhidden block\n~~~'
  io.metrics.add=u=>{usage=u}
  const p=prepare({name:draft.name,description:'执行测试',body:'---\nmeta: hidden\n---\n核对输出。\n姓名：私人姓名'},'包含失败处理\n123-456-7890')
  assert.equal(p.filtered,true)
  assert.deepEqual(JSON.parse(p.text),{任务:'补充单测',回复:'测试通过',旧版:{名称:draft.name,场景:'执行测试',步骤:'核对输出。'},反馈:'包含失败处理'})
  assert.deepEqual(await e.run(p.token,io),draft)
  assert.equal(msg.system,p.system)
  assert.equal(msg.messages[0].content[0].text,p.text)
  assert.deepEqual(msg.tools,[])
  assert.equal(opts.provider,c.provider)
  assert.equal(opts.model,t.model)
  assert.equal(usage.model,t.model)
  await assert.rejects(e.run(p.token,io))
})
test('unaccepted, cancelled, stale or wrong-provider previews cannot be used',async()=>{
  let calls=0,released=0
  const {e,t,s,prepare,io}=setup(async()=>{calls++;return reply(draft)})
  t.status='running'
  assert.throws(prepare)
  t.status='done';t.accepted=undefined
  assert.throws(prepare)
  t.accepted=2
  const first=prepare()
  let p=prepare()
  await assert.rejects(e.run(first.token,io))
  t.prompt='edited'
  await assert.rejects(e.run(p.token,io))
  p=prepare()
  io.slots.acquire=async()=>{s.provider='local';return ()=>released++}
  await assert.rejects(e.run(p.token,io))
  assert.equal(calls,0)
  assert.equal(released,1)
  s.provider='openai'
  io.slots.acquire=async()=>()=>released++
  e.step=async()=>{e.cancel();return reply(draft)}
  await assert.rejects(e.run(prepare().token,io),/取消/)
  assert.equal(released,2)
})
test('tool calls, malformed output, secrets, URL, path and reserved name fail closed',async()=>{
  let parts
  const {e,prepare,io}=setup(async()=>parts)
  const bad=[{body:'C:\\docs'}, {body:'abc@host.test'}, {body:'ghp_'+'z'.repeat(32)}, {description:'x\u202ey'}, {name:'../x'}, {name:'con'}, {extra:'unexpected'}]
  for(parts of [[{type:'text',text:'report'}],[...reply(draft),{type:'tool_use'}],...bad.map(v=>reply({...draft,...v}))]){
    await assert.rejects(e.run(prepare().token,io),/草稿/)
  }
})
