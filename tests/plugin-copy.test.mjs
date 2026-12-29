import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {makeOffice} from '../src/create-office.mjs'
import {comparePluginCopy} from '../src/plugin-copy.mjs'

const sha=data=>createHash('sha256').update(data).digest('hex')
function sample(t){
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'tc-copy-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  const doc=s=>makeOffice({file_path:'sample.docx',paragraphs:['测试',s,'末行']}).bytes
  const before=doc('40'),after=doc('45')
  const backup=path.join(project,'原稿.docx'),edited=path.join(project,'当前.docx')
  const output=path.join(project,'当前-恢复.docx')
  fs.writeFileSync(backup,before)
  fs.writeFileSync(edited,after)
  const compare=(options={})=>{
    const files=[edited,backup]
    return comparePluginCopy({project,receipt:'DOCX-v1 '+sha(before)+' '+sha(after),restore:true,
      choose:async()=>files.shift(),current:()=>true,confirm:async()=>true,dirty:()=>false,...options})
  }
  return {compare,edited,backup,output,before,after}
}
test('offline copy preview never writes for readback, picker cancellation or declined restore',async t=>{
  const {compare,output}=sample(t)
  assert.deepEqual(await compare({restore:false,confirm:assert.fail}),{matched:true})
  await compare({choose:async()=>null,confirm:assert.fail})
  await compare({confirm:async()=>false})
  await assert.rejects(compare({receipt:'unverified',choose:assert.fail}))
  assert(!fs.existsSync(output))
})
test('restore rechecks both inputs and permission after consent and refuses an unsaved file',async t=>{
  const {compare,edited,backup,output,before,after}=sample(t)
  let active=true
  await assert.rejects(compare({current:()=>active,confirm:async()=>{active=false;return true}}),/授权/)
  await assert.rejects(compare({dirty:p=>p===edited,confirm:assert.fail}))
  for(const [file,data] of [[edited,after],[backup,before]]){
    await assert.rejects(compare({confirm:async()=>{fs.appendFileSync(file,'changed');return true}}),/不一致/)
    fs.writeFileSync(file,data)
  }
  assert(!fs.existsSync(output))
})
test('restore saves a separately verified document once and preserves both originals',async t=>{
  const {compare,edited,backup,output,before,after}=sample(t)
  assert.deepEqual(await compare(),{restored:path.basename(output)})
  assert.equal(sha(fs.readFileSync(output)),sha(before))
  assert.equal(sha(fs.readFileSync(backup)),sha(before))
  assert.equal(sha(fs.readFileSync(edited)),sha(after))
  fs.writeFileSync(output,'other')
  await assert.rejects(compare(),/已存在/)
  assert.equal(fs.readFileSync(output,'utf8'),'other')
})
