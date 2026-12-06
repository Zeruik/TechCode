import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8} from 'fflate'
import {makeOffice} from '../src/create-office.mjs'
import {execute} from '../src/actions.mjs'

test('DOCX uses native headings and escaped paragraphs, XLSX uses only inline strings and numbers',()=>{
  const unpack=args=>Object.fromEntries(Object.entries(unzipSync(makeOffice(args).bytes)).map(([k,v])=>[k,strFromU8(v)]))
  const word=unpack({file_path:'a.docx',paragraphs:['# 项目','## 技术','A&B <中> 😃']})
  assert(word['word/document.xml'].includes('Heading2'))
  assert(word['word/document.xml'].includes('A&amp;B &lt;中&gt; 😃'))
  assert(word['word/styles.xml'].includes('w:outlineLvl'))
  const sheet=unpack({file_path:'b.xlsx',rows:[['编号','费用'],['001',2.45],['=2*3','</t><f>']]})
  const tab=sheet['xl/worksheets/sheet1.xml']
  assert(tab.includes('<v>2.45</v>')&&tab.includes('001</t>')&&tab.includes('=2*3</t>'))
  assert(!tab.includes('<f>')&&!JSON.stringify(sheet).includes('TargetMode'))
  for(const rows of [[],[[Infinity]],[[{}]],[['\0']],[['\ud800']],[['a'.repeat(3001)]],[Array(101).fill('a')],Array(501).fill(['a'])])
    assert.throws(()=>makeOffice({file_path:'b.xlsx',rows}))
  assert.throws(()=>makeOffice({file_path:'x.docm',paragraphs:['hi']}))
})
test('Office creation checks path, permissions, buffer and existence again after approval',async()=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'office-flow-'))
  const c={signal:new AbortController().signal,project,mode:'review',announce(){},confirm:()=>true}
  const write=(name='文.docx')=>execute(c,{name:'CreateOffice',input:{file_path:name,paragraphs:['# 标题','测试']}})
  try{
    for(const bad of ['../x.docx','.git/x.docx',path.join(project,'a.docx'),'x.xlsx'])await assert.rejects(write(bad))
    c.allowWrite=()=>true
    c.confirm=({patch})=>{assert.equal(patch.after,'# 标题\n测试');return false}
    await assert.rejects(write())
    c.confirm=()=>{c.isDirty=()=>true;return true}
    await assert.rejects(write())
    c.isDirty=()=>false
    c.confirm=()=>{c.readOnly=()=>true;return true}
    await assert.rejects(write())
    c.readOnly=()=>false
    c.confirm=()=>{fs.writeFileSync(path.join(project,'文.docx'),'other');return true}
    await assert.rejects(write())
    assert.equal(fs.readFileSync(path.join(project,'文.docx'),'utf8'),'other')
    c.confirm=()=>{throw Error('unexpected')}
    c.auto=patch=>assert(patch.after.includes('标题'))
    c.allowFull=()=>true
    c.worker={};await assert.rejects(write('worker.docx'));delete c.worker
    await write('report/new.docx')
    assert(unzipSync(fs.readFileSync(path.join(project,'report/new.docx')))['word/document.xml'])
  }finally{fs.rmSync(project,{recursive:true,force:true})}
})
