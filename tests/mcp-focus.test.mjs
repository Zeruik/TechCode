import {test} from 'node:test'
import assert from 'node:assert/strict'
import {focusedMcp,singleMcp} from '../src/mcp-focus.mjs'
import {localMenu} from '../src/local-menu.mjs'
import {limitLoop,estimate,executionWindow} from '../src/context.mjs'

const service={tag:'test',name:'desk-fixture'}
const local={provider:'local',localService:{kind:'ollama'},mode:'review',window:{size:4096},services:[service]}
const prompt='请调用已选本地插件 desk-fixture 的只读工具 get_note_code 查询代码。只在回复中照抄收到的代码，别猜。'
const message=p=>[{role:'user',content:[{type:'text',text:p}]}]
const tool=name=>({name,description:'Read one fixture record',input_schema:{type:'object',properties:{},additionalProperties:false}})
const target=tool('mcp__test__get_note_code')
test('local task budgets honor an explicit cap with missing or stale catalog info without raising smaller limits',()=>{
  const plan={provider:'local',model:'model1',localService:{model:'model1',context:4096}}
  assert.equal(executionWindow(plan).size,4096)
  const stale={size:16384,maxInput:3000,source:'old'}
  assert.equal(executionWindow({...plan,window:stale}).size,4096)
  assert.equal(executionWindow({...plan,window:stale}).maxInput,3000)
  assert.equal(stale.size,16384)
  for(const other of [{model:'model2'},{provider:'relay'},{localService:{context:0}}])
    assert.equal(executionWindow({...plan,...other,window:stale}),stale)
  assert.equal(executionWindow({...plan,window:{size:2048}}).size,2048)
})
test('explicit single calls are isolated even when other schemas fit, never infer this from a compound task',()=>{
  const single='请调用已选本地插件 desk-fixture 的工具 get_note_code，生成摘要。仅调用一次。只回复收到的编号。'
  const choose=p=>singleMcp({...local,prompt:p},[target])
  assert.equal(choose(single),target)
  for(const tail of ['然后生成文稿','如果需要','再来一次','以及其他插件','我想先了解风险','是否可以？'])
    assert.equal(choose(single+tail),null)
  assert.equal(choose(single.replace('desk-fixture','other')),null)
  assert.equal(choose(prompt),null)
})
test('a single output via an explicitly named one-tool service needs no internal method spelling',()=>{
  const pick=(prompt,opts={},tools=[target])=>singleMcp({...local,prompt,...opts},tools)
  const p='请用 desk-fixture 帮我出一份日报，把编号给我。'
  for(const text of [p,'让 desk-fixture 生成一份说明，告诉我编号就行。','帮我用 desk-fixture 做个草稿。',
    '请用 desk-fixture 插件做一份月报，把编号发我。','使用插件 desk-fixture 整理一张清单。',
    '帮我用 desk-fixture 做个合成验收报告，给我结果编号。','用 desk-fixture 制作一篇简报，回复摘要。'])
    assert.equal(pick(text),target,text)
  for(const text of ['帮我出一份日报','用 desk-fixture2 做个样本','不要用 desk-fixture 做个样本',
    '用 desk-fixture 做个示范可以吗','用 desk-fixture 帮我做两份资料','如果能用 desk-fixture 做个表',
    '用 desk-fixture 做个草稿并发出去','用 desk-fixture 做个草稿，保存文件','用 desk-fixture 写个教程怎么操作',
    '用 desk-fixture 做个草稿，再查一次','用 desk-fixture 做个表，然后改文件',p+'先让我确认。',
    '用 desk-fixture 做个简报吗','用 desk-fixture 做个草稿和一份总结','用 desk-fixture 出一份清单，回复后删除原件'])
    assert.equal(pick(text),null,text)
  assert.equal(pick(p,{},[target,tool('mcp__test__list_items')]),null)
  assert.equal(pick(p,{},[{...target,input_schema:{type:'object',required:['destination']}}]),null)
  assert.equal(pick(p,{},[tool('mcp__another__render')]),null)
  for(const opts of [{turns:[{},{}]},{files:[{}]},{provider:'other'},{mode:'read'},{skills:[{}]},
    {goal:{}},{services:[service,service]},{worker:true},{timer:true},{plan:true},{window:{size:8192}}])
    assert.equal(pick(p,opts),null,JSON.stringify(opts))
})
const catalog=[target,...Array.from({length:15},(_,i)=>({...tool('irrelevant'+i),description:'Read metadata only. '.repeat(28)}))]
const system='这是一项不需要猜测或云请求的本机只读测试。'.repeat(20)

test('qualified tool appears immediately when only the small-window reserve forces selection',()=>{
  const read=tool('Read')
  const defs=[read,target,tool('mcp__test__other_method')]
  const messages=message(prompt)
  const sys='s'.repeat(Math.floor((3072-estimate(defs)-estimate(messages)-120)/.35))
  assert.equal(focusedMcp({...local,prompt},defs,messages,sys),null)
  const menu=localMenu({...local,prompt},defs,messages,sys)
  assert.ok(menu.tools.includes(target))
  assert.ok(!menu.tools.includes(defs[2]))
  menu.steer('换个要求，读取文件')
  assert.ok(!menu.tools.includes(target))
  for(const p of [prompt+' 然后生成 Word',prompt.replace('desk-fixture','other')])
    assert.ok(!localMenu({...local,prompt:p},defs,messages,sys).tools.includes(target))
  assert.ok(!localMenu({...local,prompt},[read],messages,sys+'s'.repeat(900)).tools.includes(target))
})

test('only the explicitly named selected MCP schema can rescue a first local 4K turn',()=>{
  const m=message(prompt)
  assert.throws(()=>limitLoop(m,local.window,estimate(catalog)+estimate(system),true),/上下文/)
  assert.equal(focusedMcp({...local,prompt},catalog,m,system),target)
  assert.doesNotThrow(()=>limitLoop(m,local.window,estimate([target])+estimate(system),true))
  assert.equal(focusedMcp({...local,prompt},[target],m,system),null)
})

test('no hidden tool selection for normal, compound, attached, ambiguous or compatible endpoints',()=>{
  for(const p of ['帮我扫一下插件',prompt+' 然后生成 Word',prompt+' 工具 other_method',prompt.replace('desk-fixture','other'),prompt.replace('get_note_code','unknown')]){
    assert.equal(focusedMcp({...local,prompt:p},catalog,message(p),system),null,p)
  }
  for(const opts of [{window:{size:8192}},{localService:{kind:'compatible'}},{files:['file.txt']},{skills:[{}]},{turns:[{},{}]},{services:[service,service]},{goal:{state:'active'}}]){
    assert.equal(focusedMcp({...local,prompt,...opts},catalog,message(prompt),system),null,JSON.stringify(opts))
  }
})
