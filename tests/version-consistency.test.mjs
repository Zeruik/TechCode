import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {version} from '../src/team.mjs'

test('runtime, package, lockfile and Windows setup use the same version',()=>{
  for(const file of ['package.json','package-lock.json'])
    assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).version,version)
  const setup=fs.readFileSync('tools/desktop.iss','utf8').split(/\r?\n/)
  for(const line of ['AppVersion='+version,'AppVerName=TechCode '+version,'OutputBaseFilename=TechCode-'+version+'-x64-Setup'])
    assert(setup.includes(line),line)
})
