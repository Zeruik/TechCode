import path from 'node:path'
import {createHash} from 'node:crypto'
import {crc32,inflateRawSync} from 'node:zlib'
import {zipSync,strToU8} from 'fflate'
import {SaxesParser} from 'saxes'

export const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
export const ensure=(value,message='无法可靠识别文档结构。请使用未加密的标准 Office 副本。')=>{
  if(!value)throw Error(message)
}
const decode=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
const pathName=path.posix
const badName=/(?:^|\/)\.{1,2}(?:\/|$)|^\/|[:\\\0-\x1f]|(?:^|\/)(?:__proto__|constructor|prototype)(?:\/|$)/i
export const maxDocSize=16*1024*1024

// Inspect the directory before allocating. Reject duplicates, disguised
// active content, encryption, ambiguous paths, ZIP64 and oversized entries.
// A second, independent central directory CRC check covers every decoded part.
function directory(raw,office){
  const data=Buffer.from(raw.buffer,raw.byteOffset,raw.byteLength)
  ensure(data.length>=22&&data.length<=maxDocSize)
  let end=data.length-22
  while(end>=0&&end>=data.length-65557&&data.readUInt32LE(end)!==0x06054b50)end--
  ensure(end>=0&&end+22+data.readUInt16LE(end+20)===data.length&&data.readUInt32LE(end+4)===0)
  const count=data.readUInt16LE(end+10),start=data.readUInt32LE(end+16)
  ensure(start+data.readUInt32LE(end+12)===end&&count===data.readUInt16LE(end+8)&&count>0&&count<=1800)
  let at=start,total=0
  const entries=new Map(),keys=new Set(),bounds=[]
  for(let i=0;i<count;i++){
    ensure(at+46<=end&&data.readUInt32LE(at)===0x02014b50)
    const flags=data.readUInt16LE(at+8),method=data.readUInt16LE(at+10),length=data.readUInt32LE(at+24)
    const packed=data.readUInt32LE(at+20),n=data.readUInt16LE(at+28)
    const local=data.readUInt32LE(at+42),name=decode.decode(data.subarray(at+46,at+46+n))
    const key=name.normalize('NFC').toLowerCase()
    ensure(!(flags&0x41)&&[0,8].includes(method)&&n>=1&&n<=400&&!badName.test(name)&&!keys.has(key))
    if(office)ensure(!/(_xmlsignatures\/|\.bin$|(?:^|\/)(?:embeddings|activex|externallinks)\/)/.test(key),'文档含有签名、外部链接或嵌入对象。仅支持预览。')
    ensure(length<=12*1024*1024&&(total+=length)<=40*1024*1024&&(method!==0||packed===length))
    ensure(local+30<=start&&data.readUInt32LE(local)===0x04034b50&&data.readUInt16LE(local+6)===flags&&
      data.readUInt16LE(local+8)===method&&data.readUInt16LE(local+26)===n&&
      data.subarray(at+46,at+46+n).equals(data.subarray(local+30,local+30+n)))
    const finish=local+30+n+data.readUInt16LE(local+28)+packed
    ensure(finish<=start)
    bounds.push([local,finish])
    keys.add(key)
    entries.set(name,{length,crc:data.readUInt32LE(at+16),method,payload:data.subarray(finish-packed,finish)})
    at+=46+n+data.readUInt16LE(at+30)+data.readUInt16LE(at+32)
  }
  bounds.sort((a,b)=>a[0]-b[0])
  ensure(at===end&&bounds.every(([pos],i)=>i===0?pos===0:pos>=bounds[i-1][1]))
  return entries
}

function readEntry(e){
  const bytes=e.method===0?e.payload:inflateRawSync(e.payload,{maxOutputLength:Math.max(1,e.length)})
  ensure(bytes&&bytes.length===e.length&&crc32(bytes)===e.crc,'文档内部校验失败，未生成副本。')
  return bytes
}

// Validate the archive envelope but decode only the EDA manifest requested by
// the user. Unrelated entries are neither inflated nor treated as file paths.
export function boardManifest(raw){
  const entry=directory(raw,false).get('project.json')
  if(!entry)return null
  if(entry.length>512*1024)return {oversized:true}
  return {text:decode.decode(readEntry(entry))}
}

export function unpack(raw){
  const entries=directory(raw,true)
  const parts=Object.create(null)
  ensure(entries.has('[Content_Types].xml')&&entries.has('_rels/.rels'))
  for(const [name,e] of entries){
    const bytes=readEntry(e)
    parts[name]=bytes
    if(name.endsWith('.rels')){
      const root=xml(bytes,'Relationships')
      for(const r of root.children){
        const target=r.attrs.Target
        ensure(!r.attrs.TargetMode||r.attrs.TargetMode==='Internal','当前版本不会修改含外部链接的文件。')
        ensure(target&&!/^[a-z]+:|^\/\/|\\|%2e|%5c/i.test(target))
      }
    }
  }
  ensure(!/macroEnabled|vbaProject|activeX|oleObject/i.test(decode.decode(parts['[Content_Types].xml'])))
  return parts
}

export const ns=Object.freeze({
  slide:'http://schemas.openxmlformats.org/presentationml/2006/main',
  drawing:'http://schemas.openxmlformats.org/drawingml/2006/main',
  rel:'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  word:'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  sheet:'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
})

export function xml(bytes,rootName,uri){
  ensure(bytes&&bytes.length<=6000000)
  const text=decode.decode(bytes),parser=new SaxesParser({xmlns:true}),stack=[]
  let root,count=0
  parser.on('doctype',()=>ensure(false))
  parser.on('opentag',tag=>{
    ensure(++count<=120000&&stack.length<64)
    const attrs=Object.create(null),rels=Object.create(null)
    for(const a of Object.values(tag.attributes)){
      if(!a.uri)attrs[a.local]=a.value
      if(a.uri===ns.rel)rels[a.local]=a.value
      if(a.uri===ns.word)attrs['w:'+a.local]=a.value
    }
    const node={name:tag.local,uri:tag.uri,attrs,rels,children:[],text:'',open:text.lastIndexOf('<',parser.position-1),start:parser.position}
    node.hasAttributes=Object.values(tag.attributes).some(a=>a.uri!=='http://www.w3.org/2000/xmlns/')
    if(stack.length)stack.at(-1).children.push(node)
    else root=node
    stack.push(node)
  })
  parser.on('text',s=>{if(stack.length)stack.at(-1).text+=s})
  parser.on('cdata',s=>{if(stack.length)stack.at(-1).text+=s})
  parser.on('closetag',tag=>{
    const node=stack.pop()
    node.end=tag.isSelfClosing?node.start:text.lastIndexOf('<',parser.position-1)
    node.after=parser.position
  })
  parser.write(text).close()
  ensure(root?.name===rootName&&(!uri||root.uri===uri))
  return root
}
export const children=(node,name,uri)=>node?.children.filter(n=>n.name===name&&(!uri||n.uri===uri))||[]
export const one=(node,name,uri)=>{
  const matches=children(node,name,uri)
  ensure(matches.length===1)
  return matches[0]
}
export function* descendants(node,name,uri){
  for(const n of node?.children||[]){
    if(n.name===name&&(!uri||n.uri===uri))yield n
    yield* descendants(n,name,uri)
  }
}

export function relationship(parts,file){
  const base=pathName.dirname(file)
  const key=pathName.join(base,'_rels',pathName.basename(file)+'.rels')
  const entries=new Map()
  for(const r of xml(parts[key],'Relationships').children){
    const {Id,Target,Type}=r.attrs
    ensure(r.name==='Relationship'&&Id&&Type&&Target&&!entries.has(Id))
    entries.set(Id,{type:Type,path:Target.startsWith('/')?Target.slice(1):pathName.join(base,Target)})
  }
  return (id,kind,pattern)=>{
    const row=entries.get(id)
    ensure(row?.type===ns.rel+'/'+kind&&pattern.test(row.path)&&parts[row.path])
    return row.path
  }
}
export const literal=(parts,part,node)=>{
  const value=decode.decode(parts[part]).slice(node.start,node.end)
  ensure(!node.children.length&&!value.includes('<')&&node.end>node.start,'请选取无批注、域或混合格式的正文。')
  return {part,start:node.start,end:node.end,value}
}
export function positionOf(parts,part,node,name){
  const text=decode.decode(parts[part]).slice(node.open,node.start)
  const attr=new RegExp('\\s'+name+'\\s*=\\s*(["\\x27])(-?\\d+)\\1','g')
  const matches=[...text.matchAll(attr)]
  ensure(matches.length===1&&matches[0][2]===node.attrs[name])
  const start=node.open+matches[0].index+matches[0][0].indexOf(matches[0][1])+1
  return {part,start,end:start+matches[0][2].length,value:matches[0][2]}
}
export const escapeXml=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
export function patchParts(parts,changes){
  ensure(changes.length>0)
  const next={...parts}
  for(const part of new Set(changes.map(c=>c.part))){
    let s=decode.decode(parts[part]),bound=s.length
    for(const {start,end,value,to} of changes.filter(c=>c.part===part).sort((a,b)=>b.start-a.start)){
      ensure(start>=0&&start<=end&&end<=bound&&s.slice(start,end)===value&&typeof to==='string')
      s=s.slice(0,start)+to+s.slice(end)
      bound=start
    }
    next[part]=strToU8(s)
  }
  return next
}
export function verifyParts(original,candidate,changes){
  const expected=patchParts(original,changes)
  const actual=unpack(candidate)
  ensure(Object.keys(actual).length===Object.keys(expected).length)
  for(const [k,bytes] of Object.entries(expected)){
    ensure(actual[k]&&Buffer.from(bytes).equals(actual[k]),'检测到目标以外的修改。副本未通过核验。')
  }
  return actual
}
export const repack=parts=>Buffer.from(zipSync(parts,{level:3,mtime:new Date(2020,0,1)}))
