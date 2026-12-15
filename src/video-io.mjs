import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {editList,readList,maxList,maxClip} from './video-edits.mjs'
import {clipHeader} from './attachments.mjs'

const digest = data => createHash('sha256').update(data).digest('hex')
const identity = s => [s.dev,s.ino].join(':')
function entry(file, directory=false) {
  if (!path.isAbsolute(file) || (process.platform==='win32' && !/^[a-z]:[\\/]/i.test(file))) throw Error('请选择本地文件夹。')
  const stat = fs.lstatSync(file, {bigint:true})
  if ((directory ? !stat.isDirectory() : !stat.isFile()) || stat.isSymbolicLink()
    || path.relative(fs.realpathSync.native(file),file)!=='') throw Error('请直接选择文件或文件夹，不能使用链接。')
  return stat
}
function read(fd, size) {
  const buf = Buffer.alloc(size)
  for(let pos=0;pos<size;) {
    const count=fs.readSync(fd,buf,pos,size-pos,pos)
    if (!count) throw Error('本地读回未通过，请检查磁盘。')
    pos+=count
  }
  return buf
}
function openPlan(filename,source) {
  if (path.extname(filename).toLowerCase()!=='.tcclip') throw Error('请选择 TechCode 剪辑清单。')
  const stat=entry(filename)
  if(stat.size < 1n || stat.size > BigInt(maxList) || stat.nlink!==1n) throw Error('剪辑清单不可用。')
  const fd=fs.openSync(filename,fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW||0))
  try {
    const now=fs.fstatSync(fd,{bigint:true})
    if(identity(now)!==identity(stat)||stat.size!==now.size) throw Error('清单已变化，请重新选择。')
    let raw
    try {raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(read(fd,Number(now.size))))}
    catch { throw Error('剪辑清单不可用。') }
    return readList(raw,source)
  } finally {fs.closeSync(fd)}
}
// The native chooser picks a directory. No filename, extension or path from
// the document, model or renderer is used. Content IDs prevent overwrite.
export function saveVideoCopy(directory,payload,format) {
  const root=entry(directory,true)
  let data
  if(format==='tcclip') {
    data=Buffer.from(JSON.stringify(editList(payload),null,2)+'\n')
    if(data.length>maxList) throw Error('剪辑清单过大。')
  } else if(format==='webm' && payload instanceof Uint8Array && payload.byteLength<=maxClip
      && clipHeader('clip.webm',payload)) data=Buffer.from(payload.buffer,payload.byteOffset,payload.byteLength)
  else throw Error('视频副本格式或大小无效。')
  const sha256=digest(data)
  const name='TechCode-'+sha256.slice(0,16)+'.'+format
  const filename=path.join(directory,name)
  let fd,original
  try {
    if (identity(entry(directory,true))!==identity(root)) throw Error('目录已变化，请重新选择。')
    fd=fs.openSync(filename,'wx+',0o600)
    original=fs.fstatSync(fd,{bigint:true})
    fs.writeFileSync(fd,data)
    fs.fsyncSync(fd)
    const actual=entry(filename)
    if (actual.size!==BigInt(data.length) || actual.nlink!==1n || identity(actual)!==identity(original)
      || digest(read(fd,data.length))!==sha256 || identity(entry(directory,true))!==identity(root))
      throw Error('本地读回未通过，请检查磁盘。')
    return {name,sha256,bytes:data.length}
  } catch(error) {
    if(fd!==undefined) {fs.closeSync(fd);fd=undefined}
    if(original) {
      try {
        const current=entry(filename)
        if(identity(current)===identity(original) && current.nlink===1n) fs.unlinkSync(filename)
      } catch {}
    }
    if(error.code==='EEXIST') throw Error('此副本已存在，请选择其他目录。')
    throw error
  } finally {if(fd!==undefined) fs.closeSync(fd)}
}
export async function chooseVideoCopy({op,payload},choose,valid) {
  const reading=op==='read'
  if(!reading && op!=='tcclip' && op!=='webm') throw Error()
  const pick=await choose(reading?{properties:['openFile'],filters:[{name:'TechCode',extensions:['tcclip']}]}:
    {properties:['openDirectory','createDirectory']})
  if(pick.canceled) return null
  if(!valid() || pick.filePaths?.length!==1) throw Error('对话已切换，请重新选择。')
  const [file]=pick.filePaths
  return reading ? openPlan(file,payload) : saveVideoCopy(file,payload,op)
}
