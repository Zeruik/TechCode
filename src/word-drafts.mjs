import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {inside,fileKey} from './paths.mjs'
import {checkSecrets} from './attachments.mjs'
import {chapterSpecs,checkChapter,wordLimits} from './word-contract.mjs'
import {readFigure,maxFigureBytes} from './word-figures.mjs'

const invalid=()=>Error('Word 分章草稿必须是同批次、不同名的项目内 UTF-8 Markdown 文件，且不能超出合并上限。')
const decoder=new TextDecoder('utf-8',{fatal:true})
const draftPath=/^techcode-drafts[\\/]([a-z\d][a-z\d-]{0,31})[\\/]([\p{L}\p{N}][\p{L}\p{N}_-]{0,63})\.md$/u
export const isWordDraftPath=name=>typeof name==='string'&&draftPath.test(name)

// A small local model can exhaust its context on unrelated schema or the
// whole previous chapter before it ever gets to the requested correction.
// Narrow only an explicit focused edit with one exact relative draft path.
export function draftEditTarget(c){
  if(c.provider!=='local'||c.mode!=='review'||c.worker||c.plan||c.timer||c.companion||c.chatOnly||
    c.goal||c.retryNotes||c.skills?.length||c.mediaInput?.length||c.textTeam||c.xiumiDraft)return null
  const text=(c.prompt||'').trim()
  if(text.startsWith('/')||!/只改|(?:只|仅|精确|定点|单独|仅需|只需|只要)\s*(?:编辑|修改|改动|替换|修订|修复|改写)/u.test(text)||
    /如何|如果|不要|不必|禁止|无需|先讨论|请勿|暂不|另存|新建|联网|浏览器|合并|插件|技能|分工|脚本|命令/u.test(text))return null
  const paths=[...text.matchAll(/(?<![a-z0-9_./\\:-])techcode-drafts[\\/][a-z\d-]+[\\/][\p{L}\p{N}_-]+\.md(?![A-Za-z0-9_./\\:-])/gu)]
  if(paths.length!==1||text.split('techcode-drafts').length!==2||!isWordDraftPath(paths[0][0]))return null
  return paths[0][0].replaceAll('\\','/')
}
// When a user provides a literal single-replacement object, bind those exact
// fields rather than allowing transcription by the model to change the text.
function literal(c,target){
  if(!c||draftEditTarget(c)!==target)return null
  const json=/\{[^{}]{1,3000}\}\s*(?=[。.]?\s*$)/u.exec(c.prompt)?.[0]
  if(!json||json.split('"file_path"').length!==2||json.split('"old_string"').length!==2||json.split('"new_string"').length!==2)return null
  try{
    const value=JSON.parse(json)
    if(Object.keys(value).length!==3||value.file_path!==target||typeof value.new_string!=='string'||
      typeof value.old_string!=='string'||!value.old_string.trim()||/[\r\n]/u.test(value.old_string+value.new_string))return null
    return value
  }catch{return null}
}
export function draftEditArgs(target,tool,args,c){
  if(!isWordDraftPath(target)||!['Read','Edit'].includes(tool)||!isWordDraftPath(args?.file_path)||
    args.file_path.replaceAll('\\','/')!==target||args.replace_all)
    throw Error('本次仅可核对和定点修改指定的分章草稿。')
  if(tool==='Edit')return literal(c,target)??{file_path:target,old_string:args.old_string,new_string:args.new_string}
  return {file_path:target,offset:args.offset,limit:Number.isInteger(args.limit)&&args.limit>0?Math.min(12,args.limit):12}
}

// Called only after Read has verified and loaded the requested project file.
// A paragraph number is usually not the physical line in a later chapter.
export function chapterOffset(c,args,text){
  if(!isWordDraftPath(args.file_path)||draftEditTarget(c)!==args.file_path)return null
  const old=literal(c,args.file_path)?.old_string
  if(old){
    const index=text.indexOf(old)
    if(index!==-1&&index===text.lastIndexOf(old))return text.slice(0,index).split('\n').length-1
  }
  const numbers=new Set(Array.from(c.prompt.matchAll(/第\s*(\d{1,6})\s*段/gu),m=>Number(m[1])))
  if(numbers.size!==1)return null
  const [n]=numbers
  let index=null
  const lines=text.split('\n')
  for(let i=0;i<lines.length;i++){
    const m=/^(?:第(\d{1,6})段[：: ]|(\d{1,6})[.、)）]|【(\d{1,6})】|\[(\d{1,6})\])/u.exec(lines[i])
    if(!m||Number(m[1]||m[2]||m[3]||m[4])!==n)continue
    if(index!==null)return null
    index=i
  }
  return index
}

// Constrain the replacement *inside* the numbered paragraph, even if the
// phrase is unique elsewhere in the file. Leave all non-draft edits alone.
export function chapterEdit(c,args,before){
  const path=args.file_path
  if(!isWordDraftPath(path)||draftEditTarget(c)!==path)return null
  const numbers=new Set(Array.from(c.prompt.matchAll(/第\s*(\d{1,6})\s*段/gu),m=>Number(m[1])))
  if(numbers.size!==1)return null
  const [wanted]=numbers
  const {old_string:old,new_string:replacement}=args
  const no=()=>{throw Error('第 '+wanted+' 段无法唯一匹配或需要跨段修改。请先核对原文和段号。')}
  if(!old||typeof replacement!=='string'||args.replace_all||/[\r\n]/u.test(old+replacement))no()
  const lines=before.split('\n')
  const prefix=line=>/^(?:第\d{1,6}段[：: ]|\d{1,6}[.、)）]|【\d{1,6}】|\[\d{1,6}\])/u.exec(line)?.[0]||''
  const hasNumber=line=>Number(prefix(line).match(/\d+/u)?.[0])===wanted
  let found=-1
  for(let i=0;i<lines.length;i++)if(hasNumber(lines[i])){
    if(found>=0)no()
    found=i
  }
  if(found===-1){
    // A missing paragraph may be restored only over the exact, explicitly
    // supplied unnumbered placeholder. It must itself be unique.
    if(!literal(c,path)||prefix(old)||!hasNumber(replacement))no()
    const matches=lines.map((line,i)=>line.replace(/\r$/u,'')===old?i:-1).filter(i=>i>=0)
    if(matches.length!==1)no()
    found=matches[0]
  }
  const line=lines[found]
  const start=line.indexOf(old)
  if(start===-1||start!==line.lastIndexOf(old))no()
  const next=line.slice(0,start)+replacement+line.slice(start+old.length)
  if(!hasNumber(next)||prefix(line)&&prefix(line)!==prefix(next))no()
  lines[found]=next
  return lines.join('\n')
}

function readFile({project:root,signal,isDirty},name,limit){
  signal.throwIfAborted()
  const full=inside(root,name)
  if(isDirty?.(full))throw Error('分章草稿有未保存的编辑，请保存后再合并。')
  const expected=fs.lstatSync(full)
  if(!expected.isFile()||expected.nlink!==1)throw invalid()
  if(expected.size>limit)throw Error('文件为 '+expected.size+' 字节，超过 '+limit+' 字节限制，请拆分或缩小文件。')
  const fd=fs.openSync(full,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0))
  try{
    const opened=fs.fstatSync(fd)
    if(!opened.isFile()||opened.nlink!==1||opened.ino!==expected.ino||opened.dev!==expected.dev||opened.size>limit)throw invalid()
    const bytes=Buffer.alloc(opened.size+1)
    let length=0
    while(length<bytes.length){
      const count=fs.readSync(fd,bytes,length,bytes.length-length,null)
      if(!count)break
      length+=count
    }
    const closed=fs.fstatSync(fd)
    if(length!==opened.size||closed.size!==opened.size||closed.mtimeMs!==opened.mtimeMs||closed.ctimeMs!==opened.ctimeMs)throw invalid()
    const raw=bytes.subarray(0,length)
    return {raw,length,hash:createHash('sha256').update(raw).digest('hex')}
  }finally{fs.closeSync(fd)}
}

function readDraft(c,name,spec){
  const {raw,length,hash}=readFile(c,name,wordLimits.fileBytes)
  let text
  try{text=decoder.decode(raw)}catch{throw invalid()}
  checkSecrets(text)
  const lines=text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n')
  checkChapter(lines,spec)
  return {length,lines,hash}
}

export function wordDraftReceipt(c,file){
  if(!isWordDraftPath(file))throw invalid()
  return readDraft(c,file).hash
}

// Only the explicit, gated Word entry point uses this. Keep drafts independent
// of completion order; accept the lead's ordered list rather than directory discovery.
export function readWordDrafts(c,files){
  const paragraphs=[],parts=[],figures=[],seen=new Set(),issues=[]
  let bytes=0,imageBytes=0,batch
  for(const spec of chapterSpecs(files)){
    const match=draftPath.exec(spec.file)
    if(!match||batch&&batch!==match[1])throw invalid()
    batch=match[1]
    const name=['techcode-drafts',batch,match[2]+'.md'].join('/')
    const key=fileKey(name)
    if(seen.has(key))throw invalid()
    seen.add(key)
    try{
      const item=readDraft(c,name,spec)
      bytes+=item.length
      if(bytes>wordLimits.totalBytes||paragraphs.length+item.lines.length+Number(!!spec.image)>wordLimits.paragraphs)throw invalid()
      const part={name,hash:item.hash}
      if(spec.title)part.rule=spec.title+' · 第 '+spec.from+'–'+spec.to+' 段 · 每段至少 '+spec.min+' 汉字'
      if(spec.image){
        const image=readFile(c,'techcode-drafts/'+batch+'/'+spec.image,maxFigureBytes)
        imageBytes+=image.length
        if(imageBytes>5000000)throw Error('全部插图合计超过 5 MB。')
        figures.push({index:paragraphs.length+1,...readFigure(image.raw)})
        part.image={name:spec.image,hash:image.hash}
        item.lines.splice(1,0,'')
      }
      paragraphs.push(...item.lines)
      parts.push(part)
    }catch(e){
      c.signal.throwIfAborted()
      issues.push(name+'：'+(e.code?'无法读取文件，请核对路径或保存状态。':e.message))
    }
  }
  if(issues.length)throw Error('未合并 Word。请只修复下列草稿，再按原清单重试。\n'+issues.join('\n'))
  return {paragraphs,parts,figures}
}
