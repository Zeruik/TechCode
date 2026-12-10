import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {inside,fileKey} from './paths.mjs'
import {checkSecrets} from './attachments.mjs'

const MAX_FILE_BYTES=120000, MAX_BYTES=600000, MAX_PARAGRAPHS=2400
const invalid=()=>Error('Word 分章草稿必须是同批次、不同名的项目内 UTF-8 Markdown 文件，且不能超出合并上限。')
const decoder=new TextDecoder('utf-8',{fatal:true})
const draftPath=/^techcode-drafts[\\/]([a-z\d][a-z\d-]{0,31})[\\/]([\p{L}\p{N}][\p{L}\p{N}_-]{0,63})\.md$/u
export const isWordDraftPath=name=>typeof name==='string'&&draftPath.test(name)

function readDraft(root,name,signal,isDirty){
  signal.throwIfAborted()
  const full=inside(root,name)
  if(isDirty?.(full))throw Error('分章草稿有未保存的编辑，请保存后再合并。')
  const expected=fs.lstatSync(full)
  if(!expected.isFile()||expected.nlink!==1||expected.size>MAX_FILE_BYTES)throw invalid()
  const fd=fs.openSync(full,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0))
  try{
    const opened=fs.fstatSync(fd)
    if(!opened.isFile()||opened.nlink!==1||opened.ino!==expected.ino||opened.dev!==expected.dev||opened.size>MAX_FILE_BYTES)throw invalid()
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
    let text
    try{text=decoder.decode(raw)}catch{throw invalid()}
    checkSecrets(text)
    const lines=text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n')
    if(!/^#{1,3} \S/.test(lines[0]||'')||!lines.slice(1).some(line=>line.trim()))throw invalid()
    return {length,lines,hash:createHash('sha256').update(raw).digest('hex')}
  }finally{fs.closeSync(fd)}
}

export function wordDraftReceipt(c,file){
  if(!isWordDraftPath(file))throw invalid()
  return readDraft(c.project,file,c.signal,c.isDirty).hash
}

// Only the explicit, gated Word entry point uses this. Keep drafts independent
// of completion order; accept the lead's ordered list rather than directory discovery.
export function readWordDrafts(c,files){
  if(!Array.isArray(files)||files.length<2||files.length>8)throw invalid()
  const paragraphs=[],parts=[],seen=new Set()
  let bytes=0,batch
  for(const file of files){
    const match=typeof file==='string'&&draftPath.exec(file)
    if(!match||batch&&batch!==match[1])throw invalid()
    batch=match[1]
    const name=['techcode-drafts',batch,match[2]+'.md'].join('/')
    const key=fileKey(name)
    if(seen.has(key))throw invalid()
    seen.add(key)
    const item=readDraft(c.project,name,c.signal,c.isDirty)
    bytes+=item.length
    if(bytes>MAX_BYTES||paragraphs.length+item.lines.length>MAX_PARAGRAPHS)throw invalid()
    paragraphs.push(...item.lines)
    parts.push({name,hash:item.hash})
  }
  return {paragraphs,parts}
}
