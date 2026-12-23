import test from 'node:test'
import assert from 'node:assert/strict'
import {homeRows,pickHome} from '../src/phone-home.mjs'
import {newDraft} from '../src/companion-scope.mjs'

test('group only tagged conversations, keeping projects, titles, active jobs and archives addressable',()=>{
  const row=(id,at,other={})=>({id,updated:at,phoneHome:at,title:'手机端',project:'A',...other})
  const archive=row('archive',500,{archived:1})
  const old=row('old',20,{updated:510,unread:true})
  const latest=row('latest',24,{updated:30})
  const manual=row('manual',undefined)
  const other=row('other',80,{project:'B'})
  const first=row('first',160,{standalone:true,project:'path1'})
  const next=row('second',240,{standalone:true,project:'path2'})
  const source=[old,next,archive,other,manual,first,latest]
  const saved=structuredClone(source)
  const rows=homeRows(source)
  assert.equal(rows.length,5)
  assert.deepEqual(rows.find(c=>c.id==='latest').older,[old])
  assert.equal(rows.find(c=>c.id==='latest').unread,true)
  assert.deepEqual(rows.find(c=>c.id==='second').older,[first])
  assert.ok(rows.includes(archive)&&rows.includes(other)&&rows.includes(manual))
  assert.equal(pickHome(source,c=>c.project==='A'),latest)
  assert.equal(pickHome(source,c=>c.standalone&&c.project==='path1'),first)
  assert.deepEqual(source,saved)
})

test('a stale start shortcut reopens the authorized inbox instead of allocating another directory',()=>{
  const record={id:'known',provider:'local'}
  const port={standalone:true,project:'key',valid:()=>true,home:()=>record,allowed:id=>id===record.id}
  const s={confirmed:true,all:true,control:true,ports:new Map([['key',port]])}
  const host={active:x=>x===s,store:{workspace:assert.fail}}
  const action={scopeId:'all',phoneHome:true}
  for(let i=0;i<100;i++)assert.deepEqual(newDraft(host,s,action),
    {project:'key',thread:{id:'known',provider:'local',phoneHome:true,project:'key',title:'手机端'}})
  assert.throws(()=>newDraft(host,{...s,control:false},action))
  assert.throws(()=>newDraft(host,s,{...action,scopeId:'private'}))
})
