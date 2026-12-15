import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {inside,safeProject,fileKey} from './paths.mjs'
import {replaceFile} from './replace-file.mjs'
import {templates,hash,known,requireOk,outputBytes,listBytes,dateBucket} from './desk-templates.mjs'

const pause=()=>new Promise(resolve=>setImmediate(resolve))
const info=p=>fs.lstatSync(p,{bigint:true,throwIfNoEntry:false})
const token=values=>hash(JSON.stringify(values))
const id=s=>[s.dev,s.ino,s.birthtimeNs].join('/')
const version=s=>[id(s),s.size,s.mtimeNs,s.ctimeNs].join('/')
const changed='文件或目录已变化，请重新预览。'
const unsafe='请选择普通本地文件夹，不支持链接或网络位置。'
const conflict='已有不同内容，请另选输出文件夹。'
const reason=e=>/[\u4e00-\u9fa5]/.test(e?.message||'')&&!e.code?e.message:
  e?.code==='ENOSPC'?'磁盘空间不足。':e?.code==='EEXIST'?conflict:'请检查目录权限和文件占用情况。'
export const isId=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s)

function flush(pathname){
  if(process.platform==='win32')return
  const fd=fs.openSync(pathname,'r')
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function exclusive(file,bytes){
  const fd=fs.openSync(file,'wx',0o600)
  try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export function saveRecord(dir,name,value){
  const file=inside(dir,name,true),tmp=inside(dir,randomUUID()+'.tmp',true)
  const bytes=Buffer.from(JSON.stringify(value))
  requireOk(bytes.length<512*1024)
  exclusive(tmp,bytes)
  replaceFile(tmp,file)
  flush(dir)
}
export function loadRecord(dir,name){
  const file=inside(dir,name,true)
  const st=info(file)
  if(!st)return null
  requireOk(st.isFile()&&st.size<524288n,'记录无法核对，已停止。')
  return JSON.parse(fs.readFileSync(file,'utf8'))
}

export function checkedFolder(dir){
  requireOk(typeof dir==='string'&&path.isAbsolute(dir)&&!dir.startsWith('\\\\')&&!dir.startsWith('//')&&
    path.parse(dir).root!==dir&&dir.length<=600,unsafe)
  safeProject(dir)
  const p=path.resolve(dir)
  requireOk(fileKey(fs.realpathSync.native(p))===fileKey(p)&&info(p)?.isDirectory(),unsafe)
  return {base:p,identity:id(info(p))}
}
function same(folder){
  requireOk(checkedFolder(folder.base).identity===folder.identity,changed)
  return folder.base
}
function openBytes(folder,leaf,limit,expected){
  const check=()=>inside(same(folder),leaf)
  const p=check(),s=info(p)
  requireOk(s?.isFile()&&s.size<=BigInt(limit)&&(!expected||version(s)===expected),changed)
  const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))
  try{
    const unchanged=()=>requireOk(version(fs.fstatSync(fd,{bigint:true}))===version(s)&&version(info(check()))===version(s),changed)
    unchanged()
    const bytes=Buffer.alloc(Number(s.size))
    for(let done=0;done<bytes.length;){
      const n=fs.readSync(fd,bytes,done,bytes.length-done,done)
      requireOk(n>0,changed);done+=n
    }
    unchanged()
    return bytes
  }finally{fs.closeSync(fd)}
}
function dirName(spec){return 'TechCode-'+spec.kind+'-'+spec.id.slice(0,12)}
function relative(kind,file,time){
  if(kind==='photos')return path.join(dateBucket(time),file)
  if(kind==='table')return file.replace(/\.csv$/i,'.xlsx')
  return '文件清单.json'
}
function matches(kind,name){
  return kind==='list'||(kind==='table'?/\.csv$/i:/\.(?:png|jpe?g)$/i).test(name)
}
function createParents(folder,leaf){
  let p=''
  for(const name of path.dirname(leaf).split(path.sep)){
    p=path.join(p,name)
    const target=inside(same(folder),p,true)
    if(!info(target))fs.mkdirSync(target,{mode:0o700})
    requireOk(info(inside(same(folder),p))?.isDirectory(),unsafe)
  }
}
function readableLeaf(name){
  return name.length<=180&&!name.startsWith('.')&&!/[\u202a-\u202e\u2066-\u2069]/.test(name)
}

export class DeskBatch{
  constructor({spec,dir,valid=()=>true,notify=()=>{},write=exclusive}){
    requireOk(isId(spec.id)&&isId(spec.rev)&&known(spec.kind))
    Object.assign(this,{spec,dir,valid,notify,write})
  }
  hold(){
    if(!this.active||this.stopped||this.suspended)return false
    this.suspended=new Promise(resolve=>{this.release=resolve})
    return true
  }
  resume(){this.release?.();this.release=null;this.suspended=null}
  stop(){this.stopped=true;this.resume()}
  packet(){
    return {rev:this.rev||null,active:!!this.active,stopped:!!this.stopped,
      output:this.target&&path.join(this.target.base,dirName(this.spec)),rows:(this.rows||[]).map(r=>({
        name:r.name,status:r.status,reason:r.reason,dest:r.dest,sha:r.verified?.slice(0,12),size:r.size
      })),inputs:this.inputs?.length||0}
  }
  async preview(src,dest){
    requireOk(!this.active&&this.valid())
    this.rev=null;this.rows=[];this.inputs=[]
    const source=this.source=checkedFolder(src)
    const target=this.target=checkedFolder(dest)
    requireOk(source.identity!==target.identity,'请另选一个输出文件夹。')
    const {kind}=this.spec
    const filename=dirName(this.spec)
    const entries=fs.opendirSync(same(source))
    let visited=0,total=0
    try{
      for(let item;(item=entries.readSync());){
        requireOk(++visited<=3000,'文件夹条目太多，请按子目录分别处理。')
        const name=item.name
        if(item.isDirectory()||!matches(kind,name)||!readableLeaf(name))continue
        requireOk(this.inputs.length+this.rows.length<120,'一次最多 120 项，请将输入分成小批。')
        let meta
        try{
          const file=inside(source.base,name)
          const st=info(file)
          requireOk(st?.isFile()&&st.nlink===1n,unsafe)
          const size=Number(st.size),ms=Number(st.mtimeMs)
          requireOk(Number.isSafeInteger(size)&&size<=templates[kind].limit,'文件超出当前模板上限。')
          meta={name,size,ms,stamp:version(st)}
        }catch(e){
          this.rows.push({name,status:'failed',reason:reason(e)});continue
        }
        this.inputs.push(meta)
        if(kind!=='list')total+=meta.size
        requireOk(total<=240*1024*1024,'本批超过 240 MB，请拆成小批。')
      }
    }finally{entries.closeSync()}
    this.inputs.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
    this.batch=token([this.spec.id,this.spec.rev,source.identity,target.identity])
    this.record='batch-'+this.batch+'.json'
    const saved=loadRecord(this.dir,this.record)
    requireOk(!saved||saved.version===1&&saved.id===this.batch&&saved.items&&typeof saved.items==='object')
    this.log=saved||{version:1,id:this.batch,items:{}}
    const inputs=kind==='list'&&this.inputs.length?[{name:relative(kind),size:this.inputs.length,stamp:token(this.inputs)}]:this.inputs
    for(const row of inputs){
      const leaf=path.join(filename,relative(kind,row.name,row.ms))
      const key=token([fileKey(leaf)])
      const entry={...row,dest:leaf,status:'ready',key}
      try{
        this.check(entry)
        const output=inside(target.base,leaf,true)
        const old=this.log.items[key]
        if(old){
          requireOk(old.source===token([row.stamp]),'输入已变化，原有结果已保留。请另选输出位置。')
          if(info(output)){
            this.verify(entry,old)
            if(old.status==='pending'){
              old.status='verified'
              saveRecord(this.dir,this.record,this.log)
            }
          }
          else if(old.status==='verified')throw Error('原结果已移走，请另选输出位置。')
          else entry.status='retry'
        }else requireOk(!info(output),conflict)
      }catch(e){entry.status='blocked';entry.reason=reason(e)}
      this.rows.push(entry)
      if(this.rows.length%5===0)await pause()
    }
    requireOk(this.valid(),changed)
    this.stopped=false
    this.rev=randomUUID()
    return this.packet()
  }
  check(entry){
    const rows=this.spec.kind==='list'?this.inputs:[entry]
    for(const r of rows){
      const st=info(inside(same(this.source),r.name))
      requireOk(st?.isFile()&&st.nlink===1n&&version(st)===r.stamp,changed)
    }
  }
  verify(row,record){
    const saved=openBytes(this.target,row.dest,25*1024*1024)
    requireOk(record&&hash(saved)===record.output,conflict)
    row.status='verified';row.verified=record.output;delete row.reason
  }
  async run(rev){
    requireOk(!this.active&&this.rev&&this.rev===rev&&this.valid(),changed)
    this.stopped=false;this.active=true;this.rev=null
    try{
      for(const row of this.rows){
        if(!['ready','retry'].includes(row.status))continue
        await new Promise(done=>setTimeout(done,18))
        if(this.suspended)await this.suspended
        if(this.stopped||!this.valid())break
        let receipt
        try{
          this.check(row)
          const kind=this.spec.kind
          const bytes=kind==='list'?listBytes(this.inputs.map(({name,size,ms})=>({name,bytes:size,modified:new Date(ms).toISOString()}))):
            outputBytes(kind,row.name,openBytes(this.source,row.name,templates[kind].limit,row.stamp))
          receipt={source:token([row.stamp]),output:hash(bytes),status:'pending'}
          requireOk(!this.log.items[row.key]||this.log.items[row.key].output===receipt.output,changed)
          this.log.items[row.key]=receipt
          saveRecord(this.dir,this.record,this.log)
          await pause()
          if(this.suspended)await this.suspended
          if(this.stopped||!this.valid())break
          this.check(row)
          createParents(this.target,row.dest)
          const dest=inside(same(this.target),row.dest,true)
          requireOk(!info(dest),conflict)
          requireOk(!this.stopped&&this.valid(),changed)
          this.write(dest,bytes)
          flush(path.dirname(dest))
          this.verify(row,receipt)
          receipt.status='verified'
          saveRecord(this.dir,this.record,this.log)
        }catch(e){
          row.status=receipt?'check':'failed'
          row.reason=reason(e)
          if(receipt){this.stopped=true;break}
        }
        this.notify(this.packet())
      }
    }finally{this.active=false}
    return this.packet()
  }
}
