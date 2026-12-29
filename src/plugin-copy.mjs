import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {inside,safeProject} from './paths.mjs'

// Offline preview. A receipt contains hashes only. Neither plugin output nor
// renderer input can choose a path. Never replace the user's current file.
export async function comparePluginCopy({project,receipt,choose,confirm,current,dirty,restore}){
  const pair=/^DOCX-v1 ([a-f0-9]{64}) ([a-f0-9]{64})$/.exec(receipt)
  if(!pair||pair[1]===pair[2])throw Error('需要两份不同版本的文件摘要。')
  const guard=()=>{if(!current())throw Error('授权已改变，请重新核对。')}
  const resolve=file=>{
    guard()
    safeProject(project)
    if(!path.isAbsolute(file)||!file.toLowerCase().endsWith('.docx')||dirty(file))
      throw Error('请选择已保存的项目内 Word 文件。')
    return inside(project,path.relative(project,file))
  }
  const read=(file,hash)=>{
    const fd=fs.openSync(resolve(file),fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))
    try{
      const st=fs.fstatSync(fd)
      if(!st.isFile()||st.nlink!==1||st.size>16*1024*1024||st.size<4)throw Error('仅核对 16 MB 以内的文档。')
      const data=Buffer.alloc(st.size+1)
      if(fs.readSync(fd,data,0,data.length,0)!==st.size||data.readUInt32LE(0)!==0x04034b50||
         createHash('sha256').update(data.subarray(0,st.size)).digest('hex')!==hash)
        throw Error('文件与回执不一致，未写入。')
      return data.subarray(0,st.size)
    }finally{fs.closeSync(fd)}
  }
  guard()
  const edited=await choose('选择修改后的 Word 副本')
  if(!edited)return
  read(edited,pair[2])
  if(!restore)return {matched:true}
  const backup=await choose('选择修改前的 Word 备份')
  if(!backup)return
  read(backup,pair[1])
  const output=edited.slice(0,-5)+'-恢复.docx'
  if(!await confirm({edited,backup,output}))return
  const data=read(backup,pair[1])
  read(edited,pair[2])
  if(dirty(output))throw Error('目标正在编辑，未写入。')
  const target=inside(project,path.relative(project,output),true)
  guard()
  if(fs.existsSync(target))throw Error('恢复副本已存在，未覆盖。')
  fs.writeFileSync(target,data,{flag:'wx'})
  read(target,pair[1])
  return {restored:path.basename(target)}
}
