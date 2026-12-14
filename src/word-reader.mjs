import fs from 'node:fs'
import {unzipSync} from 'fflate'
import {SaxesParser} from 'saxes'

const namespaces=new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main','http://purl.oclc.org/ooxml/wordprocessingml/main'])
const main='word/document.xml'
const numbering='word/numbering.xml'
export const wordXmlLimit=6_000_000
const invalid=()=>Error('无法提取 Word 正文，请检查文档格式、大小或加密状态。')

const attr=(tag,name)=>Object.values(tag.attributes).find(a=>a.local===name&&namespaces.has(a.uri))?.value

// Resolve only simple, single-level markers. Unsupported outline formats and
// overrides must not introduce guessed numbers into a third-party document.
function markerReader(bytes){
  if(!bytes)return ()=>''
  const formats=new Map(),numbers=new Map()
  let def,num,depth=0
  const parser=new SaxesParser({xmlns:true})
  parser.on('doctype',()=>{throw invalid()})
  parser.on('opentag',tag=>{
    if(++depth>128)throw invalid()
    if(!namespaces.has(tag.uri))return
    const value=attr(tag,'val')
    switch(tag.local){
      case 'abstractNum':def={id:attr(tag,'abstractNumId'),start:1};break
      case 'num':num={id:attr(tag,'numId')};break
      case 'abstractNumId':if(num)num.type=value;break
      case 'lvlOverride':if(num)num.unsupported=true;break
      case 'lvl':if(def&&attr(tag,'ilvl')!=='0')def.unsupported=true;break
      case 'start':if(def)def.start=Number(value);break
      case 'numFmt':if(def)def.kind=value;break
      case 'lvlText':if(def)def.pattern=value;break
    }
  })
  parser.on('closetag',tag=>{
    depth--
    if(!namespaces.has(tag.uri))return
    if(tag.local==='abstractNum'&&def){formats.set(def.id,def);def=null}
    if(tag.local==='num'&&num){numbers.set(num.id,num);num=null}
  })
  parser.write(new TextDecoder('utf-8',{fatal:true}).decode(bytes)).close()
  return id=>{
    const num=id&&id!=='0'&&numbers.get(id),fmt=num&&formats.get(num.type)
    if(!fmt||num.unsupported||fmt.unsupported)return ''
    if(fmt.kind==='bullet'&&fmt.pattern==='•')return '• '
    if(fmt.kind!=='decimal'||!/^%1[.)]$/.test(fmt.pattern)||!Number.isSafeInteger(fmt.start))return ''
    num.next??=fmt.start
    return (num.next++)+fmt.pattern.slice(2)+' '
  }
}

// Only the main story and its local numbering part. Never resolve relationships,
// macros or external resources.
export function wordParagraphs(file){
  const stat=fs.statSync(file)
  if(!stat.isFile()||stat.size>12_000_000)throw invalid()
  return wordParagraphsFromBytes(fs.readFileSync(file))
}
export function wordParagraphsFromBytes(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length>16*1024*1024)throw invalid()
  try{
    let found=false,hasNumbers=false
    const parts=unzipSync(bytes,{filter:entry=>{
      if(entry.name===numbering){
        if(hasNumbers||entry.originalSize>1_500_000)throw invalid()
        hasNumbers=true
        return true
      }
      if(entry.name!==main)return false
      if(found||entry.originalSize>wordXmlLimit)throw invalid()
      found=true
      return true
    }})
    if(!found)throw invalid()
    const xml=new TextDecoder('utf-8',{fatal:true}).decode(parts[main])
    const parser=new SaxesParser({xmlns:true})
    const marker=markerReader(parts[numbering])
    let body=false,skip=0,collect=false,line=null,depth=0,numId
    const lines=[]
    parser.on('doctype',()=>{throw invalid()})
    parser.on('opentag',tag=>{
      if(++depth>128)throw invalid()
      if(skip){skip++;return}
      if(!namespaces.has(tag.uri))return
      if(tag.local==='body')body=true
      if(!body)return
      switch(tag.local){
        case 'del':case 'moveFrom':case 'drawing':case 'pict':case 'pPrChange':skip=1;break
        case 'p':line='';numId=undefined;break
        case 'numId':numId=attr(tag,'val');break
        case 't':collect=true;break
        case 'tab':if(line!==null)line+='\t';break
        case 'br':case 'cr':if(line!==null)line+='\n';break
      }
    })
    parser.on('text',text=>{if(collect&&line!==null)line+=text})
    parser.on('closetag',tag=>{
      depth--
      if(skip){skip--;return}
      if(!namespaces.has(tag.uri))return
      if(tag.local==='body')body=false
      if(tag.local==='t')collect=false
      if(tag.local==='p'&&line!==null){
        if(lines.length>=50000)throw invalid()
        lines.push(marker(numId)+line)
        line=null
      }
    })
    parser.write(xml).close()
    if(!lines.length)throw invalid()
    return lines
  }catch{throw invalid()}
}
