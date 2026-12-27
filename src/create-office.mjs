import {newOfficeGrant} from './operation-policy.mjs'
import {zipSync,strToU8} from 'fflate'
import {createHash} from 'node:crypto'
import {wordParagraphs,wordXmlLimit} from './word-reader.mjs'
import {wordBody,verbatimWordBody} from './word-body.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {inside} from './paths.mjs'
import {checkSecrets,checkPageSerial} from './attachments.mjs'
import {readWordDrafts} from './word-drafts.mjs'
import {wordFigures} from './word-figures.mjs'
import {slideBoard,slideArtwork,fixedText} from './studio-layout.mjs'
import {readStudioSlides} from './studio-verify.mjs'
import {photoNote} from './studio-photos.mjs'
import {jpegFrame} from './preview-image.mjs'

const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const x='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const p='http://schemas.openxmlformats.org/presentationml/2006/main'
const a='http://schemas.openxmlformats.org/drawingml/2006/main'
const rel=(target,kind)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="'+office+'/'+kind+'" Target="'+target+'"/></Relationships>'
const invalid=()=>Error('文档内容无效或过长。')
function esc(s){
  if(typeof s!=='string'||/[\x00-\x1f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF\uFFFE\uFFFF]/u.test(s))throw invalid()
  return s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
}
function word(paragraphs,limit=1000,verbatim=false,figures){
  if(!Array.isArray(paragraphs)||!paragraphs.length||paragraphs.length>limit)throw invalid()
  const images=wordFigures(figures)
  const {body,after,numbers}=wordBody(paragraphs,w,esc,verbatim,images.drawings)
  checkSecrets(after)
  const links=rel('styles.xml','styles').replace('</Relationships>',images.links+'</Relationships>')
  const styles=[40,32,28].map((size,i)=>'<w:style w:type="paragraph" w:styleId="Heading'+(i+1)+'"><w:name w:val="heading '+(i+1)+'"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="'+i+'"/></w:pPr><w:rPr><w:b/><w:color w:val="243D55"/><w:sz w:val="'+size+'"/></w:rPr></w:style>').join('')
  return {after,parts:{
    ...images.parts,
    'word/document.xml':['wordprocessingml.document.main','<w:document xmlns:w="'+w+'"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>'],
    'word/styles.xml':['wordprocessingml.styles','<w:styles xmlns:w="'+w+'"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="23"/></w:rPr></w:style>'+styles+'</w:styles>'],
    'word/_rels/document.xml.rels':['',numbers?links.replace('</Relationships>','<Relationship Id="r2" Type="'+office+'/numbering" Target="numbering.xml"/></Relationships>'):links],
    ...(numbers?{'word/numbering.xml':['wordprocessingml.numbering',numbers]}:{})
  }}
}
// Only for the offline CSV importer. Keep quoted line breaks and tabs in
// their original cells, without relaxing the model-facing Office contract.
function csvText(value){
  return value.split(/([\r\n\t])/).map(part=>/^[\r\n\t]$/.test(part)?'&#'+part.charCodeAt(0)+';':esc(part)).join('')
}
function sheet(rows,fromCsv=false){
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
      if(typeof v==='string')return prefix+' t="inlineStr"><is><t xml:space="preserve">'+(fromCsv?csvText(s):esc(s))+'</t></is></c>'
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
const spTree='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
function textBox(id,name,x,y,cx,cy,body){
  return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+name+'"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'+
    '<p:spPr><a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>'+
    '<p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>'+body+'</p:txBody></p:sp>'
}
function runText(value,size,bold=false){
  return '<a:r><a:rPr lang="zh-CN" sz="'+size+'"'+(bold?' b="1"':'')+' dirty="0"/><a:t>'+esc(value)+'</a:t></a:r>'
}
function boardXml(board){
  const {background,shapes}=slideArtwork(board,esc)
  return '<p:sld xmlns:a="'+a+'" xmlns:r="'+office+'" xmlns:p="'+p+'"><p:cSld>'+background+'<p:spTree>'+spTree+
    shapes+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
}
function slideXml({title,bullets=[],index},design,total,photo){
  if(design)return boardXml(slideBoard({title,bullets},index-1,total,design,photo))
  const titlePara='<a:p><a:pPr algn="l"><a:spcAft><a:spcPts val="600"/></a:spcAft></a:pPr>'+runText(title,4000,true)+'</a:p>'
  const body=bullets.length?bullets.map(b=>'<a:p><a:pPr marL="342900" indent="-342900"><a:spcAft><a:spcPts val="600"/></a:spcAft><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>'+runText(b,2000)+'</a:p>').join(''):
    '<a:p>'+runText('',2000)+'</a:p>'
  return '<p:sld xmlns:a="'+a+'" xmlns:r="'+office+'" xmlns:p="'+p+'"><p:cSld><p:spTree>'+spTree+
    textBox(2,'Title',838200,457200,10515600,1325563,titlePara)+
    textBox(3,'Body',838200,1984375,10515600,3972238,body)+
    '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
}
// Re-read the actual objects for a local text change. Only use this small
// set of primitives if round-tripping reproduces the entire page, verbatim.
function fixedBoard(xml,view,photo){
  const color=part=>/<a:srgbClr val="([a-f0-9]{6})"/iu.exec(part)?.[1]
  const bg=color(xml)
  const shapes=xml.match(/<p:(sp|pic)>[\s\S]*?<\/p:\1>/gu)
  if(!bg||!shapes||shapes.length!==view.items.length)return
  const ops=[]
  for(const [k,part] of shapes.entries()){
    const item=view.items[k],box=item.rect
    if(!box||box.w<1||box.h<1)return
    const x=box.x/9525,y=box.y/9525,w=box.w/9525,h=box.h/9525
    if(item.kind==='picture'){
      if(!photo?.thumb)return
      ops.push({x,y,w,h,type:'photo',thumb:photo.thumb})
      continue
    }
    const op={x,y,w,h,color:color(part)}
    if(!op.color)return
    if(item.text){
      const run=/<a:rPr lang="zh-CN" sz="(\d{3,5})" b="([01])">/u.exec(part)
      const id=Number(item.key.split('/')[1]),size=Number(run?.[1])/75,bold=run?.[2]==='1'
      if(!Number.isInteger(size)||size<12||size>128||!Number.isInteger(id)||id<2||id>12)return
      ops.push({...op,type:'text',id,size,bold,text:item.text,lines:fixedText(item.text,w,h,size,bold)})
    }else if(part.includes('<a:custGeom>')){
      const points=[...part.matchAll(/<a:pt x="(-?\d{1,5})" y="(-?\d{1,5})"\/>/gu)].map(m=>[+m[1]/10000,+m[2]/10000])
      if(!points.length||points.length>250||points.some(pt=>pt.some(v=>v<0||v>1)))return
      ops.push({...op,type:'poly',points})
    }else ops.push({...op,type:part.includes('prst="ellipse"')?'ellipse':'rect'})
  }
  const board={bg,ops,layout:'fixed'}
  if('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+boardXml(board)===xml)return board
}
// Desktop-only preview. Foreign shapes and effects use the normal viewer.
export function designedPage({parts,view}){
  if(view.width!==12192000||view.height!==6858000||view.total>50)return
  const bytes=parts['ppt/slides/slide'+view.page+'.xml']
  if(!bytes||bytes.length>200000)return
  const xml=new TextDecoder().decode(bytes)
  const [title,...bullets]=view.items.map(s=>s.text).filter(Boolean)
  if(!title||title.length>54||bullets.length>5||!xml.includes('name="Art '))return
  try{
    let photo
    const pictures=view.items.filter(item=>item.kind==='picture')
    if(pictures.length){
      const source=parts['ppt/media/photo'+view.page+'.jpeg']
      const [item]=pictures
      if(pictures.length!==1||!item.thumb||!source||createHash('sha256').update(source).digest('hex')!==item.imageHash)return
      const frame=jpegFrame(Buffer.from(source))
      if(!frame)return
      photo={...frame,thumb:item.thumb}
    }
    const fixed=fixedBoard(xml,view,photo)
    if(fixed)return fixed
    for(const design of ['field','orbit','tide','ember','ink']){
      const input={title,bullets,index:view.page}
      const exact='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+slideXml(input,design,view.total,photo)
      if(exact===xml)return slideBoard(input,view.page-1,view.total,design,photo)
    }
  }catch{/* Edited or unsupported pages retain the position/reading view. */}
}
function themeXml(){
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<a:theme xmlns:a="'+a+'" name="TechCode"><a:themeElements>'+
    '<a:clrScheme name="TechCode"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>'+
    '<a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2><a:accent1><a:srgbClr val="C83932"/></a:accent1>'+
    '<a:accent2><a:srgbClr val="2563EB"/></a:accent2><a:accent3><a:srgbClr val="0F766E"/></a:accent3><a:accent4><a:srgbClr val="B45309"/></a:accent4>'+
    '<a:accent5><a:srgbClr val="7C3AED"/></a:accent5><a:accent6><a:srgbClr val="DB2777"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink>'+
    '<a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>'+
    '<a:fontScheme name="TechCode"><a:majorFont><a:latin typeface="Aptos Display"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>'+
    '<a:minorFont><a:latin typeface="Aptos"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>'+
    '<a:fmtScheme name="TechCode"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'+
    '<a:solidFill><a:schemeClr val="phClr"><a:satMod val="50000"/></a:schemeClr></a:solidFill>'+
    '<a:solidFill><a:schemeClr val="phClr"><a:shade val="80000"/></a:schemeClr></a:solidFill></a:fillStyleLst>'+
    '<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>'+
    '<a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>'+
    '<a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln></a:lnStyleLst>'+
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle>'+
    '<a:effectStyle><a:effectLst><a:outerShdw blurRad="57150" dist="19050" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="63000"/></a:srgbClr></a:outerShdw></a:effectLst></a:effectStyle></a:effectStyleLst>'+
    '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/></a:schemeClr></a:solidFill>'+
    '<a:solidFill><a:schemeClr val="phClr"><a:shade val="90000"/></a:schemeClr></a:solidFill></a:bgFillStyleLst></a:fmtScheme>'+
    '</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>'
}
function pptx(slides,design,photos=[]){
  if(!Array.isArray(slides)||!slides.length||slides.length>50)throw invalid()
  const list=slides.map((s,i)=>{
    if(!s||typeof s!=='object'||typeof s.title!=='string'||!s.title.trim()||s.title.length>200)throw invalid()
    const bullets=s.bullets===undefined?[]:s.bullets
    if(!Array.isArray(bullets)||bullets.length>12||bullets.some(b=>typeof b!=='string'||!b.trim()||b.length>300))throw invalid()
    return {title:s.title.trim(),bullets:bullets.map(b=>b.trim()),index:i+1}
  })
  const pml='xmlns:a="'+a+'" xmlns:r="'+office+'" xmlns:p="'+p+'"'
  const sldIds=list.map((s,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+(i+2)+'"/>').join('')
  const master='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster '+pml+'><p:cSld><p:spTree>'+spTree+
    '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'+
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'
  const layout='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout '+pml+' type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>'+spTree+
    '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'
  const presentation='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation '+pml+' saveSubsetFonts="1">'+
    '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+sldIds+'</p:sldIdLst>'+
    '<p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'
  const parts={
    'ppt/presentation.xml':['presentationml.presentation.main',presentation],
    'ppt/_rels/presentation.xml.rels':['',null],
    'ppt/slideMasters/slideMaster1.xml':['presentationml.slideMaster',master],
    'ppt/slideMasters/_rels/slideMaster1.xml.rels':['',null],
    'ppt/slideLayouts/slideLayout1.xml':['presentationml.slideLayout',layout],
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels':['',null],
    'ppt/theme/theme1.xml':['theme',themeXml()],
    'ppt/presProps.xml':['presentationml.presProps','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentationPr '+pml+'/>'],
    'ppt/viewProps.xml':['presentationml.viewProps','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewPr '+pml+'><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:slideViewPr><p:cSldViewPr><p:cViewPr varScale="1"><p:scale><a:sx n="104" d="100"/><a:sy n="104" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr><p:guideLst/></p:cSldViewPr></p:slideViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>']
  }
  const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="'+office+'/'+type+'" Target="'+target+'"/>'
  parts['ppt/_rels/presentation.xml.rels'][1]='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    rel('rId1','slideMaster','slideMasters/slideMaster1.xml')+list.map((s,i)=>rel('rId'+(i+2),'slide','slides/slide'+(i+1)+'.xml')).join('')+
    rel('rId'+(list.length+2),'presProps','presProps.xml')+rel('rId'+(list.length+3),'viewProps','viewProps.xml')+
    rel('rId'+(list.length+4),'theme','theme/theme1.xml')+'</Relationships>'
  parts['ppt/slideMasters/_rels/slideMaster1.xml.rels'][1]='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    rel('rId1','slideLayout','../slideLayouts/slideLayout1.xml')+rel('rId2','theme','../theme/theme1.xml')+'</Relationships>'
  parts['ppt/slideLayouts/_rels/slideLayout1.xml.rels'][1]='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    rel('rId1','slideMaster','../slideMasters/slideMaster1.xml')+'</Relationships>'
  list.forEach((s,i)=>{
    const photo=photos.find(p=>p.page===s.index),name='photo'+s.index+'.jpeg'
    if(photo)parts['ppt/media/'+name]=['',photo.data]
    parts['ppt/slides/slide'+(i+1)+'.xml']=['presentationml.slide',slideXml(s,design,list.length,photo)]
    parts['ppt/slides/_rels/slide'+(i+1)+'.xml.rels']=['','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
      rel('rId1','slideLayout','../slideLayouts/slideLayout1.xml')+(photo?rel('rId2','image','../media/'+name):'')+'</Relationships>']
  })
  return {after:list.map((s,i)=>(i+1)+'. '+s.title+(s.bullets.length?'\n'+s.bullets.map(b=>'   - '+b).join('\n'):'')).join('\n')+photoNote(photos),parts}
}
export function makeOffice(args,{verbatim=false,fromCsv=false,design,photos}={}){
  const {file_path:name,paragraphs,rows,slides}=args,raw=JSON.stringify(args)
  if(raw.length>150000||Object.keys(args).length!==2)throw invalid()
  checkSecrets(raw)
  const docx=/\.docx$/i.test(name),pptxFile=/\.pptx$/i.test(name)
  if(!docx&&!pptxFile&&!/\.xlsx$/i.test(name))throw invalid()
  return packOffice(docx?word(paragraphs,1000,verbatim):pptxFile?pptx(slides,design,design?photos:undefined):sheet(rows,fromCsv),docx,pptxFile)
}
function packOffice({after,parts},docx,pptxFile){
  if(!after.trim())throw invalid()
  const main=docx?'word/document.xml':pptxFile?'ppt/presentation.xml':'xl/workbook.xml'
  const png=Object.keys(parts).some(name=>name.endsWith('.png'))?'<Default Extension="png" ContentType="image/png"/>':''
  const jpeg=Object.keys(parts).some(name=>name.endsWith('.jpeg'))?'<Default Extension="jpeg" ContentType="image/jpeg"/>':''
  const types=png+jpeg+Object.entries(parts).filter(([,entry])=>entry[0]).map(([part,[kind]])=>
    '<Override PartName="/'+part+'" ContentType="application/vnd.openxmlformats-officedocument.'+kind+'+xml"/>').join('')
  parts['_rels/.rels']=['',rel(main,'officeDocument')]
  parts['[Content_Types].xml']=['','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+types+'</Types>']
  const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const files=Object.fromEntries(Object.entries(parts).map(([name,[,xml]])=>[name,xml instanceof Uint8Array?xml:strToU8(xml.startsWith('<?xml')?xml:declaration+xml)]))
  if(docx&&files[main].length>wordXmlLimit)throw invalid()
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
  const file=check(),merge=Object.hasOwn(args,'sections')
  if(merge&&(!c.enableWordSections||c.timer||!/\.docx$/i.test(name)||Object.keys(args).length!==2))throw invalid()
  const staged=merge?readWordDrafts(c,args.sections):null
  let document
  try{
    const verbatim=verbatimWordBody.test(c.prompt||'')||/(?:逐字(?:保留|照抄|写入)|原样(?:保留|复制)|保留\s*Markdown\s*(?:标记|符号))/iu.test(c.prompt||'')
    document=merge?packOffice(word(staged.paragraphs,2400,false,staged.figures),true,false):makeOffice(args,{verbatim,design:c.slideDesign,photos:c.slidePhotos})
  }catch(error){
    if(!merge&&name.toLowerCase().endsWith('.pptx')&&error.message===invalid().message)
      error.code='INVALID_PPT_CONTENT'
    throw error
  }
  const {bytes,after}=document
  if(!merge&&/\.docx$/iu.test(name))c.wordRequest?.check(args.paragraphs)
  if(!merge&&/\.docx$/iu.test(name))checkPageSerial([...(c.mediaInput||[]),...(c.pageReads?.values()||[])],c.prompt,after)
  const hash=createHash('sha256').update(JSON.stringify(merge?[name,staged.parts]:args))
  if(c.slideDesign)hash.update(bytes)
  if(/\.docx$/iu.test(name))hash.update(after)
  const digest=hash.digest('hex')
  const permit=issued=>merge||c.timer?undefined:c.allowFull?.()?'full':newOfficeGrant(c,name,issued)
  const grant=permit(),auto=grant==='assist'?'assist':!!grant
  const preview=merge?'分章来源（按此顺序）：\n'+staged.parts.map(p=>[p.name,p.rule,
    p.image&&'标题下插图 '+p.image.name+' · SHA-256 '+p.image.hash].filter(Boolean).join(' · ')).join('\n')+'\n\n正文：\n'+after:after
  await ask(name,{before:null,after:preview,digest,...(merge?{wordSections:{chapters:staged.parts.length,paragraphs:staged.paragraphs.length}}:{})},auto)
  if(auto&&grant!==permit(true))throw Error('此模式不允许该操作。')
  if(merge&&c.hasInserts?.())throw Error('收到新指令，本次分章合并已停止。')
  if(c.slideDesign&&c.hasInserts?.())throw Error('收到补充要求，演示稿尚未保存。')
  check()
  if(merge&&JSON.stringify(readWordDrafts(c,args.sections).parts)!==JSON.stringify(staged.parts))throw Error('分章草稿在确认期间有变动，请重新预览并确认。')
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(check(),bytes,{flag:'wx'})
  if(merge){
    const written=inside(c.project,name)
    if(fs.statSync(written).size!==bytes.length||!fs.readFileSync(written).equals(bytes))
      throw Error('Word 已写入，但磁盘内容与确认版本不一致。请核对文件，避免重复创建。')
  }
  const sha256=createHash('sha256').update(bytes).digest('hex')
  c.officeWritten?.({bytes:bytes.length,sha256})
  if(/\.pptx$/iu.test(name)){
    try{
      const photos=[]
      const slides=readStudioSlides(c.project,name,{bytes:bytes.length,sha256},photos)
      if(photos.length!==(c.slidePhotos?.length||0)||photos.some((p,i)=>
        p.page!==c.slidePhotos[i].page||p.digest!==c.slidePhotos[i].digest))throw invalid()
      const expected=args.slides.map(s=>({title:s.title.trim(),bullets:(s.bullets||[]).map(v=>v.trim())}))
      if(JSON.stringify(slides)!==JSON.stringify(expected))throw invalid()
      c.slidesVerified?.(slides.length)
      return '已创建 '+name+'。已从磁盘按放映顺序读回 '+slides.length+' 页，核对了每页标题和正文。视觉效果和事实需另行核对。'
    }catch{throw Error('演示稿已写入，但逐页回读未通过。请核对文件，避免重复创建。')}
  }
  if(/\.docx$/iu.test(name)){
    try{
      const lines=wordParagraphs(inside(c.project,name))
      const expected=after.split('\n')
      if(lines.length!==expected.length||lines.some((line,i)=>line!==expected[i]))throw invalid()
      c.wordVerified?.(lines.length)
      return '已创建 '+name+'。已从磁盘逐段核对 '+lines.length+' 段正文，内容与写入请求一致。可用 Read 复核正文。排版与事实需另行核对。'
    }catch{throw Error('Word 文件已写入，正文回读校验失败。请检查原件，避免重复创建。')}
  }
  return '已创建 '+name+'。请提供可预览的文件链接。未经检查勿声称已验证排版或计算结果。'
}
