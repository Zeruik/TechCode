import {createHash} from 'node:crypto'
import {crc32} from 'node:zlib'
import {repack,unpack} from './office-parts.mjs'
import {makeOffice} from './create-office.mjs'
import {jpegFrame} from './preview-image.mjs'

export const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
export function requireOk(condition,why='请重新打开并核对内容。'){if(!condition)throw Error(why)}
export const templates=Object.freeze({
  photos:{name:'图片归档',action:'按文件的本地修改日期分组，逐张原样复制',input:'PNG、JPEG · 每张 24 MB 以内',limit:24*1024*1024},
  table:{name:'CSV 转 Excel',action:'每个 CSV 另存为一份表格，全部单元格保留为文本',input:'UTF-8 · 每份 128 KB 以内 · 最多 500 行',limit:128*1024},
  list:{name:'文件清单',action:'汇总名称、大小和修改时间，不读文件内容',input:'普通文件 · 不包含子目录',limit:Infinity}
})
export const known=k=>typeof k==='string'&&Object.hasOwn(templates,k)
export function describe(kind){
  requireOk(known(kind))
  const {name,action,input}=templates[kind]
  return {kind,name,action,input,icon:kind,schema:1,scope:'selected-folder',output:'new-files',limit:120}
}
export function propose(idea){
  requireOk(typeof idea==='string'&&idea.length<=800)
  const intents=[
    ['photos',/(?:图片|相片|相册|照片|图像|image|photo|png|jpeg|jpg)/i],
    ['table',/(?:[.]?csv|表格转换|转表格|转表工具|转\s*excel)/i],
    ['list',/(?:文件清单|本地清单|清单|文件列表|inventory|file list)/i]
  ]
  return intents.filter(([,match])=>match.test(idea)).map(([kind])=>describe(kind))
}

export function parseRows(raw){
  let text
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(raw)}
  catch{throw Error('请先将 CSV 另存为 UTF-8。')}
  const why='请核对 CSV 的引号、行数和内容长度。'
  requireOk(text&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text),why)
  const rows=[]
  let row=[],cell='',quoted=false,tail=false,count=0
  const next=()=>{
    requireOk(++count<=10000&&row.length<100&&cell.length<=3000,why)
    row.push(cell);cell='';tail=false
  }
  const line=()=>{next();requireOk(rows.length<500,why);rows.push(row);row=[]}
  for(let i=0;i<text.length;i++){
    const c=text[i]
    if(quoted){
      if(c!=='"')cell+=c
      else if(text[i+1]==='"'){cell+='"';i++}
      else{quoted=false;tail=true}
    }else if(c===',')next()
    else if(c==='\r'||c==='\n'){
      line()
      if(c==='\r'&&text[i+1]==='\n')i++
    }else if(c==='"'){requireOk(!tail&&!cell,why);quoted=true}
    else{requireOk(!tail,why);cell+=c}
  }
  requireOk(!quoted,why)
  if(row.length||cell||tail)line()
  return rows
}

// Only an integrity check of the container. Archiving never executes a
// decoder, modifies metadata, extracts embedded files or changes pixels.
function checkPicture(bytes,name){
  const invalid='图片格式或校验值异常，未复制。'
  if(/\.jpe?g$/i.test(name)){requireOk(jpegFrame(bytes),invalid);return}
  requireOk(/\.png$/i.test(name)&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a',invalid)
  let chunks=0,hasData=false
  for(let at=8;at+12<=bytes.length;){
    const size=bytes.readUInt32BE(at)
    const end=at+8+size
    requireOk(++chunks<=16384&&end+4<=bytes.length&&crc32(bytes.subarray(at+4,end))===bytes.readUInt32BE(end),invalid)
    const id=bytes.subarray(at+4,at+8).toString('latin1')
    if(chunks===1)requireOk(id==='IHDR'&&size===13&&bytes.readUInt32BE(at+8)&&bytes.readUInt32BE(at+12),invalid)
    if(id==='IDAT'&&size)hasData=true
    if(id==='IEND'){requireOk(hasData&&end+4===bytes.length&&size===0,invalid);return}
    at=end+4
  }
  throw Error(invalid)
}
export function outputBytes(kind,name,raw){
  requireOk(known(kind)&&kind!=='list'&&raw.length<=templates[kind].limit,'请核对输入格式及文件大小。')
  if(kind==='photos'){checkPicture(raw,name);return raw}
  requireOk(/\.csv$/i.test(name))
  const rows=parseRows(raw)
  return repack(unpack(makeOffice({file_path:'table.xlsx',rows},{fromCsv:true}).bytes))
}
export const listBytes=entries=>Buffer.from(JSON.stringify(entries,null,2)+'\n','utf8')

export function dateBucket(ms){
  const d=new Date(ms)
  requireOk(Number.isFinite(d.getTime()))
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(v=>String(v).padStart(2,'0')).join('-')
}
export function tryTemplate(kind){
  if(kind==='photos'){
    const example=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
    const day=dateBucket(new Date(2026,2,12,12))
    requireOk(hash(outputBytes(kind,'花.png',example))===hash(example))
    return '花.png → '+day+' / 花.png · SHA-256 ✓'
  }
  if(kind==='table'){
    const bytes=outputBytes('table','test.csv',Buffer.from('编号,名称\n001,海棠\n002,杏花'))
    return '3 行 × 2 列 · 001 保留为文本 · '+bytes.length+' B'
  }
  requireOk(kind==='list')
  return listBytes([{name:'观察记录.txt',bytes:120,modified:'2026-03-12'}]).toString().trim()
}
