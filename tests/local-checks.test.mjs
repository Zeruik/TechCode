import test from 'node:test'
import assert from 'node:assert/strict'
import {localCheck,localCheckEnabled} from '../src/local-checks.mjs'
import {execute} from '../src/actions.mjs'

test('count Unicode code points and distinguish blank lines from paragraphs',()=>{
  assert.deepEqual(JSON.parse(localCheck('TextStats','中文🙂\r\n\r\nHi world')),{
    characters:13,nonWhitespace:10,han:2,englishWords:2,lines:3,paragraphs:2})
  assert.equal(JSON.parse(localCheck('TextStats','')).paragraphs,0)
  assert.throws(()=>localCheck('TextStats','a'.repeat(150001)))
})
test('JSON errors do not leak fragments',()=>{
  assert.deepEqual(JSON.parse(localCheck('JsonCheck','{"x":1}')),{valid:true,root:'object'})
  const error=localCheck('JsonCheck','{\n"private":1,\n}')
  assert.equal(JSON.parse(error).line,2)
  const trailing=JSON.parse(localCheck('JsonCheck','{"list":[1,2,]}'))
  assert.equal(trailing.column,13)
  assert.match(trailing.reason,/多余的逗号/)
  assert.equal(JSON.parse(localCheck('JsonCheck','{"x":",]"}')).valid,true)
  assert.doesNotMatch(JSON.parse(localCheck('JsonCheck','{"a":,}')).reason||'',/多余的逗号/)
  assert(!error.includes('private'))
})
test('dispatch respects current builtin identity, disable and cancellation',async()=>{
  const row={builtin:true,id:'official',kind:'skill',name:'techcode-json-check'}
  const controller=new AbortController()
  const c={signal:controller.signal,mode:'review',skills:[row],skillCatalog:()=>[row],skillOptions:()=>({enabled:true,permitted:true})}
  const call={name:'JsonCheck',input:{text:'[]'}}
  assert(JSON.parse(await execute(c,call)).valid)
  assert(!localCheckEnabled({...c,worker:true},call.name))
  assert(!localCheckEnabled({...c,skills:[{id:'other'}]},call.name))
  await assert.rejects(execute({...c,skillOptions:()=>({enabled:false,permitted:true})},call))
  controller.abort()
  await assert.rejects(execute(c,call))
})
