import fs from 'node:fs'
import {unzipSync} from 'fflate'
import {SaxesParser} from 'saxes'

const namespaces=new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main','http://purl.oclc.org/ooxml/wordprocessingml/main'])
const main='word/document.xml'
const invalid=()=>Error('无法提取 Word 正文，请检查文档格式、大小或加密状态。')

// Read the main story only. Never resolve relationships, macros or external resources.
export function wordParagraphs(file){
  const stat=fs.statSync(file)
  if(!stat.isFile()||stat.size>12_000_000)throw invalid()
  try{
    let found=false
    const parts=unzipSync(fs.readFileSync(file),{filter:entry=>{
      if(entry.name!==main)return false
      if(found||entry.originalSize>6_000_000)throw invalid()
      found=true
      return true
    }})
    if(!found)throw invalid()
    const xml=new TextDecoder('utf-8',{fatal:true}).decode(parts[main])
    const parser=new SaxesParser({xmlns:true})
    let body=false,skip=0,collect=false,line=null,depth=0
    const lines=[]
    parser.on('doctype',()=>{throw invalid()})
    parser.on('opentag',tag=>{
      if(++depth>128)throw invalid()
      if(skip){skip++;return}
      if(!namespaces.has(tag.uri))return
      if(tag.local==='body')body=true
      if(!body)return
      switch(tag.local){
        case 'del':case 'moveFrom':case 'drawing':case 'pict':skip=1;break
        case 'p':line='';break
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
        lines.push(line)
        line=null
      }
    })
    parser.write(xml).close()
    if(!lines.length)throw invalid()
    return lines
  }catch{throw invalid()}
}
