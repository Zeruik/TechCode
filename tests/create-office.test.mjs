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
test('PPTX contains the required presentation parts and escapes slide text',()=>{
  const unpack=args=>Object.fromEntries(Object.entries(unzipSync(makeOffice(args).bytes)).map(([k,v])=>[k,strFromU8(v)]))
  const files=unpack({file_path:'项目介绍.pptx',slides:[{title:'项目介绍 & 目标',bullets:['范围 <一>','里程碑']},{title:'计划'}]})
  for(const part of ['ppt/presentation.xml','ppt/_rels/presentation.xml.rels','ppt/slideMasters/slideMaster1.xml','ppt/slideLayouts/slideLayout1.xml','ppt/theme/theme1.xml','ppt/slides/slide1.xml','ppt/slides/slide2.xml'])
    assert(files[part],part)
  assert(files['ppt/presentation.xml'].includes('r:id="rId2"')&&files['ppt/presentation.xml'].includes('r:id="rId3"'))
  assert(files['ppt/slides/slide1.xml'].includes('项目介绍 &amp; 目标')&&files['ppt/slides/slide1.xml'].includes('范围 &lt;一&gt;'))
  assert(files['[Content_Types].xml'].includes('presentationml.slide+xml'))
  assert.equal((files['ppt/presentation.xml'].match(/<\?xml/g)||[]).length,1)
  for(const slides of [[],[{}],[{title:''}],[{title:'x',bullets:'no'}],[{title:'x',bullets:Array(13).fill('a')}],Array(51).fill({title:'x'})])
    assert.throws(()=>makeOffice({file_path:'a.pptx',slides}))
  assert.throws(()=>makeOffice({file_path:'a.ppt',slides:[{title:'x'}]}))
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

test('Read opens real DOCX paragraphs and generated headings are verified on disk',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'word-result-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  let verified
  const c={project,signal:new AbortController().signal,mode:'review',announce(){},confirm:async()=>true,wordVerified:n=>{verified=n}}
  const file_path='南区记录.docx'
  const paragraphs=['# 标题','A&B <中> 😃','尾段']
  await execute(c,{name:'CreateOffice',input:{file_path,paragraphs}})
  assert.equal(verified,3)
  const read=(options={})=>execute({...c,mode:'read'},{name:'Read',input:{file_path,...options}})
  assert.equal(await read(),'标题\nA&B <中> 😃\n尾段')
  assert.equal(await read({offset:2,limit:1}),paragraphs[1])
  await assert.rejects(read({file_path:'../南区记录.docx'}))
  fs.writeFileSync(path.join(project,file_path),'not a zip')
  await assert.rejects(read(),/无法提取/)
})

test('a fabricated serial next to a real one must not create an Office file',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'word-evidence-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  const c={project,signal:new AbortController().signal,mode:'review',announce(){},confirm:async()=>true,
    prompt:'只读附件 PDF 第 2 页的编号',mediaInput:[{name:'来源.pdf',text:'[PDF 1 / 2]\nPINE-382\n[PDF 2 / 2]\nWEST-817'}]}
  const write=paragraphs=>execute(c,{name:'CreateOffice',input:{file_path:'报告.docx',paragraphs}})
  await assert.rejects(write(['WEST-817','WEST-818']),/未写入/)
  assert.equal(fs.existsSync(path.join(project,'报告.docx')),false)
  await write(['WEST-817'])
})
