import test from 'node:test'
import assert from 'node:assert/strict'
import {updateNotes,effectiveNotes} from '../src/rolling-memory.mjs'
test('a previously loaded chat cannot reintroduce a note after a local erase',()=>{
  const t={id:'marked',prompt:'任务代号蓝鹭',end:1,status:'done',items:[]}
  const chat={id:'draft',project:'p',provider:'openai',turns:[t]}
  updateNotes(chat,t,{})
  const store={prefs:{},history:new Map([[chat.id,chat]]),notes:new Map([[chat.id,chat.notes]])}
  assert.match(effectiveNotes(store,chat).chatMemory,/蓝鹭/)
  assert.match(effectiveNotes(store,chat).shared,/蓝鹭/)
  store.prefs.noteBlocks={draft:{marked:'shared'}}
  assert.match(effectiveNotes(store,chat).chatMemory,/蓝鹭/)
  assert.doesNotMatch(effectiveNotes(store,chat).shared,/蓝鹭/)
  store.prefs.noteBlocks.draft.marked='all'
  assert.doesNotMatch(JSON.stringify(effectiveNotes(store,chat)),/蓝鹭/)
})
test('completed turns share task context only within their active project and respect manual budgets',()=>{
  const chat={project:'a',id:'1',provider:'openai',memory:'Private'}
  const turn={prompt:'项目代号青松，请只回复收到',status:'done',id:'turn',end:1,items:[{kind:'text',content:'private reply'}]}
  updateNotes(chat,turn,{})
  const store={prefs:{provider:'openai',memories:{a:'manual'}},history:new Map([['1',chat]]),notes:new Map([['1',chat.notes]])}
  const read=(p='a')=>effectiveNotes(store,{id:'2',project:p}).memory
  assert.match(read(),/青松/)
  assert.doesNotMatch(read(),/private|收到/i)
  assert.equal(read('b'),'')
  assert.equal(effectiveNotes(store,{project:'a',standalone:true}).memory,'')
  assert.match(effectiveNotes(store,chat).chatMemory,/private reply/)
  for(const fields of [{status:'error'},{status:'stopped'},{prompt:'密码不可保存'},{timer:true}])
    updateNotes(chat,{...turn,id:'bad',...fields},{})
  assert.equal(chat.notes.length,1)
  for(let i=0;i<120;i++)updateNotes(chat,{...turn,prompt:'消息'+i+'文'.repeat(100),id:String(i),end:i+2},{})
  store.notes.set('1',chat.notes)
  assert(read().length<=4000&&read().includes('消息119'))
  chat.memory='a'.repeat(4000)
  assert.equal(effectiveNotes(store,chat).chatMemory,chat.memory)
  chat.archived=1
  assert.equal(read(),'manual')
  delete chat.archived
  store.prefs.autoNotes=false
  assert.equal(read(),'manual')
})
