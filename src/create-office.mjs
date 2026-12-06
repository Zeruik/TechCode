import {zipSync,strToU8} from 'fflate'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {inside} from './paths.mjs'
import {checkSecrets} from './attachments.mjs'

const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const x='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel=(target,kind)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="'+office+'/'+kind+'" Target="'+target+'"/></Relationships>'
const invalid=()=>Error('文档内容无效或过长。')
function esc(s){
  if(typeof s!=='string'||/[\x00-\x1f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF\uFFFE\uFFFF]/u.test(s))throw invalid()
  return s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
}
function word(paragraphs){
  if(!Array.isArray(paragraphs)||!paragraphs.length||paragraphs.length>1000)throw invalid()
  const body=paragraphs.map(p=>{
    const text=esc(p),level=text.match(/^(#{1,3}) /)?.[1].length
    const style=level?'<w:pStyle w:val="Heading'+level+'"/>':''
    return '<w:p><w:pPr>'+style+'<w:spacing w:before="'+(level?240:0)+'" w:after="140" w:line="310" w:lineRule="auto"/></w:pPr><w:r><w:t xml:space="preserve">'+(level?text.slice(level+1):text)+'</w:t></w:r></w:p>'
  }).join('')
  const styles=[40,32,28].map((size,i)=>'<w:style w:type="paragraph" w:styleId="Heading'+(i+1)+'"><w:name w:val="heading '+(i+1)+'"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="'+i+'"/></w:pPr><w:rPr><w:b/><w:color w:val="243D55"/><w:sz w:val="'+size+'"/></w:rPr></w:style>').join('')
  return {after:paragraphs.join('\n'),parts:{
    'word/document.xml':['wordprocessingml.document.main','<w:document xmlns:w="'+w+'"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>'],
    'word/styles.xml':['wordprocessingml.styles','<w:styles xmlns:w="'+w+'"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="23"/></w:rPr></w:style>'+styles+'</w:styles>'],
    'word/_rels/document.xml.rels':['',rel('styles.xml','styles')]
  }}
}
function sheet(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>500)throw invalid()
  const widths=[]
  let count=0
  const body=rows.map((row,i)=>{
    if(!Array.isArray(row)||!row.length||row.length>100||(count+=row.length)>10000)throw invalid()
    const cells=row.map((v,j)=>{
      const s=typeof v==='string'?v:Number.isFinite(v)?String(v):null
      if(s==null||s.length>3000||/_x[0-9a-f]{4}_/i.test(s))throw invalid()
      widths[j]=Math.max(widths[j]||12,Math.min(64,s.length+s.replace(/[\x00-\x7F]/g,'').length+3))
      let col=''
      for(let k=j+1;k;k=Math.floor((k-1)/26))col=String.fromCharCode(65+(k-1)%26)+col
      const prefix='<c r="'+col+(i+1)+'"'
      // Explicit inline strings. Even "=..." stays literal, never emitted as an <f> or a hyperlink.
      if(typeof v==='string')return prefix+' t="inlineStr"><is><t xml:space="preserve">'+esc(s)+'</t></is></c>'
      if(v!==0&&(Math.abs(v)<1e-307||Math.abs(v)>1e307))throw invalid()
      return prefix+' t="n"><v>'+s+'</v></c>'
    }).join('')
    return '<row r="'+(i+1)+'">'+cells+'</row>'
  }).join('')
  const cols=widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('')
  return {after:rows.map(row=>row.join('\t')).join('\n'),parts:{
    'xl/workbook.xml':['spreadsheetml.sheet.main','<workbook xmlns="'+x+'" xmlns:r="'+office+'"><sheets><sheet name="Data" sheetId="1" r:id="r1"/></sheets></workbook>'],
    'xl/worksheets/sheet1.xml':['spreadsheetml.worksheet','<worksheet xmlns="'+x+'"><cols>'+cols+'</cols><sheetData>'+body+'</sheetData></worksheet>'],
    'xl/_rels/workbook.xml.rels':['',rel('worksheets/sheet1.xml','worksheet')]
  }}
}
export function makeOffice(args){
  const {file_path:name,paragraphs,rows}=args,raw=JSON.stringify(args)
  if(raw.length>150000||Object.keys(args).length!==2)throw invalid()
  checkSecrets(raw)
  const docx=/\.docx$/i.test(name)
  if(!docx&&!/\.xlsx$/i.test(name))throw invalid()
  const {after,parts}=docx?word(paragraphs):sheet(rows)
  if(!after.trim())throw invalid()
  const main=docx?'word/document.xml':'xl/workbook.xml'
  const types=Object.entries(parts).filter(([,entry])=>entry[0]).map(([part,[kind]])=>
    '<Override PartName="/'+part+'" ContentType="application/vnd.openxmlformats-officedocument.'+kind+'+xml"/>').join('')
  parts['_rels/.rels']=['',rel(main,'officeDocument')]
  parts['[Content_Types].xml']=['','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+types+'</Types>']
  const files=Object.fromEntries(Object.entries(parts).map(([name,[,xml]])=>[name,strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+xml)]))
  return {bytes:zipSync(files),after}
}
export async function createOffice(c,args,ask){
  const name=args.file_path
  const check=()=>{
    c.signal.throwIfAborted()
    if(c.mode!=='review'||c.worker||c.readOnly?.()||c.plan)throw Error('此模式不允许该操作。')
    if(typeof name!=='string'||name.length>500||path.isAbsolute(name)||/(^|[/\\])\.|[:\u202a-\u202e\u2066-\u2069]/.test(name))throw Error('请使用项目内的普通相对路径匹配。')
    const full=inside(c.project,name,true)
    if(c.isDirty?.(full))throw Error('文件有未保存的编辑，已阻止写入。')
    if(fs.existsSync(full))throw Error('文件已存在，请使用新名称。')
    return full
  }
  const file=check(),{bytes,after}=makeOffice(args)
  const auto=!c.timer&&!!c.allowFull?.()
  await ask(name,{before:null,after,digest:createHash('sha256').update(JSON.stringify(args)).digest('hex')},auto)
  if(auto&&!c.allowFull())throw Error('此模式不允许该操作。')
  check()
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(check(),bytes,{flag:'wx'})
  return '已创建 '+name+'。请提供可预览的文件链接。未经检查勿声称已验证排版或计算结果。'
}
