import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {Store,preferenceError} from '../src/store.mjs'
import {Updates} from '../src/update.mjs'

function sample(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-settings-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const project=path.join(dir,'project')
  fs.mkdirSync(project)
  const old={project,projects:[project],models:{local:'sample'},provider:'local',mode:'read',
    access:'ask',wallpaper:'ridge',futureOption:'SyntheticPine92'}
  const file=path.join(dir,'preferences.json')
  return {dir,project,file,old}
}

test('invalid existing settings stop before startup can write migrations or create chat storage',t=>{
  const {dir,file,old,project}=sample(t)
  for(const raw of ['null','{"unfinished":"SyntheticPine92',...[
    {models:null},{models:[]},{models:'old'},{projects:{}},{projects:[null]},{project:4}
  ].map(fields=>JSON.stringify({...old,...fields}))]){
    fs.writeFileSync(file,raw)
    assert.throws(()=>new Store(dir,project),{code:'PREFERENCES_FORMAT',message:preferenceError})
    assert.equal(fs.readFileSync(file,'utf8'),raw)
    assert.deepEqual(fs.readdirSync(dir).sort(),['preferences.json','project'])
  }
})

test('a single-project legacy profile keeps its options, works after migration and grants no extra roots',t=>{
  const {dir,file,old,project}=sample(t)
  delete old.projects
  fs.writeFileSync(file,JSON.stringify(old))
  const store=new Store(dir,project)
  assert.equal(store.prefs.wallpaper,'shanshui')
  assert.deepEqual(store.prefs.projects,[])
  store.project(project)
  const next=new Store(dir,project)
  assert.deepEqual(next.prefs.projects,[project])
  assert.equal(next.prefs.models.local,'sample')
  assert.equal(next.prefs.futureOption,old.futureOption)
  assert.equal(next.prefs.mode,'read')
})

test('update rechecks saved settings, keeps the pending download on refusal and revalidates the package after repair',t=>{
  const {dir,file,old,project}=sample(t)
  fs.writeFileSync(file,JSON.stringify(old))
  const store=new Store(dir,project)
  const good=fs.readFileSync(file)
  const events=[]
  const updates=new Updates(dir,'1.0.0',e=>events.push(e),null,{target:'x64'})
  const pending={v:'1.0.1',hash:'a'.repeat(64),size:9000000}
  const installer=updates.fileFor(pending)
  fs.mkdirSync(path.dirname(installer),{recursive:true})
  fs.writeFileSync(installer,'partial')
  updates.ready={...pending,file:installer}
  const oldProgram=path.join(dir,'old-program.fixture')
  fs.writeFileSync(oldProgram,'retained')
  for(const raw of [null,JSON.stringify({...old,models:null}),'{']){
    if(raw===null)fs.unlinkSync(file)
    else fs.writeFileSync(file,raw)
    assert.throws(()=>updates.preflight(),{code:'PREFERENCES_FORMAT'})
    assert.equal(events.at(-1).update.error,preferenceError)
    assert.equal(events.at(-1).update.ready,true)
    assert(!JSON.stringify(events).includes(old.futureOption))
    assert.equal(store.prefs.models.local,'sample')
    assert.equal(fs.existsSync(file)?fs.readFileSync(file,'utf8'):null,raw)
  }
  fs.writeFileSync(file,good)
  assert.throws(()=>updates.preflight(),/下载文件已变更/)
  assert.equal(updates.ready,null)
  assert.deepEqual(fs.readFileSync(file),good)
  assert.equal(fs.readFileSync(oldProgram,'utf8'),'retained')
  assert.equal(fs.readFileSync(installer,'utf8'),'partial')
})
