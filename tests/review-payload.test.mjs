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
