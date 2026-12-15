import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import test from 'node:test'
import {installData,profileDirectory,defaultProject,prepareProject} from '../src/profile.mjs'
import {protectData,listing,safeProject,inside} from '../src/paths.mjs'

function sample(){
  fs.mkdirSync('qa',{recursive:true})
  const base=fs.mkdtempSync(path.resolve('qa/profile-'))
  const next=path.join(base,'TechCode'),old=path.join(base,'ClaudeCodeCodex')
  fs.mkdirSync(old)
  fs.writeFileSync(path.join(old,'vault.json'),'encrypted')
  fs.writeFileSync(path.join(old,'Local State'),'protection state')
  return {base,next,old}
}
test('migration keeps the vault with its protection state, runs once and has no second copy',()=>{
  const {base,next,old}=sample()
  assert.equal(profileDirectory(base),next)
  assert(!fs.existsSync(old))
  assert.equal(profileDirectory(base),next)
  assert.equal(fs.readFileSync(path.join(next,'Local State'),'utf8'),'protection state')
  assert.equal(fs.readFileSync(path.join(next,'vault.json'),'utf8'),'encrypted')
})
test('do not overwrite or merge an existing profile',()=>{
  const {base,next,old}=sample()
  fs.mkdirSync(next)
  assert.throws(()=>profileDirectory(base))
  fs.writeFileSync(path.join(next,'vault.json'),'current')
  assert.equal(profileDirectory(base),next)
  assert.equal(fs.readFileSync(path.join(old,'vault.json'),'utf8'),'encrypted')
  assert.equal(fs.readFileSync(path.join(next,'vault.json'),'utf8'),'current')
})
test('an unfinished migration is private even if it predates this launch',()=>{
  const {base}=sample()
  const name='Data-1a234567-4321-4567-9876-001122334455'
  const stage=path.join(base,name)
  fs.mkdirSync(stage)
  fs.mkdirSync(path.join(base,'Data-lake'))
  fs.mkdirSync(path.join(base,'Data'))
  fs.writeFileSync(path.join(stage,'preferences.json'),'synthetic')
  protectData(path.join(base,'Data'))
  assert.throws(()=>inside(base,name+'/preferences.json'),/私有/)
  assert.throws(()=>safeProject(stage),/私有/)
  assert.doesNotMatch(JSON.stringify(listing(base,'.')),/Data-1a234567|"Data"/)
  assert.equal(inside(base,'Data-lake'),path.join(base,'Data-lake'))
})

test('a vacant or mislabelled Data folder is never claimed or modified',()=>{
  const {base}=sample(),dest=path.join(base,'Data')
  fs.mkdirSync(dest)
  assert.throws(()=>installData(base,base))
  const marker=path.join(dest,'.techcode-data')
  fs.writeFileSync(marker,'other app')
  assert.throws(()=>installData(base,base))
  assert.equal(fs.readFileSync(marker,'utf8'),'other app')
  fs.writeFileSync(marker,'TechCode\r\n')
  assert.equal(installData(base,base),dest)
})

test('failed publication keeps the original, does not merge into a competing profile and leaves no staging copy',t=>{
  const {base,old}=sample(),dest=path.join(base,'Data')
  const rename=fs.renameSync
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to!==dest)return rename(from,to)
    fs.mkdirSync(dest)
    fs.writeFileSync(path.join(dest,'preserve'),'other')
    throw Object.assign(Error('contested'),{code:'EPERM'})
  })
  assert.throws(()=>installData(base,base))
  assert.equal(fs.readFileSync(path.join(old,'Local State'),'utf8'),'protection state')
  assert.deepEqual(fs.readdirSync(dest),['preserve'])
  assert(!fs.readdirSync(base).some(s=>s.startsWith('Data-')))
})

test('Windows transient file handles do not split a legacy profile from its state',{skip:process.platform!=='win32'},t=>{
  const {base,old,next}=sample()
  const rename=fs.renameSync
  let attempts=0
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(from===old&&++attempts<4)throw Object.assign(Error('locked'),{code:'EBUSY'})
    return rename(from,to)
  })
  assert.equal(profileDirectory(base),next)
  assert.equal(attempts,4)
  assert(!fs.existsSync(old))
  assert.equal(fs.readFileSync(path.join(next,'Local State'),'utf8'),'protection state')
})

test('the default project follows the installation and retains files',()=>{
  const {base}=sample()
  const root=path.join(base,'应用')
  fs.mkdirSync(root)
  const p=defaultProject(root)
  assert.equal(p,path.join(root,'Project'))
  assert.equal(prepareProject(p),p)
  fs.writeFileSync(path.join(p,'示例.txt'),'保留')
  prepareProject(p)
  assert.equal(fs.readFileSync(path.join(p,'示例.txt'),'utf8'),'保留')
  assert.throws(()=>prepareProject(path.join(p,'示例.txt')))
})
