import test from 'node:test'
import assert from 'node:assert/strict'
import {sample} from './context-pressure.mjs'
import {limitLoop} from '../src/context.mjs'
import {localMenu} from '../src/local-menu.mjs'

test('unread protection preserves evidence and late catalog reduction retains more history',()=>{
  const baseline=sample(false,'173ade','initial')
  const compact=sample(false,'173ade','auto')
  const protectedOnly=sample(true,'173ade','initial')
  const both=sample(true,'173ade','auto')
  assert.equal(baseline.visible,false)
  assert.equal(compact.visible,false)
  assert.equal(protectedOnly.visible,true)
  assert.ok(protectedOnly.budget.reduced>both.budget.reduced)
  assert.ok(both.visible)
  assert.equal(both.tools.length,2)
  assert.equal(both.messages.at(-1).content[0].text,'只列这两个编号。')
  assert.ok(both.budget.used<=3072)
})

test('pending multi-result batch stays byte exact or explicitly stops before dispatch',()=>{
  const request={role:'user',content:[{type:'text',text:'read'}]}
  const calls=['a','b'].map(id=>({type:'tool_use',id,name:'Read',input:{}}))
  const unread=calls.map(({id})=>({type:'tool_result',tool_use_id:id,content:'z'.repeat(5100)+id}))
  const messages=[request,{role:'assistant',content:calls},{role:'user',content:unread}]
  const saved=structuredClone(unread)
  assert.throws(()=>limitLoop(messages,{size:4096},100,true,{request,reasoning:new Map(),unread}),/未读工具结果过大/)
  assert.deepEqual(unread,saved)
})

test('permission switch builds a fresh menu, stale SelectTool cannot reintroduce a schema',()=>{
  const c={provider:'local',prompt:'Read',window:{size:4096}}
  const defs=['Read','Write','Other'].map(name=>({name,description:'x'.repeat(4600)}))
  const initial=localMenu(c,defs,[],'')
  initial.select({name:'Write'},initial.tools)
  assert.ok(initial.tools.some(t=>t.name==='Write'))
  const reduced=localMenu(c,defs.filter(t=>t.name!=='Write'),[],'')
  assert.throws(()=>reduced.select({name:'Write'},reduced.tools),/不可用/)
  assert.ok(!JSON.stringify(reduced.tools).includes('Write'))
})
