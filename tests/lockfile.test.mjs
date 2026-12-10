import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

test('app version and npm-registry dependency metadata do not get bumped together',()=>{
  const read=name=>JSON.parse(fs.readFileSync(new URL('../'+name,import.meta.url),'utf8'))
  const manifest=read('package.json'), lock=read('package-lock.json')
  assert.equal(lock.version,manifest.version)
  assert.equal(lock.packages[''].version,manifest.version)
  const mismatches=[]
  for(const [key,{resolved,version}] of Object.entries(lock.packages)){
    if(typeof resolved!=='string'||!resolved.startsWith('https://registry.npmjs.org/'))continue
    const dist=decodeURIComponent(new URL(resolved).pathname).match(/\/-\/([^/]+)\.tgz$/)
    if(dist&&!dist[1].endsWith('-'+version))mismatches.push(key+': '+version+' vs '+dist[1])
  }
  assert.deepEqual(mismatches,[],'Registry tarball versions must match lock metadata')
})