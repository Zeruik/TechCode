import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8,zipSync,strToU8} from 'fflate'
import {makeOffice} from '../src/create-office.mjs'
import {wordParagraphs} from '../src/word-reader.mjs'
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
    let preview
    c.confirm=({patch})=>{preview=patch.after;return false}
    await assert.rejects(write(),/用户拒绝/)
    assert.equal(preview,'标题\n测试')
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

test('DOCX approval, native list and emphasis runs, disk receipt and Read all agree',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'office-visible-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  const file_path='资料 核对.docx',file=path.join(project,file_path)
  const paragraphs=['# **核对记录**','- **网页**：A&B','* 正文有*重点*和__结论__。','3. 读 PDF <二>','4. ~~修订~~','7) \x60**原样**\x60','尾段','1. 完成']
  const visible=['核对记录','• 网页：A&B','• 正文有重点和结论。','3. 读 PDF <二>','4. 修订','7) **原样**','尾段','1. 完成']
  let verified,preview
  const c={project,signal:new AbortController().signal,mode:'review',announce(){},wordVerified:n=>{verified=n},
    confirm:({patch})=>{preview=patch.after;assert(!fs.existsSync(file));return true}}
  await execute(c,{name:'CreateOffice',input:{file_path,paragraphs}})
  assert.equal(preview,visible.join('\n'))
  assert.equal(verified,visible.length)
  assert.deepEqual(wordParagraphs(file),visible)
  assert.equal(await execute({...c,mode:'read'},{name:'Read',input:{file_path}}),preview)
  const parts=unzipSync(fs.readFileSync(file)),xml=strFromU8(parts['word/document.xml'])
  assert.match(xml,/<w:b\/>/);assert.match(xml,/<w:i\/>/);assert.match(xml,/<w:strike\/>/)
  assert.equal((xml.match(/<w:numPr>/g)||[]).length,6)
  assert.match(strFromU8(parts['[Content_Types].xml']),/wordprocessingml\.numbering\+xml/)
  assert.match(strFromU8(parts['word/_rels/document.xml.rels']),/Target="numbering\.xml"/)
  const listXml=strFromU8(parts['word/numbering.xml'])
  assert.match(listXml,/w:val="bullet"/);assert.match(listXml,/w:val="decimal"/)
  parts['word/numbering.xml']=strToU8(listXml.replace('w:start w:val="3"','w:start w:val="6"'))
  fs.writeFileSync(file,zipSync(parts))
  assert.equal(wordParagraphs(file)[3],'6. 读 PDF <二>')
  parts['word/numbering.xml']=strToU8('<!DOCTYPE root><root/>')
  fs.writeFileSync(file,zipSync(parts))
  assert.throws(()=>wordParagraphs(file),/无法提取/)
})

test('literal requests, plain prose, code blocks and invalid values do not become styling',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'office-literal-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  const file_path='原样.docx',body='# **标题** | - **内容**'
  const c={project,signal:new AbortController().signal,mode:'review',announce(){},
    prompt:'写入 Word，正文原样写入：“'+body+'”。',confirm:q=>q.patch.after===body}
  await execute(c,{name:'CreateOffice',input:{file_path,paragraphs:[body]}})
  assert.deepEqual(wordParagraphs(path.join(project,file_path)),[body])
  const plain=['x**2 + y**3 = 5','a*b*c','src/**/*.tsx','*.*','- 35 °C','+ 5 = 8','FOO__BAR__BAZ','未配对 **加粗','\\**原样**',
    '~~~md','# 示例','- 不转换','**原样**','~~~','  结尾  ']
  assert.equal(makeOffice({file_path,paragraphs:plain}).after,plain.join('\n'))
  for(const value of [true,{},null,'a\nb','**\x00**'])assert.throws(()=>makeOffice({file_path,paragraphs:[value]}),/无效/)
})

test('staged chapters use the same visible approval and restart independent lists',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'office-chapters-'))
  t.after(()=>fs.rmSync(project,{recursive:true,force:true}))
  const file_path='汇总.docx',sections=['techcode-drafts/current/a.md','techcode-drafts/current/b.md']
  fs.mkdirSync(path.dirname(path.join(project,sections[0])),{recursive:true})
  for(const [i,name] of sections.entries())fs.writeFileSync(path.join(project,name),'## **章节 '+(i+1)+'**\n1. **头**\n2. 尾\n')
  let preview,verified
  const c={project,signal:new AbortController().signal,mode:'review',enableWordSections:true,announce(){},
    confirm:q=>{preview=q.patch.after;return true},wordVerified:n=>{verified=n}}
  await execute(c,{name:'CreateOffice',input:{file_path,sections}})
  const lines=['章节 1','1. 头','2. 尾','章节 2','1. 头','2. 尾']
  assert.equal(verified,lines.length)
  assert.deepEqual(wordParagraphs(path.join(project,file_path)),lines)
  assert.equal(preview.split('正文：\n')[1],lines.join('\n'))
})
