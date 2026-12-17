// User-driven, read-only lookup. A root identity is not an access grant.
// Selection, readbacks and ranking live only while this desktop view is open.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {setImmediate as yieldTurn} from 'node:timers/promises'
import {inside,safeProject,fileKey} from './paths.mjs'
import {hasSecret} from './providers.mjs'
import {noteSources} from './note-control.mjs'
import {scopePdfs} from './attachments.mjs'
import {omitNotes,pdfExclusions} from './turn-privacy.mjs'

const changed='来源或检索范围已变化。请重新打开并核对。'
const hash=s=>createHash('sha256').update(typeof s==='string'?s:JSON.stringify(s)).digest('hex')
const match=(condition)=>{if(!condition)throw Error(changed)}
const fold=s=>s.normalize('NFKC').toLowerCase()
const denied=/password|authorization|api[_ -]?key|bearer\b|private[_ -]?key|cookie|secret|token\s*[=:]|密码|私钥|密钥|验证码|助记词/iu
const skip=/^(?:[.~]|node_modules$|vendor$|out$|build$|dist$|__pycache__$|\.venv$)/i
const safe=s=>!denied.test(s)&&!hasSecret(s)
const overlap=(a,b)=>{const r=path.relative(a,b);return !path.isAbsolute(r)&&r.split(path.sep)[0]!=='..'}
const identity=s=>[s.dev,s.ino,s.birthtimeNs].map(String).join('-')
const fileStamp=s=>[identity(s),s.size,s.ctimeNs,s.mtimeNs].join('-')
function rootKey(root){
  match(path.isAbsolute(root)&&root!==path.parse(root).root&&!root.startsWith('\\\\'))
  safeProject(root)
  const at=inside(root,'.')
  const st=fs.lstatSync(at,{bigint:true})
  // inside() has already verified the canonical path and protected roots.
  match(st.isDirectory()&&!!st.ino)
  return hash([fileKey(at),identity(st)])
}

function rootsOf(p,a){
  match(p.project===a.project&&p.chat===a.chat&&!p.standalone&&p.projects.includes(p.project))
  const roots=[p.project,...(p.folders?.[p.project]||[])]
  match(roots.length<=9)
  for(let i=0;i<roots.length;i++)for(let j=0;j<i;j++)
    match(!overlap(roots[i],roots[j])&&!overlap(roots[j],roots[i]))
  return roots
}
function stamp(store,a){
  const p=store.prefs,roots=rootsOf(p,a)
  return hash([store.lookupEpoch,p.memories?.[p.project],p.project,p.chat,p.projects,p.autoNotes!==false,p.noteBlocks,roots,p.sourceIds?.[p.project]])
}
const valid=f=>/^[^.~][^\\/]*\.(?:md|markdown|txt)$/iu.test(f)&&safe(f)
const maxFile=512*1024,maxScan=24*1024*1024
// Validate both the handle and the path before and after reading. Never let
// a growing file turn an approved bounded read into an unbounded allocation.
async function readFile(root,relative,beforeRead){
  const file=inside(root,relative)
  const before=fs.lstatSync(file,{bigint:true})
  match(before.isFile()&&before.nlink===1n&&before.size<=maxFile)
  const fd=await fs.promises.open(file,'r')
  try{
    const verify=async()=>{
      const now=await fd.stat({bigint:true})
      match(now.nlink===1n&&fileStamp(now)===fileStamp(before)&&
        fileStamp(fs.lstatSync(inside(root,relative),{bigint:true}))===fileStamp(before))
    }
    await verify()
    beforeRead?.(Number(before.size))
    const bytes=Buffer.alloc(Number(before.size))
    let n=0
    while(n<bytes.length){
      const {bytesRead}=await fd.read(bytes,n,bytes.length-n,n)
      match(bytesRead);n+=bytesRead
    }
    await verify()
    const text=new TextDecoder('utf8',{fatal:true}).decode(bytes)
    match(!text.includes('\u0000')&&safe(text))
    return {text,bytes:n,at:Number(before.mtimeMs),version:createHash('sha256').update(bytes).digest('hex')}
  }finally{await fd.close()}
}
function memory(store,s){
  const p=store.prefs
  const rows=p.autoNotes===false?[]:noteSources(store,{...s,scope:'project'}).rows
  const note=p.memories?.[s.project]
  if(note)rows.unshift({text:note,source:'manual'})
  return rows.filter(row=>safe(row.text)&&!p.noteBlocks?.[row.source]?.[row.turn])
    .map(row=>({kind:'memory',source:hash([s.projectId,row.source,row.turn]),at:row.at,
      name:row.title&&safe(row.title)?row.title:'',text:row.text,version:hash(row.text)}))
}
function pdfs(store,s,only){
  if(!s.chat)return {rows:[],partial:false}
  const c=store.get(s.chat),rows=[]
  match(c?.project===s.project&&c.id===s.chat&&!c.archived)
  const hidden=new Set(pdfExclusions(c))
  let scanned=0
  for(const turn of [...c.turns].reverse()){
    if(omitNotes(turn)||store.prefs.noteBlocks?.[c.id]?.[turn.id]==='all')continue
    for(const item of turn.media||[]){
      if(!item.pdfHash||!item.previewHash||!item.pdfScope||hidden.has(item.pdfHash)||!safe(item.name))continue
      const source=hash([s.projectId,c.id,turn.id,item.id])
      // A recheck is subject to the same eight-attachment window. Never
      // open a preview which has fallen out of the currently advertised set.
      if(++scanned>8)return {rows,partial:true}
      if(only&&source!==only)continue
      try{
        const preview=store.mediaPreview(c.id,turn.id,item.id)
        match(item.pdfScope===preview.pdfScope&&preview.pdfHash===item.pdfHash&&preview.name===item.name)
        const [clean]=scopePdfs([preview])
        const pages=clean.text.split(/(?=^\[PDF \d+ \/ \d+\]\n)/mu)
        for(const body of pages){
          const m=/^\[PDF (\d+) \/ \d+\]\n/u.exec(body)
          if(!m||!safe(body))continue
          rows.push({kind:'pdf',source,name:item.name,at:turn.end,text:body.slice(m[0].length),
            page:Number(m[1]),version:hash([item.pdfHash,item.previewHash,item.pdfScope])})
        }
      }catch{return {rows,partial:true}}
    }
  }
  return {rows,partial:false}
}
// Related terms are opt-in, literal, and bounded. Never send the query or
// documents to a model. Literal matches always precede expanded matches.
const synonyms=[
  ['退出码','返回码','exit code','exit status'],
  ['演示文稿','幻灯片','ppt','pptx','powerpoint'],
  ['工作表','worksheet'],['电子表格','spreadsheet'],
  ['回滚','rollback'],['本地模型','本机模型','local model'],
  ['检查点','checkpoint'],['缓存','cache'],
  ['定时任务','计划任务','scheduled task'],['源代码','源码','source code']
]
function variants(q,related){
  const group=related===true&&synonyms.find(o=>o.includes(q))
  return group?[q,...group.filter(k=>k!==q)]:[q]
}
// Only a bounded, explicit list of terms can match a passage. Evaluate all
// groups in one authorised source, never across files or different PDF pages.
function termsFor(q,related){
  const phrase=variants(q,related)
  const parts=related===true&&phrase.length===1?[...new Set(q.split(/\s+/u))]:[]
  const groups=parts.length>=2&&parts.length<=5&&parts.every(p=>p.length>=2&&/[\p{L}\p{N}]/u.test(p))
    ?parts.map(p=>variants(p,true)):[]
  return {phrase,groups}
}
// Compatibility normalization may change string length. Map a match back to
// original grapheme boundaries only when its offsets differ. Do not slice a
// surrogate in half, including at the edges of the surrounding context.
function originalBounds(text,start,needle){
  const end=start+needle.length
  if(fold(text.slice(start,end))===needle)return [start,end]
  let left=0,offset=0
  for(const {index,segment} of new Intl.Segmenter('und').segment(text)){
    if(offset<=start)left=index
    offset+=fold(segment).length
    if(offset>=end)return [left,index+segment.length]
  }
  return [left,text.length]
}
function locate(text,q,expanded){
  let pos=text.indexOf(q)
  if(expanded&&/^[a-z]/.test(q)){
    // A dictionary lookup for "cache" shouldn't match "subcachepool".
    const word=char=>!!char&&/[a-z0-9_]/i.test(char)
    while(pos>=0&&(word(text[pos-1])||word(text[pos+q.length])))pos=text.indexOf(q,pos+1)
  }
  return pos
}
function rank(record,terms,preview=true){
  const {text,...ref}=record,title=fold(record.name),body=fold(text)
  function find(options,group=false){
    for(const q of options){
      const boundary=group||options.length>1
      const exact=locate(title,q,boundary)>=0,start=locate(body,q,boundary)
      if(exact||start>=0)return {q,exact,start}
    }
  }
  let anchor=find(terms.phrase),matches
  if(!anchor&&terms.groups.length){
    const all=terms.groups.map(opts=>find(opts,true))
    if(all.some(x=>!x))return
    matches=all.map(x=>x.q)
    anchor=all.find(x=>x.start>=0)||all[0]
  }
  if(!anchor)return
  const {q,exact,start}=anchor
  const reason=matches?{matches}:q!==terms.phrase[0]?{related:q}:{}
  const hit={...ref,id:randomUUID(),byName:exact,...reason}
  if(!preview)return hit
  const [point,end]=start===-1?[0,0]:originalBounds(text,start,q)
  const line=text.slice(0,point).split('\n').length
  let left=Math.max(0,point-68),right=end+110
  if(/[\uDC00-\uDFFF]/.test(text[left]))left--
  if(/[\uDC00-\uDFFF]/.test(text[right]))right++
  return {...hit,line,
    excerpt:(left?'…':'')+text.slice(left,right).trim()+(right<text.length?'…':'')}
}

export class LocalLookup {
  constructor(store){this.store=store}
  close(id){if(this.session?.id===id)this.session=null}
  open(a){
    this.session=null
    const p=this.store.prefs
    const dirs=rootsOf(p,a),current=rootKey(a.project)
    const old=p.sourceIds?.[a.project]
    const prior=old?.key===current?old:null
    const saved={key:current,id:prior?.id||randomUUID(),epoch:prior?.epoch||randomUUID(),roots:{}}
    const roots=dirs.map(dir=>{
      const key=rootKey(dir)
      const id=prior?.roots?.[key]||randomUUID()
      saved.roots[key]=id
      return {id,key,dir}
    })
    if(hash(old||null)!==hash(saved))this.store.change({sourceIds:{...p.sourceIds,[a.project]:saved}})
    const id=randomUUID()
    const exclude=p.projects.filter(r=>r!==p.project&&path.isAbsolute(r)&&dirs.some(d=>overlap(d,r)))
    this.session={id,projectId:saved.id,chat:p.chat,project:p.project,stamp:stamp(this.store,a),roots,hits:new Map(),rev:0,epoch:0,exclude}
    return {id,projectId:saved.id,roots:roots.map(({id,dir})=>({id,dir}))}
  }
  current(id,rev){
    const s=this.session
    match(s&&s.id===id&&s.rev===rev)
    try{
      match(stamp(this.store,s)===s.stamp)
      match(s.roots[0].key===rootKey(s.project))
      return s
    }catch{this.close(id);throw Error(changed)}
  }
  invalidate({id,epoch}){
    const s=this.session
    if(!s||s.id!==id||!Number.isSafeInteger(epoch)||epoch<=s.epoch)return false
    s.epoch=epoch
    this.#retire(s)
    return true
  }
  #retire(s){
    s.rev++
    s.hits.clear()
    s.query=null
  }
  async search({id,epoch=0,query,roots=[],memory:includeMemory=false,pdf=false,related=false}){
    const s=this.current(id,this.session?.rev)
    match(epoch===s.epoch)
    this.#retire(s)
    const rev=s.rev
    match(typeof query==='string'&&query.trim()&&query.length<=100&&Array.isArray(roots)&&roots.length<=s.roots.length)
    const allowed=s.roots.filter(r=>roots.includes(r.id))
    match(allowed.length===roots.length)
    const q=termsFor(fold(query.trim()),related)
    const validRequest=()=>this.current(id,rev)
    s.query=q
    let partial=false
    const top=[]
    const add=record=>{
      const row=rank(record,q,false)
      if(!row)return
      top.push(row)
      top.sort((a,b)=>Number(!!a.matches)-Number(!!b.matches)||Number(!!a.related)-Number(!!b.related)||Number(b.byName)-Number(a.byName)||(b.at||0)-(a.at||0)||a.source.localeCompare(b.source))
      if(top.length>24){partial=true;top.pop()}
    }
    if(includeMemory===true)memory(this.store,s).forEach(add)
    if(pdf===true&&s.chat){
      const result=pdfs(this.store,s)
      partial=partial||result.partial
      result.rows.forEach(add)
    }
    for(const root of allowed){
      const fresh=()=>{
        validRequest() // also rechecks the identity of the primary root
        if(root!==s.roots[0])match(root.key===rootKey(root.dir))
      }
      fresh()
      const queue=['.']
      let count=0,bytes=0
      const reserve=size=>{
        fresh()
        // Even unreadable, sensitive or invalid files consume the scan budget.
        if(size>maxScan-bytes){bytes=maxScan;throw Error(changed)}
        bytes+=size
      }
      next:while(queue.length){
        const rel=queue.shift()
        let entries
        try{
          const dir=inside(root.dir,rel)
          entries=await fs.promises.opendir(dir)
        }catch{partial=true;continue}
        for await(const entry of entries){
          if(++count>12000||bytes>=maxScan){partial=true;break next}
          if(count%40===0){await yieldTurn();fresh()}
          if(skip.test(entry.name)||entry.isSymbolicLink()||!safe(entry.name))continue
          const name=path.join(rel,entry.name)
          if(s.exclude.some(dir=>overlap(dir,path.join(root.dir,name))))continue
          if(entry.isDirectory()){
            if(name.split(path.sep).length<=8)queue.push(name)
            else partial=true
          }else if(entry.isFile()&&valid(entry.name)){
            fresh()
            let doc
            try{doc=await readFile(root.dir,name,reserve)}catch{partial=true;continue}
            fresh()
            add({...doc,kind:'file',root:root.id,source:hash([s.projectId,root.id,fileKey(name)]),name})
          }
        }
      }
      fresh()
    }
    validRequest()
    // Re-read hits before handing them to the renderer. Keep only opaque
    // references in the session, never a second cache of document text.
    const rows=[]
    for(const {id:hit,excerpt,...ref} of top){
      validRequest()
      s.hits.set(hit,ref)
      const row=await this.check({id,hit,epoch})
      rows.push(row)
    }
    validRequest()
    return {rows,partial}
  }
  async check({id,hit,epoch=0}){
    const s=this.current(id,this.session?.rev),rev=s.rev
    match(s.epoch===epoch)
    const ref=s.hits.get(hit)
    match(ref)
    try{return await this.#readHit(s,rev,hit,ref)}
    catch(error){
      // Even if the user restores the old bytes or an older attachment
      // becomes visible again, a failed result needs a new search.
      if(s.rev===rev&&s.hits.get(hit)===ref)this.#retire(s)
      throw error
    }
  }
  async #readHit(s,rev,hit,ref){
    const {id}=s
    let fresh
    if(ref.kind==='file'){
      const root=s.roots.find(r=>r.id===ref.root)
      try{
        match(rootKey(root.dir)===root.key)
        fresh={...ref,...await readFile(root.dir,ref.name,()=>{
          this.current(id,rev)
          match(rootKey(root.dir)===root.key)
        })}
        match(rootKey(root.dir)===root.key)
      }catch{throw Error(changed)}
    }else if(ref.kind==='memory'){
      fresh=memory(this.store,s).find(x=>x.source===ref.source)
    }else{
      fresh=pdfs(this.store,s,ref.source).rows.find(x=>x.source===ref.source&&x.page===ref.page)
    }
    this.current(id,rev)
    match(fresh&&fresh.version===ref.version)
    const ranked=rank(fresh,s.query)
    match(ranked)
    return {...ranked,id:hit}
  }
}
