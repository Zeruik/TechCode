import {test} from 'node:test'
import assert from 'node:assert/strict'
import {focusedMcp} from '../src/mcp-focus.mjs'
import {localMenu} from '../src/local-menu.mjs'
import {limitLoop,estimate} from '../src/context.mjs'

const service={tag:'test',name:'desk-fixture'}
const local={provider:'local',localService:{kind:'ollama'},mode:'review',window:{size:4096},services:[service]}
const prompt='请调用已选本地插件 desk-fixture 的只读工具 get_note_code 查询代码。只在回复中照抄收到的代码，别猜。'
const message=p=>[{role:'user',content:[{type:'text',text:p}]}]
const tool=name=>({name,description:'Read one fixture record',input_schema:{type:'object',properties:{},additionalProperties:false}})
const target=tool('mcp__test__get_note_code')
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
