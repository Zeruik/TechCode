import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {ExtensionReview,keyFor,trustKey,onDemand} from '../src/extension-review.mjs'
import {useSkill,skillIndex} from '../src/on-demand.mjs'
import {Store} from '../src/store.mjs'
import {fullConsent} from '../src/full-consent.mjs'
import {grantKey} from '../src/grants.mjs'
import {execute} from '../src/actions.mjs'
import {fileKey} from '../src/paths.mjs'
import {ordinaryWrite} from '../src/ordinary-write.mjs'

const s={project:'sample',provider:'openai',models:{openai:'gpt-fixture'}}
const skill=(id,name=id,builtin=false)=>({kind:'skill',id,name,builtin,source:'TechCode',file:'/demo/'+id+'/SKILL.md',body:'Safe '+id,description:'Check documentation'})
const io={slots:{acquire:async()=>()=>{}},vault:{key:async()=>''},metrics:{add(){}}}
const wait=()=>new Promise(r=>setImmediate(r))
test('three concurrent reviews queue additional work and invalidate changed digests or contexts',async()=>{
  const queue=[],review=new ExtensionReview(()=>new Promise(done=>queue.push(done)))
  const rows=[1,2,3,4].map(i=>skill('s'+i))
  const tasks=rows.map(row=>review.run(s,[row],io))
  await wait()
  assert.equal(queue.length,3)
  assert.equal(review.status(s,rows[3]).checking,'queued')
  const stopped=assert.rejects(tasks[3],/取消/)
  review.cancel(s,rows[3].id)
  for(const done of queue)done([{type:'text',text:'CLEAR'}])
  await Promise.all([stopped,...tasks.slice(0,3)])
  assert.ok(review.approved(s,rows[0]))
  assert.ok(!review.approved({...s,project:'other'},rows[0]))
  assert.ok(!review.approved(s,{...rows[0],id:'new-digest'}))
  review.step=async()=>[{type:'text',text:'PRIVACY'}]
  await review.run(s,[rows[0]],io)
  assert.equal(review.permitted(s,rows[0]),false)
  assert.equal(review.permitted({...s,extTrust:[keyFor(s,rows[0].id)]},rows[0]),true)
  // An explicit trust binds exact content within the project, not the model.
  assert.equal(review.permitted({...s,autoExtReview:true,models:{openai:'another'},extTrust:[trustKey(s,rows[0].id)]},rows[0]),true)
  assert.equal(review.permitted({...s,autoExtReview:true,project:'other',extTrust:[trustKey(s,rows[0].id)]},rows[0]),false)
  const proposed=await review.run(s,[rows[0]],{...io,draft:true})
  assert.equal(proposed.body,'PRIVACY')
  assert.equal(review.permitted(s,rows[0]),false)
})
test('the initial prompt contains enabled skill names only; activation observes live permissions and exact content',async()=>{
  let rows=[skill('a','first',true),skill('b','second')]
  const c={project:'sample',skills:[],signal:new AbortController().signal,discover:()=>rows,skillCatalog:()=>rows,skillOptions:(_c,r)=>({enabled:onDemand({},r),permitted:true})}
  const index=skillIndex(c)
  assert(index.includes('first')&&!index.includes('second')&&!index.includes('Safe a')&&!index.includes('/demo'))
  assert.match(await useSkill(c,{name:'a'},(_s,_p,auto)=>assert.ok(auto)),/Safe a/)
  assert.equal(c.skills.length,1)
  await assert.rejects(useSkill(c,{name:'b'},(_s,_p,auto,q)=>{
    assert.equal(auto,false);assert.equal(q.skillBody,'Safe b');rows=[skill('a','first',true),skill('new','second')]
  }),/更改/)
  assert.equal(c.skills.length,1)
  assert(!onDemand({enabledSkills:['b']},rows[1]))
  await assert.rejects(useSkill({...c,worker:{}},{name:'a'},assert.fail))
})
test('an existing install without a default never inherits fresh-profile approval',()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'tc-perms-')),root=path.join(dir,'project')
  mkdirSync(root)
  const fresh=new Store(path.join(dir,'fresh'),root)
  fresh.newChat();assert.equal(fresh.prefs.access,'auto')
  fresh.change({freshAccess:'assist'});fresh.newChat();assert.equal(fresh.prefs.access,'assist')
  const legacy=path.join(dir,'legacy')
  mkdirSync(legacy)
  writeFileSync(path.join(legacy,'preferences.json'),JSON.stringify({project:root,chat:null,projects:[root],models:{local:''},provider:'local',mode:'review',access:'ask'}))
  const old=new Store(legacy,root)
  old.newChat();assert.equal(old.prefs.access,'ask')
  const recovered=path.join(dir,'recovered')
  mkdirSync(path.join(recovered,'chats'),{recursive:true})
  const noPreferences=new Store(recovered,root)
  noPreferences.newChat();assert.equal(noPreferences.prefs.access,'ask')
})
test('ordinary source edits can be automatic, while configurations, credentials, launchers and large removals still require review',()=>{
  const content={before:null,after:'const greeting = "hello";'}
  for(const n of ['src/widget.tsx','server/hello.py','docs/intro.md','styles/colors.css','examples/data.json'])assert(ordinaryWrite(n,content),n)
  for(const n of ['.github/workflows/release.js','package.json','folder/tsconfig.dev.json','manifest.json','credentials/p.txt','src/token.json',
    'requirements-dev.txt','scripts/start.js','vite.config.ts','node_modules/lib/c.js','foo.ps1','build.rs','sitecustomize.py','SKILL.md'])assert(!ordinaryWrite(n,content),n)
  assert(!ordinaryWrite('src/main.py',{before:null,after:'#!/usr/bin/env python\nprint(1)'}))
  assert(!ordinaryWrite('src/file.js',{before:'x'.repeat(3000),after:'x'}))
  assert(!ordinaryWrite('notes.txt',{before:null,after:'password="placeholder"'}))
  assert(!ordinaryWrite('notes.txt',{before:'password="placeholder"',after:'updated'}))
})
test('canceling every review in one project preserves a simultaneous review for another project',async()=>{
  const pending=[],review=new ExtensionReview((_q,{signal})=>new Promise((accept,reject)=>{
    signal.addEventListener('abort',()=>reject(Error('interrupted')),{once:true})
    pending.push(accept)
  }))
  const item=skill('same'),b={...s,project:'another'}
  const first=review.run(s,[item],io),second=review.run(b,[item],io)
  const a=assert.rejects(first,/取消/)
  await wait()
  review.cancel(s)
  pending[1]([{type:'text',text:'CLEAR'}])
  await Promise.all([a,second])
  assert.ok(!review.approved(s,item)&&review.approved(b,item))
})
test('MCP method consent binds the selected server digest, schema and expanded full scope',()=>{
  const chat={id:'chat',project:'sample',provider:'openai',options:{access:'full',fullGrant:fullConsent(s)}}
  const t={mode:'review',access:'full',model:'gpt-fixture'}
  const q={tool:'mcp__server__echo',methodKey:'a'.repeat(64),summary:'first'}
  assert.ok(grantKey(chat,t,q))
  assert.equal(grantKey(chat,t,q),grantKey(chat,t,{...q,summary:'different args'}))
  assert.notEqual(grantKey(chat,t,q),grantKey(chat,t,{...q,methodKey:'b'.repeat(64)}))
  assert.equal(grantKey({...chat,options:{access:'full'}},t,q),null)
  assert.notEqual(fullConsent(s),fullConsent({...s,folders:{sample:['a']}}))
  // Switching models does not widen the risk boundary, so the grant survives.
  assert.equal(fullConsent(s),fullConsent({...s,models:{openai:'another-model'}}))
})
test('old full and linked or worker file permissions change only after extended consent',async()=>{
  const project=mkdtempSync(path.join(os.tmpdir(),'tc-full-')),other=project+'-linked'
  mkdirSync(other)
  const file=path.join(project,'owned.md'),linked=path.join(other,'file.md')
  const c={project,mode:'review',worker:{},writeSet:new Set([fileKey(file)]),signal:new AbortController().signal,folders:[other],allowFull:()=>true,announce(){},auto(){},confirm:()=>false}
  const write=file_path=>({name:'Write',input:{file_path,content:'text'}})
  await assert.rejects(execute(c,write(file)))
  await execute({...c,allowExpanded:()=>true},write(file));assert.equal(readFileSync(file,'utf8'),'text')
  await assert.rejects(execute({...c,allowExpanded:()=>true},write(linked)))
  await assert.rejects(execute({...c,worker:null},write(linked)))
  assert.ok(!existsSync(linked))
  await execute({...c,worker:null,allowExpanded:()=>true},write(linked))
  assert.equal(readFileSync(linked,'utf8'),'text')
})

test('8K named skills past the first 24 remain discoverable, bounded and revocable',async()=>{
  const rows=Array.from({length:30},(_,i)=>skill('id-'+i,'技能【'+i+'】',true))
  let permitted=true
  const c={project:'sample',provider:'local',window:{size:8192},prompt:'请用技能【29】',skills:[],
    signal:new AbortController().signal,discover:()=>rows,skillCatalog:()=>rows,
    skillOptions:()=>({enabled:true,permitted})}
  assert.match(skillIndex(c),/id-29/)
  assert.doesNotMatch(skillIndex(c),/Safe|demo|id-0/)
  assert.equal((skillIndex({...c,prompt:rows.map(r=>r.name).join(' ')}).match(/id-/g)||[]).length,3)
  assert.doesNotMatch(skillIndex({...c,window:{size:32768}}),/id-29/)
  permitted=false
  assert.equal(skillIndex(c),'')
  await assert.rejects(useSkill(c,{name:'id-29'},assert.fail),/审核状态/)
  assert.equal(c.skills.length,0)
})

test('a small model gets a callable id for a late skill, never a name fallback to a duplicate',async()=>{
  const id='21c58bf1661c29b9873574f69033dfa4',name='版式核验-30'
  const rows=[...Array.from({length:29},(_,i)=>skill('other-'+i)),skill(id,name),skill('disabled',name)]
  const c={project:'sample',provider:'local',window:{size:8192},mode:'review',prompt:'使用已启用的「'+name+'」',
    skills:[],signal:new AbortController().signal,skillCatalog:()=>rows,discover:()=>rows,
    skillOptions:(_c,r)=>({enabled:r.id===id,permitted:r.id===id})}
  const index=skillIndex(c)
  const [hit]=JSON.parse(index.slice(index.indexOf('[')))
  assert.deepEqual(hit,{skill:name,UseSkill:{name:id}})
  assert.doesNotMatch(index,/disabled|demo|Safe/)
  await assert.rejects(useSkill(c,{name},assert.fail),e=>e.message.includes('Discover')&&
    e.message.includes(JSON.stringify(hit.UseSkill))&&!e.message.includes('disabled'))
  assert.equal(c.skills.length,0)
  await assert.rejects(useSkill(c,hit.UseSkill,(_s,_p,auto)=>{
    assert.equal(auto,true)
    c.skillOptions=()=>({enabled:false,permitted:false})
  }),/已更改/)
  assert.equal(c.skills.length,0)
  await assert.rejects(useSkill(c,{name},assert.fail),e=>!e.message.includes(id)&&!e.message.includes('disabled'))
  c.skillOptions=()=>({enabled:true,permitted:true})
  await assert.rejects(useSkill(c,{name},assert.fail),e=>!e.message.includes(id)&&!e.message.includes('disabled'))
  assert.equal(c.skills.length,0)
  assert.match(await useSkill(c,hit.UseSkill,(_s,_p,auto)=>assert.equal(auto,true)),/Safe 21c58b/)
  assert.deepEqual(c.skills.map(s=>s.id),[id])
})
