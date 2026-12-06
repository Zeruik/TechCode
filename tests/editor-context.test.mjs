import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {Store} from '../src/store.mjs'
import {editorContext} from '../src/editor.mjs'
import {execute} from '../src/actions.mjs'
import {historyFor} from '../src/context.mjs'
import {Scheduler} from '../src/jobs.mjs'

function fixture(){
  fs.mkdirSync('qa',{recursive:true})
  const base=fs.realpathSync(fs.mkdtempSync('qa/tab-'))
  const a=path.join(base,'A'),b=path.join(base,'B')
  for(const root of [a,b]){
    fs.mkdirSync(root)
    fs.writeFileSync(path.join(root,'same.js'),'// '+path.basename(root))
  }
  const store=new Store(path.join(base,'Data'),a)
  store.select('local','test-model')
  return {a,b,store}
}

test('An IDE chat stays in the selected folder, without inheriting trust or the last chat in another folder',()=>{
  const {a,b,store}=fixture()
  store.change({access:'full'})
  const prior=store.begin('first',[])
  store.project(a,true)
  assert.equal(store.prefs.chat,prior.id)
  store.newInWorkspace(a)
  assert.equal(store.prefs.chat,null)
  assert.equal(store.prefs.project,a)
  assert.equal(store.prefs.access,'auto')
  store.project(b,true)
  assert.throws(()=>store.open(prior.id,b))
  assert.throws(()=>store.open(prior.id,a))
  assert.throws(()=>store.newInWorkspace(a))
  assert.equal(store.begin('second',[]).turns.length,1)
  store.open(prior.id)
  assert.equal(store.prefs.project,a)
  store.newChat()
  assert.ok(store.prefs.standalone)
  assert.notEqual(store.prefs.project,a)
})

test('Only safe, relative tab names and the save status pass through, scoped to one project and turn',()=>{
  const {a,b}=fixture()
  const tab={project:a,name:'same.js',dirty:true,content:'not sent'}
  const editor=editorContext(a,tab)
  assert.deepEqual(editor,{project:a,name:'same.js',dirty:true})
  assert.deepEqual(editorContext(a,{project:a}),{project:a})
  assert.equal(editorContext(a),undefined)
  assert.throws(()=>editorContext(b,tab))
  for(const name of ['.env','../B/same.js','.',path.join(a,tab.name),'sk-'+'A'.repeat(40)])
    assert.throws(()=>editorContext(a,{...tab,name}))
  const t={prompt:'test',editor,items:[],status:'done'}
  const result=historyFor([t,{prompt:'next'}],{size:64000},0)
  assert.match(JSON.stringify(result.messages),/same.js/)
  assert.doesNotMatch(JSON.stringify(result.messages),/not sent/)
})

test('Write/Edit cannot overwrite a dirty buffer, including edits made while awaiting approval',async()=>{
  const {a}=fixture()
  let dirty=true
  const file=path.join(a,'same.js')
  const c={project:a,mode:'review',isDirty:full=>full===file&&dirty,signal:new AbortController().signal,
    announce(){},confirm(){dirty=true;return true}}
  await assert.rejects(execute(c,{name:'Write',input:{file_path:'same.js',content:'discard'}}),/未保存/)
  dirty=false
  await assert.rejects(execute(c,{name:'Edit',input:{file_path:'same.js',old_string:'A',new_string:'X'}}),/未保存/)
  assert.equal(fs.readFileSync(file,'utf8'),'// A')
})

test('Switching folders while a turn is running does not retarget its insert or queued tab',async()=>{
  const {a,b,store}=fixture()
  const editor=editorContext(a,{project:a,name:'same.js'})
  const seen=[]
  const agent=async({project,prompt,editor,steer})=>{
    seen.push({project,prompt,editor,updates:steer()})
    return {session:'one'}
  }
  const scheduler=new Scheduler(store,()=>{},null,agent)
  const chat=store.begin('one',[])
  const turn=chat.turns.at(-1).id
  scheduler.enqueue(chat,'')
  scheduler.follow(chat.id,turn,'queue','temporary',null,editor)
  const item=chat.followups[0].id
  scheduler.follow(chat.id,turn,'edit','file status',item)
  scheduler.follow(chat.id,turn,'promote','obsolete draft',item)
  assert.equal(chat.followups.length,0)
  assert.equal(chat.turns[0].inserts[0].text,'file status')
  assert.throws(()=>scheduler.follow(chat.id,turn,'edit','another',item))
  scheduler.follow(chat.id,turn,'queue','two',null,editor)
  store.project(b)
  await new Promise(r=>setImmediate(r))
  assert.equal(store.prefs.project,b)
  assert.equal(store.prefs.chat,null)
  assert.equal(seen.length,2)
  assert.match(seen[0].updates,/same\.js/)
  assert.equal(seen[1].project,a)
  assert.deepEqual(seen[1].editor,editor)
})
