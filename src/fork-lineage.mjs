import {createHash,randomUUID} from 'node:crypto'
import fs from 'node:fs'
import {hasSecret} from './providers.mjs'
import {completedRun} from './run-projection.mjs'
import {omitNotes,pdfExclusions} from './turn-privacy.mjs'

export const revision=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const scope=c=>revision([c.project,!!c.standalone])
const secret=value=>hasSecret(value)||/(?:password|passwd|密码|口令|token|authorization|api[_ -]?key|secret(?:[_ -]?key)?|private[_ -]?key|密钥|cookie)[\\'"”’\s]*[:：=]|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i.test(value)
export const reusable=t=>completedRun(t)&&!t.timer&&!t.originProject&&!omitNotes(t)&&
  ![t.prompt,...(t.items||[]).filter(i=>i.kind==='text'&&!i.worker).map(i=>i.content),
    ...(t.inserts||[]).filter(i=>i.used).map(i=>i.text)].some(v=>typeof v==='string'&&secret(v))

// This allow-list is also the revision boundary. Reactions and queue/approval
// changes don't rewrite history. A changed answer never replaces an old one.
function message(t){
  const {id,model,at,end,effort,prompt,chatOnly}=t
  return {id,model,at,end,effort,prompt,chatOnly,status:'done',borrowed:true,mode:'read',files:[],
    items:(t.items||[]).filter(i=>i.kind==='text'&&!i.worker).map(i=>({kind:'text',content:i.content})),
    inserts:(t.inserts||[]).filter(i=>i.used).map(i=>({used:true,text:i.text})),
    media:(t.media||[]).map(({id,name,kind,pdfHash,pdfScope,previewHash,size,sha256,clipThread})=>
      ({id,name,kind,pdfHash,pdfScope,previewHash,size,sha256,clipThread}))}
}
function hidden(id){
  return {id,borrowed:true,status:'done',mode:'read',omitMemory:true,prompt:'来源已不可用',items:[],files:[],media:[]}
}
export function invalidateForks(db,id){
  if(!db.prefs.forkKeys?.[id])return
  const keys={...db.prefs.forkKeys}
  delete keys[id]
  db.change({forkKeys:keys})
}
export function epoch(db,id){
  const prev=db.prefs.forkKeys?.[id]
  if(prev)return prev
  const value=randomUUID()
  db.change({forkKeys:{...db.prefs.forkKeys,[id]:value}})
  return value
}
export function cut(db,parent,index){
  const last=parent.turns[index]
  if(parent.archived||!reusable(last))throw Error('本轮不计入记忆或含有敏感内容，请从其他回复创建分支。')
  const depth=(parent.fork?.depth||0)+1
  if(depth>16)throw Error('分支层级过多，请从原对话创建分支。')
  const refs=[],excluded=new Set(pdfExclusions(parent))
  for(const turn of parent.turns.slice(0,index+1)){
    if(!reusable(turn))continue
    const files={}
    for(const m of turn.media||[]){
      if(m.pdfHash)excluded.add(m.pdfHash)
      if(m.kind==='binary'){files[m.id]=m.sha256;continue}
      try{
        const bytes=fs.readFileSync(db.mediaFile(parent.id,m))
        if(m.kind==='text'&&secret(bytes.toString('utf8')))continue
        files[m.id]=createHash('sha256').update(bytes).digest('hex')
      }catch{} // A missing attachment cannot authorize a future file at that path.
    }
    refs.push({id:turn.id,revision:revision(message(turn)),files})
  }
  const memory=refs.length===parent.turns.length&&parent.memory&&!secret(parent.memory)?revision(parent.memory):null
  const fork={schema:1,depth,chat:parent.id,turn:last.id,epoch:epoch(db,parent.id),scope:scope(parent),refs,memory}
  return {fork,turns:refs.map(r=>hidden(r.id)),pdfExclusions:[...excluded]}
}
export function resolveFork(db,c,depth){
  const f=c.fork
  if(f?.schema!==1)return c
  let parent
  if(depth<16&&f.targetEpoch&&db.prefs.forkKeys?.[c.id]===f.targetEpoch&&f.scope===scope(c)&&f.epoch&&db.prefs.forkKeys?.[f.chat]===f.epoch){
    try{parent=db.get(f.chat,depth+1,true)}catch{}
  }
  const rows=new Map((!parent||parent.archived||scope(parent)!==f.scope?[]:parent.turns).map(t=>[t.id,t]))
  const blocked=db.prefs.noteBlocks?.[c.id]
  const prefix=f.refs.map(r=>{
    const t=rows.get(r.id)
    if(!reusable(t)||blocked?.[r.id]==='all')return hidden(r.id)
    const view=message(t)
    if(revision(view)!==r.revision)return hidden(r.id)
    view.media=view.media.filter(m=>r.files[m.id]).map(m=>({...m,forkTurn:t.id,forkHash:r.files[m.id]}))
    return view
  })
  c.turns=[...prefix,...c.turns.filter(t=>!t.borrowed)]
  if(f.memory&&prefix.every(t=>!t.omitMemory)&&parent?.memory&&revision(parent.memory)===f.memory){
    c.memory=parent.memory
  }
  return c
}
// Never put rendered source text, attachment bodies or a compressed version
// of the borrowed history into a second transcript or the run journal.
export function storeFork(c){
  if(c.fork?.schema!==1)return c
  const fork={...c.fork}
  if(c.memory!==undefined&&revision(c.memory)!==fork.memory)fork.memory=null
  const turns=c.turns.map(t=>{
    if(t.borrowed)return hidden(t.id)
    if(!t.context?.summary)return t
    const context={...t.context}
    delete context.summary
    return {...t,context}
  })
  return {...c,fork,memory:fork.memory?'':c.memory,turns,compression:null}
}
export function borrowedFile(db,id,m){
  const child=db.get(id)
  const view=child?.turns.find(t=>t.id===m.forkTurn&&t.borrowed)?.media?.find(x=>x.id===m.id)
  if(!view||!view.forkHash||view.forkHash!==m.forkHash)throw Error('附件引用已过期。')
  const parent=db.get(child.fork.chat)
  const source=parent?.turns.find(t=>t.id===m.forkTurn)?.media?.find(v=>v.id===m.id)
  if(!source)throw Error('附件引用已过期。')
  const file=db.mediaFile(parent.id,source)
  if(source.kind!=='binary'&&createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==view.forkHash)
    throw Error('原附件已变化，请重新选择。')
  return file
}
