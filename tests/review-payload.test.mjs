import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {createPackage,uncache} from '@electron/asar'
import {reviewPayload} from '../tools/review-payload.mjs'

const manifest={name:'techcode',version:'3.0.0',main:'main.mjs',productName:'TechCode'}
async function pack(t,extra){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-release-audit-'))
  const src=path.join(dir,'app'),file=path.join(dir,'app.asar')
  t.after(()=>{uncache(file);fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})})
  fs.mkdirSync(src)
  const payload={
    'index.html':'<title>TechCode</title>', 'main.mjs':'export const ok=true', 'preload.cjs':'1', 'ui.js':'2',
    'package.json':JSON.stringify(manifest),'NOTICE.txt':'MPL-2.0 https://github.com/Zeruik/TechCode/tree/v3.0.0\n',
    ...extra
  }
  for(const [name,body] of Object.entries(payload))fs.writeFileSync(path.join(src,name),body)
  await createPackage(src,file)
  return {file,names:Object.keys(payload)}
}
test('the release archive must retain its expected file set, identity and licensing',async t=>{
  const {file,names}=await pack(t)
  const answer=reviewPayload(file,manifest.version,names)
  assert.equal(answer.text,6)
  assert.match(answer.digest,/^[a-f0-9]{64}$/)
  assert.throws(()=>reviewPayload(file,manifest.version,[...names,'extra.js']),/missing file/)
  assert.throws(()=>reviewPayload(file,manifest.version,names.slice(1)),/file set/)
  assert.throws(()=>reviewPayload(file,'3.0.1'),/identity/)
  const noLicense=await pack(t,{'NOTICE.txt':'sample'})
  assert.throws(()=>reviewPayload(noLicense.file,manifest.version),/license/)
})
test('unsafe packed inputs fail without printing their bytes or paths',async t=>{
  const sample='REDACTION_TEST_'.repeat(4)
  const home=path.join(os.homedir(),sample,'app')
  for(const extra of [
    {'preferences.json':sample},{'ui.js':'ghp_'+'A'.repeat(31)+' '+sample},
    {'main.mjs':JSON.stringify(home)},{'main.mjs':'//# sourceMappingURL=data:application/json,'+sample},
    {'leak.webp':Buffer.from(sample)},{'leak.png':Buffer.from(sample)},{'file.ico':Buffer.from(sample)},
    {'other.txt':'host.'+'a'.repeat(64)+'.'+'0'.repeat(13)+'.'+'a'.repeat(86)+' '+sample}
  ]){
    const {file,names}=await pack(t,extra)
    assert.throws(()=>reviewPayload(file,manifest.version,names),error=>
      error.message.startsWith('Desktop payload rejected')&&!error.message.includes(sample)&&!error.message.includes(home))
  }
})


test('a fake icon header or a tagged PNG nested in a Windows icon never ships',async t=>{
  const fileName=new URL('../assets/techcode.ico',import.meta.url)
  const source=fs.readFileSync(fileName)
  const {file,names}=await pack(t,{'app.ico':source})
  assert.equal(reviewPayload(file,manifest.version,names).images,1)
  const tagged=Buffer.from(source)
  const frame=tagged.readUInt32LE(18)
  assert.equal(tagged.toString('ascii',frame+12,frame+16),'IHDR')
  tagged.write('iTXt',frame+12,'ascii')
  for(const item of [source.subarray(0,22),tagged,Buffer.concat([source,Buffer.from('hidden')])]){
    const bad=await pack(t,{'app.ico':item})
    assert.throws(()=>reviewPayload(bad.file,manifest.version,bad.names),/image or metadata/)
  }
})
test('a malformed manifest cannot echo private fields through a parser exception',async t=>{
  const bad=await pack(t,{'package.json':'{"private-field"::0}'})
  assert.throws(()=>reviewPayload(bad.file,manifest.version,bad.names),
    e=>e.message.includes('identity')&&!e.message.includes('private-field'))
})
