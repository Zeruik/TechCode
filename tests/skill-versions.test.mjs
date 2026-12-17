import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {SkillVersions} from '../src/skill-versions.mjs'
import {saveWorkflow} from '../src/workflows.mjs'
import {discover} from '../src/extensions.mjs'

const a={name:'proofread',description:'文字校对',body:'1. 核对标题。\n2. 报告结果。'}
function fixture(t){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'skill-versions-'))
  const root=path.join(home,'Skills'),data=path.join(home,'Data')
  fs.mkdirSync(root);fs.mkdirSync(data)
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const svc=new SkillVersions(root,data)
  return {home,root,data,svc,file:path.join(root,a.name,'SKILL.md'),history:path.join(data,'skill-versions',a.name)}
}
const update=(svc,s,body='检查并验证。')=>svc.commit({...a,base:s.digest,body})
const get=p=>fs.readFileSync(p,'utf8')

test('create, compare and restore append immutable versions and never reuse an approval',t=>{
  const {svc,file,history,home,root,data}=fixture(t)
  const first=svc.commit({...a,chat:'not-persisted',project:home,hooks:'no'})
  const snapshot=get(path.join(history,'1.json'))
  assert.doesNotMatch(snapshot,/not-persisted|hooks/)
  assert(!snapshot.includes(home))
  assert.equal(first.kind,'create')
  assert.equal(first.version,1)
  assert(first.at>0)
  assert.match(first.digest,/^[\da-f]{64}$/)
  assert.deepEqual(fs.readdirSync(path.dirname(file)),['SKILL.md'])
  if(process.platform==='win32'){
    const found=discover(root,[],home,root).find(r=>r.file===file)
    assert.equal(found.name,a.name)
    assert.equal(found.description,a.description)
  }
  const second=update(svc,first)
  assert.deepEqual(second.versions.map(s=>s.body),['检查并验证。',a.body])
  assert.throws(()=>update(svc,first,'过期提交'))
  assert.throws(()=>svc.commit(a))
  assert.throws(()=>svc.rollback({name:a.name,version:1,base:first.digest}))
  for(const version of [2,0,'1',999])assert.throws(()=>svc.rollback({name:a.name,version,base:second.digest}))
  const restored=svc.rollback({name:a.name,version:1,base:second.digest})
  assert.equal(restored.body,a.body)
  assert.equal(restored.kind,'rollback')
  assert.equal(restored.from,1)
  assert.equal(restored.version,3)
  assert.notEqual(restored.digest,first.digest)
  assert.throws(()=>update(svc,first))
  assert.equal(snapshot,get(path.join(history,'1.json')))
  const reopened=new SkillVersions(root,data)
  assert.deepEqual(reopened.detail(a.name),restored)
  assert.equal(reopened.list()[0].version,3)
  assert(!Object.hasOwn(reopened.list()[0],'body'))
})

test('1.5 workflows are read without side effects and snapshotted when first improved',t=>{
  const {root,svc,file,history}=fixture(t)
  saveWorkflow(root,a)
  const before=get(file),original=svc.detail(a.name)
  assert.equal(original.kind,'legacy')
  assert.equal(svc.list()[0].digest,original.digest)
  assert(!fs.existsSync(history))
  assert.throws(()=>svc.commit(a))
  assert.equal(get(file),before)
  const changed=update(svc,original)
  assert.equal(changed.version,2)
  assert.equal(changed.versions[1].digest,original.digest)
  assert.equal(svc.detail(a.name).versions[1].kind,'legacy')
  assert.equal(svc.rollback({name:a.name,base:changed.digest,version:1}).body,a.body)
})

test('paths, credentials, email, unsafe text and malformed names never reach snapshots',t=>{
  const {root,svc,history}=fixture(t)
  for(const name of ['../new','a/b','con','com1','aux','PRN','.claude','a:b',[],null])
    assert.throws(()=>svc.commit({...a,name}))
  for(const body of ['x'.repeat(48001),'','token=deadbeef01234567','sk-'+'x'.repeat(32),
    'key_'+'m'.repeat(12),'github_pat_'+'A'.repeat(18),'D:\\Scratch\\private','/home/test/demo',
    'someone@example.org','https://example.org/?path=D%253A%255Cdemo','name\u202a','\0','\ud800'])
    assert.throws(()=>svc.commit({...a,body}))
  assert.throws(()=>svc.commit({...a,description:'x'.repeat(281)}))
  assert(!fs.existsSync(history))
  assert.deepEqual(fs.readdirSync(root),[])
})

test('foreign manifests, extra files and corrupt active descriptions cannot be claimed',t=>{
  const {root,file,history,svc}=fixture(t)
  saveWorkflow(root,a)
  const first=svc.detail(a.name),plain=get(file)
  fs.writeFileSync(file,plain.replace('description:', 'hooks: true\ndescription:'))
  assert.throws(()=>update(svc,first))
  assert.deepEqual(svc.list(),[])
  fs.writeFileSync(file,plain)
  fs.mkdirSync(path.join(root,a.name,'scripts'))
  assert.throws(()=>svc.detail(a.name))
  assert.throws(()=>update(svc,first))
  assert(!fs.existsSync(history))
})

test('tampering with current or historical content and removing history blocks all writes',async t=>{
  const {file,history,svc}=fixture(t)
  const first=svc.commit(a),s=update(svc,first)
  const head=get(file)
  fs.writeFileSync(file,head+'external edit')
  assert.throws(()=>update(svc,s,'next'))
  fs.writeFileSync(file,head)
  const old=path.join(history,'1.json'),bytes=get(old)
  fs.writeFileSync(old,bytes.replace(a.description,'tampered'))
  assert.throws(()=>svc.detail(a.name))
  assert.throws(()=>svc.rollback({name:a.name,base:s.digest,version:1}))
  fs.writeFileSync(old,bytes)
  // On Windows a just-written test file can still have an open scanner
  // handle. Retry only moving this fixture, never the writes under test.
  for(let n=0;;n++){
    try{await fs.promises.rename(history,history+'-backup');break}
    catch(e){
      if(process.platform!=='win32'||!['EPERM','EBUSY','EACCES'].includes(e.code)||n>=5)throw e
      await new Promise(resolve=>setTimeout(resolve,25*(n+1)))
    }
  }
  assert.equal(fs.existsSync(history),false)
  assert.equal(get(path.join(history+'-backup','1.json')),bytes)
  assert.throws(()=>svc.commit(a))
  assert.equal(get(file),head)
})

test('links in Skills or Data and multiply linked files are never replaced',t=>{
  const {root,file,svc,home,data}=fixture(t)
  const outside=path.join(home,'elsewhere')
  fs.mkdirSync(outside)
  fs.symlinkSync(outside,path.join(root,a.name),'junction')
  assert.throws(()=>svc.commit(a))
  fs.unlinkSync(path.join(root,a.name))
  fs.symlinkSync(outside,path.join(data,'skill-versions'),'junction')
  assert.throws(()=>svc.commit(a))
  fs.unlinkSync(path.join(data,'skill-versions'))
  assert.deepEqual(fs.readdirSync(outside),[])
  const first=svc.commit(a)
  fs.linkSync(file,path.join(outside,'linked.md'))
  assert.throws(()=>update(svc,first))
  assert(get(file).includes(a.body))
})

test('failed atomic publication leaves no pending state and allows a retry',t=>{
  const {root,file,svc,history}=fixture(t)
  const first=svc.commit(a),before=get(file)
  const mock=t.mock.method(fs,'renameSync',()=>{throw Error('simulated interruption')})
  assert.throws(()=>update(svc,first))
  mock.mock.restore()
  assert.equal(get(file),before)
  assert.deepEqual(fs.readdirSync(path.join(root,a.name)),['SKILL.md'])
  assert.deepEqual(fs.readdirSync(history),['1.json'])
  assert.equal(update(svc,first).version,2)
})

test('another editor writing while an update is staged wins without losing its changes',t=>{
  const {file,svc,history}=fixture(t)
  const first=svc.commit(a),other=get(file)+'\nExternal edit\n'
  const flush=fs.fsyncSync
  let written=false
  const mock=t.mock.method(fs,'fsyncSync',fd=>{
    flush(fd)
    if(!written){written=true;fs.writeFileSync(file,other)}
  })
  assert.throws(()=>update(svc,first),/更改/)
  mock.mock.restore()
  assert.equal(get(file),other)
  assert.deepEqual(fs.readdirSync(history),['1.json'])
  assert.deepEqual(fs.readdirSync(path.dirname(file)),['SKILL.md'])
})
