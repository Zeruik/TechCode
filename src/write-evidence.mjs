import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {inside,fileKey,safeProject} from './paths.mjs'
import {replayRun} from './run-projection.mjs'

const hash=v=>createHash('sha256').update(v).digest('hex')
const text=i=>i?.kind==='tool'&&!i.denied&&['Write','Edit'].includes(i.tool)
const sizeLimit=700000
function scope(project,turn,item){
  safeProject(project)
  const root=inside(project,'.'),stat=fs.statSync(root,{bigint:true})
  if(!stat.isDirectory())throw Error('请重新打开项目。')
  return hash(JSON.stringify([fileKey(root),String(stat.dev),String(stat.ino),turn.id,item.id,item.tool,item.summary]))
}

// Called synchronously after approval and before the filesystem commit. The
// protected folder and filename come from the executor, not an IPC parameter.
export function prepareWrite(project,turn,item,name,after){
  if(!text(item)||item.done||!name||item.summary!==name||path.isAbsolute(name)||
     typeof after!=='string'||item.patch?.after!==after||Buffer.byteLength(after)>sizeLimit)return
  if(path.relative(project,inside(project,name,true))!==name)return
  return {v:1,scope:scope(project,turn,item),bytes:Buffer.byteLength(after),sha256:hash(after)}
}

// This comparison reports current bytes only. It is not completion evidence
// for other operations, cannot approve a retry, and never returns file contents.
export function inspectWrites(project,t,dirty=()=>false){
  if(!t||t.borrowed||t.originProject&&t.originProject!==project||!['error','stopped','done'].includes(t.status))
    throw Error('请回到原项目的执行记录。')
  const run=replayRun(t.execution)
  if(run.run!==t.id||!['failed','done','unknown','stopped'].includes(run.phase))throw Error('请在本轮结束后核对文件。')
  const last=new Map()
  for(const i of t.items||[])if(text(i)&&typeof i.summary==='string')last.set(fileKey(i.summary),i)
  const selected=[...last.values()].filter(i=>i.writeIntent?.v===1)
  if(selected.length>128||selected.some(i=>!Number.isSafeInteger(i.writeIntent.bytes)||i.writeIntent.bytes<0||i.writeIntent.bytes>sizeLimit)||
     selected.reduce((s,i)=>s+i.writeIntent.bytes,0)>32*1024*1024)throw Error('请分批检查项目文件。')
  const checked=selected.map(i=>{
    const unknown={id:i.id,state:'unknown'}
    const p=i.writeIntent
    try{
      if(path.isAbsolute(i.summary)||p.scope!==scope(project,t,i)||typeof i.patch?.after!=='string'||
         p.sha256!==hash(i.patch.after)||p.bytes!==Buffer.byteLength(i.patch.after))return unknown
      const full=inside(project,i.summary)
      if(dirty(full))return unknown
      const fd=fs.openSync(full,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))
      try{
        const st=fs.fstatSync(fd)
        if(!st.isFile()||st.nlink!==1)return unknown
        const data=Buffer.alloc(p.bytes+1)
        const same=st.size===p.bytes&&fs.readSync(fd,data,0,data.length,0)===p.bytes&&
          hash(data.subarray(0,p.bytes))===p.sha256
        const end=fs.statSync(inside(project,i.summary))
        if(end.dev!==st.dev||end.ino!==st.ino||end.size!==st.size||end.mtimeMs!==st.mtimeMs||end.nlink!==1)return unknown
        return {id:i.id,state:same?'match':'changed'}
      }finally{fs.closeSync(fd)}
    }catch{return unknown}
  })
  return {at:Date.now(),checked}
}
