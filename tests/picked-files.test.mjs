import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {importPickedFiles} from '../src/picked-files.mjs'
test('native picker preserves large unknown files, duplicate names and scope',async t=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'tc-picked-'))
  t.after(()=>fs.rm(base,{recursive:true,force:true}))
  const project=path.join(base,'项目 A'),outsider=path.join(base,'clip.unknown')
  await fs.mkdir(project)
  const sample=Buffer.alloc(9*1024*1024,137)
  await fs.writeFile(outsider,sample)
  const names=await importPickedFiles(project,[outsider,outsider],()=>true)
  assert.equal(new Set(names).size,2)
  for(const name of names){
    assert.equal(path.basename(name),'clip.unknown');assert(!path.isAbsolute(name))
    assert.deepEqual(await fs.readFile(path.join(project,name)),sample)
  }
  let active=true
  await assert.rejects(importPickedFiles(project,[outsider],()=>{const previous=active;active=false;return previous}),/项目已改变/)
  assert.equal((await fs.readdir(path.join(project,'attachments'))).length,2)
  assert.deepEqual(await importPickedFiles(project,[path.join(project,names[0])],()=>true),[names[0]])
})
