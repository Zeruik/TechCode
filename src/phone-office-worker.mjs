import {parentPort,workerData} from 'node:worker_threads'
import {unzipSync} from 'fflate'
import {SaxesParser} from 'saxes'
import {word} from './legacy-word.mjs'
import {wordParagraphsFromBytes} from './word-reader.mjs'
import {readXls} from './phone-xls.mjs'

// This worker receives one transferred document, never a filesystem path.
// Ignore all macros, embedding streams, images and external relationships.
const ensure=ok=>{if(!ok)throw Error('Invalid office file')}
const limit=400000
const utf=new TextDecoder('utf-8',{fatal:true})
const yes=v=>v==='1'||v==='true'
const children=(n,name)=>n?.children.filter(c=>c.name===name)||[]
const child=(n,name)=>n?.children.find(c=>c.name===name)
function* below(n,name){
  for(const c of n.children){
    if(c.name===name)yield c
    else yield* below(c,name)
  }
}
const text=n=>Array.from(below(n,'t'),v=>v.text).join('')

function xml(raw,expected){
  ensure(raw)
  const parser=new SaxesParser({xmlns:true}),stack=[]
  let root,count=0
  parser.on('doctype',()=>ensure(false))
  parser.on('opentag',tag=>{
    ensure(++count<=100000&&stack.length<64)
    const attrs=Object.create(null)
    for(const a of Object.values(tag.attributes))attrs[a.name]=a.value
    const node={name:tag.local,attrs,children:[],text:''}
    if(stack.length)stack.at(-1).children.push(node)
    else root=node
    stack.push(node)
  })
  function content(value){
    const n=stack.at(-1)
    if(n?.name==='t'||n?.name==='v')n.text+=value
  }
  parser.on('text',content)
  parser.on('cdata',content)
  parser.on('closetag',()=>{stack.pop()})
  parser.write(utf.decode(raw)).close()
  ensure(root?.name===expected)
  return root
}
function parts(bytes,book){
  const wanted=book?/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[\w-]+\.xml)$/:
    /^ppt\/(?:presentation\.xml|(?:_rels\/)?presentation\.xml\.rels|slides\/[\w-]+\.xml)$/
  let sum=0,entries=0
  const seen=new Set()
  return unzipSync(bytes,{filter:e=>{
    ensure(++entries<=2000)
    if(!wanted.test(e.name))return false
    ensure(!seen.has(e.name)&&e.originalSize<=6_000_000&&(sum+=e.originalSize)<=12_000_000)
    seen.add(e.name)
    return true
  }})
}
function targets(data,book){
  const rel=book?'xl/_rels/workbook.xml.rels':'ppt/_rels/presentation.xml.rels'
  const root=xml(data[rel]||(!book&&data['ppt/presentation.xml.rels']),'Relationships')
  const files=new Map()
  for(const {attrs:a} of children(root,'Relationship')){
    if(a.TargetMode==='External')continue
    ensure(a.Id&&!files.has(a.Id))
    files.set(a.Id,a.Target)
  }
  const seen=new Set()
  return entry=>{
    const target=files.get(entry.attrs['r:id'])
    ensure(target)
    const key=target.startsWith('/')?target.slice(1):(book?'xl/':'ppt/')+target
    ensure((book?/^xl\/worksheets\/[\w-]+\.xml$/:/^ppt\/slides\/[\w-]+\.xml$/).test(key)&&data[key]&&!seen.has(key))
    seen.add(key)
    return data[key]
  }
}
function spreadsheet(data,add){
  const wb=xml(data['xl/workbook.xml'],'workbook')
  const sheets=children(child(wb,'sheets'),'sheet'),resolve=targets(data,true)
  const strings=data['xl/sharedStrings.xml']?children(xml(data['xl/sharedStrings.xml'],'sst'),'si').map(text):[]
  ensure(sheets.length<=100)
  for(const sheet of sheets){
    if((sheet.attrs.state||'visible')!=='visible')continue
    const page=xml(resolve(sheet),'worksheet')
    const hidden=children(child(page,'cols'),'col').filter(c=>yes(c.attrs.hidden))
    const rows=new Map()
    let last=0,cells=0,sum=0
    for(const row of children(child(page,'sheetData'),'row')){
      const number=Number(row.attrs.r||last+1)
      ensure(Number.isInteger(number)&&number>last)
      last=number
      if(yes(row.attrs.hidden))continue
      const values=[]
      for(const c of children(row,'c')){
        const ref=c.attrs.r?.match(/^([A-Z]{1,3})(\d+)$/)
        ensure(!c.attrs.r||ref&&+ref[2]===number)
        const column=ref?[...ref[1]].reduce((n,ch)=>26*n+ch.charCodeAt(0)-64,0):values.length+1
        if(hidden.some(h=>column>=+h.attrs.min&&column<=+h.attrs.max))continue
        const type=c.attrs.t,v=child(c,'v')?.text
        let value=v
        if(type==='inlineStr')value=text(c)
        else if(type==='s'){
          ensure(/^\d+$/.test(v)&&+v<strings.length)
          value=strings[+v]
        }else if(type==='b'&&v!=null)value=yes(v)?'TRUE':'FALSE'
        if(!value&&child(c,'f'))value='[公式无缓存值]'
        if(!value)continue
        ensure(++cells<=16000&&column<=100&&number<=500&&(sum+=value.length)<=limit&&values[column-1]==null)
        values[column-1]=value
      }
      if(values.length)rows.set(number,values)
    }
    add(sheet.attrs.name,rows)
  }
}
function slides(data,append){
  const root=xml(data['ppt/presentation.xml'],'presentation')
  const entries=children(child(root,'sldIdLst'),'sldId'),resolve=targets(data,false)
  ensure(entries.length<=240)
  for(const [index,entry] of entries.entries()){
    const slide=xml(resolve(entry),'sld')
    if(['0','false'].includes(slide.attrs.show))continue
    let header=false
    for(const shape of below(slide,'spTree')){
      for(const p of below(shape,'p')){
        const line=text(p).trim()
        if(!line)continue
        if(!header)append('[Slide '+(index+1)+' / '+entries.length+']\n')
        header=true
        append(line+'\n')
      }
    }
  }
}
function extract({data,ext}){
  ensure(data instanceof Uint8Array&&data.length>0&&data.length<=16*1024*1024)
  const bytes=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
  if(ext==='doc'||ext==='xls'){
    ensure(bytes.subarray(0,8).toString('hex')==='d0cf11e0a1b11ae1')
    if(ext==='doc')return word(bytes).replace(/\r/g,'\n')
  }else{
    ensure(bytes.readUInt32LE(0)===0x04034b50)
    if(ext==='docx')return wordParagraphsFromBytes(bytes).join('\n')
  }
  let result=''
  function append(value){ensure(result.length+value.length<=limit);result+=value}
  function add(name,rows){
    if(!rows.size)return
    ensure(name&&name.length<=128)
    append('['+name+']\n')
    for(const n of [...rows.keys()].sort((a,b)=>a-b)){
      const values=rows.get(n).map(v=>v.replace(/[\r\n\t]+/g,' '))
      append(n+'\t'+values.join('\t')+'\n')
    }
  }
  if(ext==='xls')readXls(bytes,add)
  else if(ext==='xlsx')spreadsheet(parts(bytes,true),add)
  else if(ext==='pptx')slides(parts(bytes,false),append)
  else ensure(false)
  return result.trimEnd()
}
try{
  const output=extract(workerData)
  ensure(output.trim()&&output.length<=limit)
  parentPort.postMessage(output)
}catch{parentPort.postMessage(null)}
