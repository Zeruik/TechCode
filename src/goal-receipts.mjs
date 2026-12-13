import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {inside,fileKey} from './paths.mjs'

const hash=value=>createHash('sha256').update(value).digest('hex')
const stamp=project=>hash(fileKey(path.resolve(project)))
const receiptLimit=128
// Only a project-local, bounded regular file can be a machine-checked receipt.
// An existing acknowledgement never substitutes for reading the current bytes.
function matches(project,r){
  try{
    if(typeof r.file!=='string'||path.isAbsolute(r.file)||!Number.isSafeInteger(r.bytes)||r.bytes<0||
       r.bytes>8*1024*1024||!/^[a-f0-9]{64}$/u.test(r.sha256))return false
    const file=inside(project,r.file),st=fs.statSync(file)
    return st.isFile()&&st.size===r.bytes&&hash(fs.readFileSync(file))===r.sha256
  }catch{return false}
}

function bindDirectory(project,g){
  const id=stamp(project)
  const dir=fs.statSync(project,{bigint:true})
  if(!dir.isDirectory())throw Error('请先打开原项目目录。')
  const identity=hash(String(dir.dev)+'/'+String(dir.ino))
  if(g.projectId&&g.projectId!==identity)throw Error('项目文件夹已替换。请在原项目继续，或创建新目标。')
  g.projectId=identity
  if(g.projectStamp&&id!==g.projectStamp)throw Error('目标对应的项目目录已改变。请在原项目继续，或创建新目标。')
  g.projectStamp=id
}
export function bindGoal(project,g){
  if(!checkReceipts(project,g))throw Error('成果文件已更改、移除或无法核验。请先恢复文件或新建目标，避免覆盖现有成果。')
  if(['denied','uncertain'].includes(g.checkpoint))g.verifyOnly=true
}
export function checkReceipts(project,g){
  bindDirectory(project,g)
  if(g.receipts&&!Array.isArray(g.receipts))return false
  if(!g.receipts?.length)return true
  if(g.receipts.length>receiptLimit)return false
  let total=0
  return g.receipts.every(r=>r&&(total+=r.bytes)<=32*1024*1024&&matches(project,r))
}
export function acceptGoal(project,g){
  if(g.state!=='review'||g.steps?.at(-1)?.state!=='review')throw Error('还没有提交可核对的验收记录。请继续目标或结束目标。')
  if(!checkReceipts(project,g))throw Error('成果文件已更改、移除或无法核验。请先检查项目，再继续目标。')
  g.state='done'
  g.acceptedAt=Date.now()
}

// Keep the last write to each file. For Office documents compare the actual
// file with the emitted ZIP, not a plain-text extract or a model's assurances.
export function recordGoalFiles(project,t){
  const g=t.goal
  if(!g)return
  try{if(collect(project,t,g))return}catch{}
  // A damaged checkpoint, unmounted drive or changed directory may not skip
  // the scheduler's cleanup. Leave the task paused for explicit inspection.
  g.state='paused';g.reason='changed'
  if(t.status==='done'){
    t.status='error'
    t.error='部分成果已更改、移除或无法核验，请返回项目检查。'
  }
}
function collect(project,t,g){
  const checked=new Map((g.receipts||[]).map(r=>[fileKey(r.file),r]))
  for(const i of t.items||[]){
    if(i.kind!=='tool'||!i.done||i.failed||!i.summary||path.isAbsolute(i.summary))continue
    let bytes,sha256
    if(i.tool==='CreateOffice'&&i.office){({bytes,sha256}=i.office)}
    else if(['Write','Edit'].includes(i.tool)&&typeof i.patch?.after==='string'){
      bytes=Buffer.byteLength(i.patch.after);sha256=hash(i.patch.after)
    }else continue
    const r={file:path.normalize(i.summary),bytes,sha256}
    if(i.verifiedParagraphs)r.paragraphs=i.verifiedParagraphs
    const key=fileKey(r.file)
    checked.delete(key);checked.set(key,r)
  }
  g.receiptOverflow=!!g.receiptOverflow||checked.size>receiptLimit
  g.receipts=[...checked.values()].slice(-receiptLimit)
  return checkReceipts(project,g)
}
