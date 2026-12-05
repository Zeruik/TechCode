import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import test from 'node:test'
import {profileDirectory,defaultProject,prepareProject} from '../src/profile.mjs'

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
