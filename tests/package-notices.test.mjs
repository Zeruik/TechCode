import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {packageNotices} from '../tools/package-notices.mjs'

test('a linked package contributes one license but a separate nested version still contributes its own',t=>{
  const parent=fs.realpathSync(os.tmpdir())
  const root=fs.mkdtempSync(path.join(parent,'tc-qa-license-'))
  t.after(()=>{
    assert.equal(path.dirname(root),parent)
    assert.match(path.basename(root),/^tc-qa-license-[a-z0-9]+$/i)
    fs.rmSync(root,{recursive:true,force:true})
  })
  const name='@team/sample'
  const direct=path.join(root,'node_modules',name)
  const nested=path.join(root,'node_modules','editor','node_modules',name)
  const linked=path.join(root,'build','node_modules')
  fs.mkdirSync(path.dirname(linked))
  for(const dir of [direct,nested])fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(direct,'LICENSE.md'),'许可条文')
  fs.writeFileSync(path.join(direct,'NOTICE'),'Credits')
  fs.writeFileSync(path.join(direct,'README.md'),'not a notice')
  fs.writeFileSync(path.join(nested,'LICENSE'),'other-version')
  fs.symlinkSync(path.join(root,'node_modules'),linked,process.platform==='win32'?'junction':'dir')
  const text=packageNotices([path.join(linked,name),direct,nested])
  assert.equal(text,'@team/sample\n许可条文\nCredits\n@team/sample\nother-version\n')
  assert.throws(()=>packageNotices([root]),/package directory/)
})
