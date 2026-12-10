import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8} from 'fflate'
import {makeOffice} from '../src/create-office.mjs'
import {execute} from '../src/actions.mjs'
import {fileKey} from '../src/paths.mjs'

test('ordered Word merge creates a real archive over both inline limits only after approval',async()=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'word-drafts-'))
  const controller=new AbortController(),signal=controller.signal
  const dirs='techcode-drafts/current/',a=dirs+'第一节.md',b=dirs+'第二节.md',d=dirs+'第三节.md'
  const output=path.join(project,'报告.docx')
  const base={project,signal,mode:'review',announce(){},confirm:async()=>true}
  const chapter=(i)=>['# 第'+i+'节',...Array.from({length:350},(_,n)=>'c'+i+' line '+n+' '+ 'x'.repeat(135)),'','尾段 & <结束> '+i]
  const p=[chapter(1),chapter(2),chapter(3)]
  const save=(rel,lines,eol='\n',allowed=rel)=>execute({...base,worker:{name:'长稿整理'},writeSet:new Set([fileKey(path.join(project,allowed))])},{name:'Write',input:{file_path:rel,content:lines.join(eol)+eol}})
  const merge=(c=base,sections=[a,b,d],extra={})=>execute({enableWordSections:true,...c},{name:'CreateOffice',input:{file_path:'报告.docx',sections,...extra}})
  try{
    await assert.rejects(save(b,p[1],'\n',a),/未分配/)
    // Completion order deliberately reversed; output order comes from input.
    await save(d,p[2]);await save(b,p[1],'\r\n');await save(a,p[0])
    assert(p.flat().length>1000)
    assert(JSON.stringify({file_path:'报告.docx',paragraphs:p.flat()}).length>150000)
    assert.throws(()=>makeOffice({file_path:'报告.docx',paragraphs:p.flat()}))
    const noPrompt=()=>{throw Error('unexpected permission prompt')}
    for(const c of [{enableWordSections:false},{timer:true},{worker:{}},{mode:'read'}])
      await assert.rejects(merge({...base,confirm:noPrompt,...c}),e=>e.message!=='unexpected permission prompt')
    for(const sections of [[a,a],[a,'../outside.md'],[a,'techcode-drafts/other/chapter.md'],[a,dirs+'missing.md']])
      await assert.rejects(merge({...base,confirm:noPrompt},sections),e=>e.message!=='unexpected permission prompt')
    await assert.rejects(merge({...base,confirm:noPrompt},[a,b],{paragraphs:['bad mix']}),e=>e.message!=='unexpected permission prompt')
    let preview
    await assert.rejects(merge({...base,allowFull:()=>true,confirm:q=>{preview=q.patch;return false}}),/用户拒绝/)
    assert(!fs.existsSync(output))
    assert.match(preview.after,/techcode-drafts\/current\/第一节\.md/)
    assert(preview.after.endsWith('尾段 & <结束> 3'))
    const original=fs.readFileSync(path.join(project,b))
    await assert.rejects(merge({...base,confirm:()=>{
      fs.appendFileSync(path.join(project,b),'晚到的变更\n')
      return true
    }}),/确认期间有变动/)
    assert(!fs.existsSync(output))
    fs.writeFileSync(path.join(project,b),original)
    await merge({...base,confirm:q=>{assert.equal(q.patch.digest,preview.digest);return true}})
    const outputBytes=fs.readFileSync(output)
    const xml=strFromU8(unzipSync(outputBytes)['word/document.xml'])
    assert.equal((xml.match(/<w:p>/g)||[]).length,p.flat().length)
    assert.match(xml,/第1节.*尾段 &amp; &lt;结束&gt; 1.*第2节.*第3节.*尾段 &amp; &lt;结束&gt; 3/)
    assert.deepEqual(fs.readFileSync(path.join(project,b)),original)
    await assert.rejects(merge({...base,confirm:noPrompt}),/文件已存在/)
    assert.deepEqual(fs.readFileSync(output),outputBytes)
    if(process.env.TECHCODE_SYNTHETIC_WORD_MERGE_QA)fs.copyFileSync(output,process.env.TECHCODE_SYNTHETIC_WORD_MERGE_QA,fs.constants.COPYFILE_EXCL)
  }finally{fs.rmSync(project,{recursive:true,force:true})}
})

test('Word chapter merge rejects malformed or oversized input before requesting permission',async()=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'word-bad-drafts-'))
  const dir='techcode-drafts/case/',names=[dir+'a.md',dir+'b.md']
  const dst=path.join(project,dir)
  fs.mkdirSync(dst,{recursive:true})
  fs.writeFileSync(path.join(dst,'a.md'),'# 甲\n已检查')
  const b=path.join(dst,'b.md')
  let asked=0
  const c={project,signal:new AbortController().signal,mode:'review',enableWordSections:true,announce(){},confirm:()=>{asked++;return true}}
  const write=()=>execute(c,{name:'CreateOffice',input:{file_path:'输出.docx',sections:names}})
  try{
    for(const content of ['缺标题\n测试','# 空节\n  \n','# 过长\n'+'填'.repeat(41000),
      Buffer.from([0x23,0x20,0x41,0x0a,0xff]),'# 按检测要求拒绝\n'+'Bearer '+'Q'.repeat(20)]){
      fs.writeFileSync(b,content)
      await assert.rejects(write())
    }
    fs.writeFileSync(b,'# 长章\n'+'a\n'.repeat(2400))
    await assert.rejects(write())
    fs.writeFileSync(b,'# 合格\n文字')
    c.isDirty=file=>file===b
    await assert.rejects(write(),/未保存/)
    c.signal=AbortSignal.abort()
    await assert.rejects(write(),{name:'AbortError'})
    assert.equal(asked,0)
    assert(!fs.existsSync(path.join(project,'输出.docx')))
  }finally{fs.rmSync(project,{recursive:true,force:true})}
})
