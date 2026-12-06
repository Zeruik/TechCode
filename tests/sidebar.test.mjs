import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {sidebarLists,reorder} from '../src/sidebar-state.mjs'
import {taskNotices,clockText} from '../src/companion-state.mjs'
import {Store} from '../src/store.mjs'

test('chronological and manual orders respect projects, pinning and archives',()=>{
  const prefs={projects:['Z','C','B','A'],pins:{A:true}}
  const history=[
    {id:'old',project:'A',updated:10,pinned:true},{id:'new',project:'A',updated:11},
    {id:'z',project:'Z',updated:9},{id:'x',project:'B',archived:true,updated:12},
    {id:'p',standalone:true,pinned:true},{id:'l',standalone:true},
  ]
  const read=key=>sidebarLists(prefs,history).get(key)?.map(i=>i.id)
  assert.deepEqual(read('projects'),['Z','B','C'])
  assert.deepEqual(read('pinnedProjects'),['A'])
  assert.deepEqual(read('pin'),['p'])
  assert.equal(read('chat:B'),undefined)
  assert.deepEqual(read('chat:A'),['new','old'])
  for(const target of ['z','x','l','old']){
    assert.throws(()=>reorder(prefs,history,{group:'chat:A',id:'old',target}))
  }
  Object.assign(prefs,reorder(prefs,history,{group:'chat:A',id:'new',target:'old',after:true}))
  history[1].updated=999
  history.push({id:'added',project:'A',updated:13})
  assert.deepEqual(read('chat:A'),['added','old','new'])
  prefs.sideManual=false
  assert.deepEqual(read('chat:A'),['new','added','old'])
})

test('existing project pins migrate once, archives stay closed and pending workers stop on restart',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sidebar-'))
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}))
  const project=path.join(dir,'a')
  fs.mkdirSync(project)
  const boot=()=>new Store(path.join(dir,'data'),project)
  const s=boot()
  s.select('local','test-model')
  const c=s.begin('hello',[])
  c.pinned=true
  Object.assign(c.turns[0],{workers:[{status:'approval'},{status:'done',end:1}],items:[{kind:'tool'}]})
  s.save(c)
  const s2=boot(),v=s2.get(c.id),turn=v.turns[0]
  assert.equal(s2.prefs.pins[project],true)
  assert.equal(v.pinned,false)
  assert.deepEqual(turn.workers,[{status:'stopped',end:turn.end},{status:'done',end:1}])
  assert.equal(turn.items[0].end,turn.end)
  s2.change({pins:{[project]:false}})
  s2.save({...v,archived:Date.now(),pinned:true})
  const s3=boot()
  assert.equal(s3.prefs.chat,null)
  assert.equal(s3.prefs.pins[project],false)
  assert.throws(()=>s3.open(c.id))
  assert.throws(()=>s3.begin('hello',[],{},s2.prefs))
})

test('task notices prioritize confirmation, minimize metadata, redact secrets and never duplicate live jobs',()=>{
  const secret='sk-'+'D'.repeat(44)
  const pool=[{id:'a',turn:'1',start:0,status:'running',title:secret,project:'private',reason:'private'},
    {id:'b',turn:'2',start:20,status:'approval',title:'A title',reply:secret,workers:['private']}]
  const hidden=taskNotices(pool,{id:'a',turn:'prev'},false)
  assert.deepEqual(hidden.map(r=>r.turn),['2','1'])
  for(const row of hidden)assert.equal(row.title+row.text,'')
  const shown=taskNotices(pool,{id:'c',turn:'3',reply:'OK'},true)
  assert.equal(shown[0].title,'A title')
  assert.equal(shown.at(-1).text,'OK')
  assert(!JSON.stringify(shown).includes(secret))
  assert(!JSON.stringify(shown).includes('private'))
  assert.equal(clockText(10,0),'00:00')
  assert.equal(clockText(0,3601000),'1:00:01')
  assert.equal(clockText(undefined),'')
})
