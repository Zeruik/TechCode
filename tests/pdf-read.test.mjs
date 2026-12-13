import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {checkMedia,attachmentBlocks} from '../src/attachments.mjs'
import {execute} from '../src/actions.mjs'
test('PDF pages stay bound to the current attachment or exact file bytes',async t=>{
  const project=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'tc-pages-')))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  const name='证据 PDF.pdf',pdf='%PDF-1.4\nfixture',file=path.join(project,name)
  const mediaInput=checkMedia([{name,pdfScope:'2',pdfHash:createHash('sha256').update(pdf).digest('hex'),
    text:'[PDF 1 / 2]\nnot-for-report\n[PDF 2 / 2]\nsource-two'}])
  const prompt='只读附件 PDF 第 2 页'
  const ctx={project,mode:'read',signal:new AbortController().signal,announce(){},mediaInput,prompt}
  const read=(file_path,page,opts)=>execute({...ctx,...opts},{name:'Read',input:{file_path,page}})
  const ref='attachment:'+name
  assert(attachmentBlocks(mediaInput,prompt)[0].text.includes(ref))
  for(const token of [name,ref]){
    assert.match(await read(token),/source-two/)
    assert.doesNotMatch(await read(token),/not-for-report/)
    await assert.rejects(read(token,1),/仅核对/)
    await assert.rejects(read(token,0),/整数/)
  }
  await assert.rejects(read(ref,2,{worker:{}}),/本轮/)
  await assert.rejects(read(ref,2,{mediaInput:[]}),/本轮/)
  await assert.rejects(read(ref,2,{mediaInput:[...mediaInput,...mediaInput]}),/同名/)
  fs.writeFileSync(file,pdf)
  assert.match(await read(file,2),/source-two/)
  fs.writeFileSync(file,pdf+'CHANGED')
  await assert.rejects(read(name,2),/一致/)
  assert.match(await read(ref,2),/source-two/)
  await assert.rejects(read('../'+name,2),/项目外/)
})

test('A regular project PDF needs no attachment. Page scope, file changes, cancellation and secrets fail closed',async t=>{
  const project=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'tc-page-disk-')))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  const name='project test.pdf',file=path.join(project,name),bytes='%PDF-1.4\nfake'
  fs.writeFileSync(file,bytes)
  const ctrl=new AbortController(),seen=[]
  const ctx={project,mode:'read',signal:ctrl.signal,announce(){},prompt:'只读项目里的 PDF 第二页编号',pageReads:new Map(),
    readPdf:async(data,page)=>{
      seen.push(page)
      assert.equal(Buffer.from(data).toString(),bytes)
      return '[PDF 2 / 3]\nSTONE-858'
    }}
  const read=(page,extra,source=name)=>execute({...ctx,...extra},{name:'Read',input:{file_path:source,page}})
  assert.match(await read(),/STONE-858/)
  assert.deepEqual(seen,[2])
  assert.equal(ctx.pageReads.size,1)
  await assert.rejects(read(1),/第 2 页/)
  await assert.rejects(read(-1),/整数/)
  await assert.rejects(read(2,{},'../'+name),/项目外/)
  await assert.rejects(read(2,{},'attachment:'+name),/找不到/)
  assert.equal(seen.length,1)
  await assert.rejects(read(2,{readPdf:async()=>'[PDF 2 / 3]\nsk-'+'A'.repeat(40)}),/密钥/)
  await assert.rejects(read(2,{readPdf:async()=>{fs.appendFileSync(file,'x');return '[PDF 2 / 3]\ntamper'}}),/已改变/)
  await assert.rejects(read(2,{readPdf:async()=>{ctrl.abort();return '[PDF 2 / 3]\nlate'}}),/abort/i)
})
