import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {sensitive} from './extensions.mjs'
import {inside} from './paths.mjs'

const archive='skill-versions',limit=128
const conflict='技能已更改，请重新打开并核对差异。'
const damaged='技能文件和版本记录不一致，已停止操作。请检查本机备份。'
const unsupported='仅支持本机 Skills 中由 TechCode 创建的单文件技能。'
const hash=s=>createHash('sha256').update(s).digest('hex')
const stat=f=>fs.lstatSync(f,{throwIfNoEntry:false})
const sameFile=(a,b)=>a?.isFile()&&a.nlink===1&&b?.isFile()&&b.nlink===1&&
  a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs

function checkName(name){
  if(typeof name!=='string'||!/^[a-z][a-z0-9-]{0,62}$/.test(name)||sensitive(name)||/^sk-[\w-]{12,}/.test(name)||
    /^(aux|prn|con|nul|lpt\d|com\d)$/.test(name))
    throw Error('技能名称请用小写字母开头，最多 63 个字母、数字或连字符。')
}
function checkContent(description,body){
  if(typeof description!=='string'||!description.trim()||description.length>280||
    typeof body!=='string'||!body.trim()||body.length>48000)throw Error('请填写技能说明和步骤，分别不超过 280 和 48000 字。')
  let text=(description+'\n'+body).normalize('NFKC')
  for(let n=0;n<4&&text.includes('%');n++){
    text=text.replace(/(?:%[a-f\d]{2})+/gi,v=>{try{return decodeURIComponent(v)}catch{throw Error('请移除无效的转义字符。')}}).normalize('NFKC')
  }
  if(!text.isWellFormed()||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd\p{Cf}]|%[a-f\d]{2}/iu.test(text)||
    sensitive(text)||/\b(?:sk-|key_)[\w-]{12,}|(?:密码|口令|密钥)\s*[:=]\s*\S+/i.test(text)||
    /(?:^|[^\w])[a-z]:[\\/]|\\\\[\w.$-]+\\|file:\/\/|\/(?:Users|home)\/[^/\s]+/i.test(text)||
    /[\w.%+-]@[\w.-]+\.[a-z]{2,}|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/i.test(text))
    throw Error('请先移除凭据、本机路径、邮箱、追踪编号或隐藏字符。')
}

// Format the whole public file. Extra front matter, scripts and hooks cannot be imported.
function markdown(s){
  const footer=s.kind==='legacy'?'':'metadata:\n  techcode-version: "'+s.version+'"\n  techcode-digest: "'+s.digest+'"\n'
  return '---\nname: '+s.name+'\ndescription: '+JSON.stringify(s.description)+'\n'+footer+'---\n\n'+s.body+'\n'
}
function record(name,description,body,version,at,kind,from,previous){
  checkContent(description,body)
  const s={name,description,body,version,at,kind,from,previous}
  return {...s,digest:hash(JSON.stringify(s))}
}
function legacy(name,doc){
  const m=/^---\nname: ([a-z\d-]+)\ndescription: (".*")\n---\n\n([\s\S]+)\n$/.exec(doc.text)
  if(m?.[1]!==name)throw Error(unsupported)
  let description
  try{description=JSON.parse(m[2])}catch{throw Error(unsupported)}
  const s=record(name,description,m[3],1,Math.max(0,Math.floor(doc.stat.mtimeMs)),'legacy',null,null)
  if(markdown(s)!==doc.text)throw Error(unsupported)
  return s
}
const summary=({name,description,version,at,kind,from,digest})=>({name,description,version,at,kind,from,digest})
function detail(chain){
  const versions=chain.map(s=>({...summary(s),body:s.body})).reverse()
  return {...versions[0],versions}
}

function directory(root,rel){
  const dir=inside(root,rel,true),s=stat(dir)
  if(s&&!s.isDirectory())throw Error(unsupported)
  return s?dir:null
}
function read(root,rel){
  const file=inside(root,rel),s=stat(file)
  if(!s?.isFile()||s.size>300000)throw Error(damaged)
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0))
  try{
    if(!sameFile(s,fs.fstatSync(fd)))throw Error(conflict)
    const text=fs.readFileSync(fd,'utf8')
    if(!sameFile(s,stat(inside(root,rel))))throw Error(conflict)
    return {text,stat:s}
  }finally{fs.closeSync(fd)}
}
function parse(text,name,version){
  let s
  try{s=JSON.parse(text)}catch{throw Error(damaged)}
  if(s?.name!==name||s.version!==version||!Number.isSafeInteger(s.at)||s.at<0||
    (version===1?!['legacy','create'].includes(s.kind)||s.previous!==null:!['update','rollback'].includes(s.kind)||!/^[a-f\d]{64}$/.test(s.previous))||
    (s.kind==='rollback'?!Number.isInteger(s.from)||s.from<1||s.from>=version-1:s.from!==null))throw Error(damaged)
  const expected=record(name,s.description,s.body,version,s.at,s.kind,s.from,s.previous)
  if(JSON.stringify(expected)!==text)throw Error(damaged)
  return expected
}

export class SkillVersions{
  constructor(skillRoot,dataRoot){
    this.root=path.resolve(skillRoot)
    this.data=path.resolve(dataRoot)
    if(path.basename(this.root).toLowerCase()!=='skills'||path.dirname(this.root)!==path.dirname(this.data)||
      this.root.toLowerCase()===this.data.toLowerCase())throw Error(unsupported)
  }
  #load(name,headOnly=false){
    checkName(name)
    const dir=directory(this.root,name),history=directory(this.data,path.join(archive,name))
    if(!dir&&!history)return null
    if(!dir)throw Error(damaged)
    const files=fs.readdirSync(dir)
    if(files.length!==1||files[0]!=='SKILL.md')throw Error(unsupported)
    const doc=read(this.root,path.join(name,'SKILL.md'))
    if(!history)return {doc,chain:[legacy(name,doc)]}
    const names=new Set(fs.readdirSync(history))
    if(!names.size||names.size>limit)throw Error(damaged)
    const chain=[]
    for(let i=1;i<=names.size;i++){
      if(!names.has(i+'.json'))throw Error(damaged)
      if(headOnly&&i<names.size)continue
      const s=parse(read(this.data,path.join(archive,name,i+'.json')).text,name,i)
      if(!headOnly&&i>1&&s.previous!==chain.at(-1).digest)throw Error(damaged)
      if(!headOnly&&s.from){
        const origin=chain[s.from-1]
        if(origin.body!==s.body||origin.description!==s.description)throw Error(damaged)
      }
      chain.push(s)
    }
    if(markdown(chain.at(-1))!==doc.text||chain.at(-1).kind==='legacy')throw Error(damaged)
    return {doc,chain}
  }
  list(){
    const rows=[]
    // Browsing the catalog needs just the head. Opening or changing one verifies the entire chain.
    for(const entry of fs.readdirSync(inside(this.root,'.'),{withFileTypes:true})){
      if(!entry.isDirectory()||entry.isSymbolicLink())continue
      try{rows.push(summary(this.#load(entry.name,true).chain.at(-1)))}catch{}
    }
    return rows.sort((a,b)=>b.at-a.at||a.name.localeCompare(b.name))
  }
  detail(name){
    const current=this.#load(name)
    if(!current)throw Error('本机没有这个技能。')
    return detail(current.chain)
  }
  commit({name,description,body,base=null}){
    checkContent(description,body)
    return this.#save(name,base,{description:description.trim(),body:body.trim()},null)
  }
  rollback({name,base,version}){
    if(!Number.isInteger(version)||version<1)throw Error('请选择历史版本。')
    return this.#save(name,base,null,version)
  }
  #save(name,base,draft,from){
    const current=this.#load(name),chain=current?.chain||[],head=chain.at(-1)
    if(base!==(head?.digest??null))throw Error(conflict)
    if(from&&(!head||from>=head.version))throw Error('请选择历史版本。')
    if(chain.length>=limit)throw Error('已保留 128 个版本，请另取名称保存。')
    const {description,body}=draft||chain[from-1]
    if(head&&description===head.description&&body===head.body)throw Error('内容与当前版本相同。')
    const next=record(name,description,body,chain.length+1,Date.now(),from?'rollback':head?'update':'create',from,base)
    const pending=head?.kind==='legacy'?[head,next]:[next]
    const undo=[]
    const mkdir=(root,rel)=>{
      fs.mkdirSync(inside(root,rel,true))
      undo.push(()=>fs.rmdirSync(inside(root,rel)))
    }
    const create=(root,rel,text)=>{
      const fd=fs.openSync(inside(root,rel,true),'wx',0o600)
      try{
        const file=fs.fstatSync(fd)
        undo.push(()=>{
          const dest=inside(root,rel),s=stat(dest)
          if(s?.dev===file.dev&&s.ino===file.ino)fs.unlinkSync(dest)
        })
        fs.writeFileSync(fd,text)
        fs.fsyncSync(fd)
      }finally{fs.closeSync(fd)}
    }
    // Exclusive numbered snapshots also serialize writers competing for the same version.
    // Publish SKILL.md last by rename. Never edit or overwrite a historical snapshot.
    try{
      if(!directory(this.data,archive))mkdir(this.data,archive)
      if(!head||head.kind==='legacy')mkdir(this.data,path.join(archive,name))
      if(!head)mkdir(this.root,name)
      for(const s of pending)create(this.data,path.join(archive,name,s.version+'.json'),JSON.stringify(s))
      const temp=path.join(name,'.techcode-'+randomUUID()+'.tmp'),target=path.join(name,'SKILL.md')
      const content=markdown(next)
      create(this.root,temp,content)
      if(read(this.root,temp).text!==content)throw Error(conflict)
      for(const s of pending){
        if(read(this.data,path.join(archive,name,s.version+'.json')).text!==JSON.stringify(s))throw Error(damaged)
      }
      const files=fs.readdirSync(inside(this.root,name))
      if(files.length!==(head?2:1)||!files.includes(path.basename(temp)))throw Error(conflict)
      if(head){
        const live=read(this.root,target)
        if(!sameFile(current.doc.stat,live.stat)||live.text!==current.doc.text)throw Error(conflict)
      }
      fs.renameSync(inside(this.root,temp),inside(this.root,target,!head))
    }catch(e){
      for(const discard of undo.reverse())try{discard()}catch{}
      if(e.code)throw Error('保存技能失败。请检查目录权限、文件占用和版本记录。')
      throw e
    }
    return detail([...chain,next])
  }
}
