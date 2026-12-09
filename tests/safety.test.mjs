import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {Store} from '../src/store.mjs'
import {inside,toolCheck} from '../src/paths.mjs'
import {validateKey,validateModel} from '../src/providers.mjs'
import {checkCloud} from '../src/models.mjs'

function fixture(){
  fs.mkdirSync('qa',{recursive:true})
  const temp=fs.mkdtempSync(path.resolve('qa/bounds-'))
  const root=path.join(temp,'项目'),outside=path.join(temp,'秘密')
  fs.mkdirSync(root);fs.mkdirSync(outside)
  return {root,outside,temp}
}
test('file tool boundaries, device names, links and stream paths',()=>{
  const {root,outside}=fixture()
  fs.symlinkSync(outside,path.join(root,'shortcut'),'junction')
  try{
    for(const name of ['../a','.env','.ssh/key','CON','a:secret','\\\\remote\\server\\file','shortcut/a.txt']){
      assert.throws(()=>inside(root,name,true),undefined,name)
    }
    for(const p of ['../**','/**','{x,../**}'])assert.throws(()=>toolCheck(root,'Glob',{pattern:p},'read'))
    assert.throws(()=>toolCheck(root,'Write',{file_path:'new.txt'},'read'))
    assert.throws(()=>toolCheck(root,'Bash',{command:'echo hi'},'read'))
    assert(toolCheck(root,'Bash',{command:'echo hi'},'review').ask)
    assert(toolCheck(root,'Write',{file_path:'子文件夹/文件名.md'},'review').ask)
  }finally{fs.unlinkSync(path.join(root,'shortcut'))}
})
test('reject secrets in descriptions, unsupported models, tracking IDs and cross-provider keys',()=>{
  const {temp,root}=fixture()
  const store=new Store(temp,root)
  const fake='sk-proj-'+'abc'.repeat(17)
  assert.throws(()=>store.begin('密钥 '+fake,[]))
  assert.equal(store.history.size,0)
  for(const val of ['key_tracking_number','0be1c4be-abcd-4fac-99a3-ac9d7e26a907',fake])assert.throws(()=>validateKey('deepseek',val))
  assert.throws(()=>validateKey('openai','sk-'+'1'.repeat(32)))
  for(const m of ['deepseek-flash',fake,'--dangerous','https://x','gpt-any\n'])assert.throws(()=>validateModel('openai',m))
})
test('handoff copies recent context and memory without widening permission',()=>{
  const {temp,root}=fixture()
  const store=new Store(temp,root)
  store.select('openai','gpt-6.2-sol')
  const first=store.begin('规划',[])
  first.turns[0].status='done'
  first.memory='关键路径：src/app.js'
  first.workers=[{name:'架构师',avatar:1,history:[{role:'user',content:[{type:'text',text:'核对结构'}]}]}]
  store.save(first)
  store.change({access:'full',fullGrant:'old'})
  const next=store.handoff('deepseek','deepseek-flash')
  assert.equal(next.provider,'deepseek')
  assert.equal(next.turns.length,1)
  assert.equal(next.memory,'关键路径：src/app.js')
  assert.equal(next.workers[0].name,'架构师')
  assert.equal(next.options.access,'ask')
  assert.equal(store.prefs.access,'ask')
  assert.equal(store.prefs.fullGrant,undefined)
  assert.equal(store.prefs.chat,next.id)
  assert.equal(store.get(first.id).turns.length,1)
})
test('cloud credentials and transcripts have distinct purposes and providers',async()=>{
  const {temp,root}=fixture()
  const store=new Store(temp,root)
  store.select('openai','gpt-6.2-sol')
  const first=store.begin('A',[])
  store.select('deepseek','deepseek-flash')
  assert.equal(store.prefs.chat,null)
  const b=store.begin('B',[])
  assert.notEqual(first.id,b.id)
  store.open(first.id)
  assert.equal(store.prefs.provider,'openai')
  assert.equal((new Store(temp,root)).get(first.id).turns[0].status,'stopped')
  await assert.rejects(()=>checkCloud('deepseek','sk-'+'3'.repeat(32),async(url,o)=>{
    assert.equal(url,'https://api.deepseek.com/models')
    assert.equal(o.body,undefined)
    return new Response('untrusted message',{status:401})
  }),/密钥无效/)
})
