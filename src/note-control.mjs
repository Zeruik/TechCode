import {createHash} from 'node:crypto'
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const changed='摘要已变化，请重新打开后核对。'

// Keep only opaque IDs as erasure markers. Restoring a transcript or saving a
// delayed snapshot must not reconstruct a discarded note from that source.
export function applyNoteBlocks(c,prefs){
  const blocks=prefs?.noteBlocks?.[c.id]
  if(!blocks)return c
  if(c.notes)c.notes=c.notes.filter(n=>blocks[n.turn]!=='all').map(n=>blocks[n.turn]==='shared'?{...n,shared:''}:n)
  for(const t of c.turns){
    if(blocks[t.id]!=='all')continue
    if(!t.omitMemory){
      delete c.workers
      c.compression=null
      for(const row of c.turns)if(row.context?.summary)delete row.context.summary
    }
    t.omitMemory=true
    delete t.suggestion
    if(c.turns[0]===t&&!['manual','handoff'].includes(c.titleSource)){
      c.title='不计入记忆';c.titleSource='private'
    }
  }
  return c
}

// No filenames, full replies or private excerpts from another conversation
// are exposed when inspecting the project view.
export function noteSources(store,{scope,project,chat}){
  const p=store.prefs,single=scope==='chat'
  if(project!==p.project||chat!==p.chat||!['chat','project'].includes(scope)||
     (single?!chat:p.standalone))throw Error(changed)
  const rows=[]
  for(const c of store.history.values()){
    if(c.project!==project||c.archived||(single?c.id!==chat:c.standalone))continue
    for(const note of store.notes.get(c.id)||[]){
      if(!single&&note.root!==project)continue
      const text=single?note.local:note.shared
      // A title can be derived from an unrelated private or discarded turn.
      const erased=store.prefs.noteBlocks?.[c.id]?.[note.turn]
      if(text&&note.turn&&erased!=='all'&&(single||!erased)){
        rows.push({source:c.id,title:single?c.title:'#'+c.id.slice(0,8),turn:note.turn,at:note.at,text})
      }
    }
  }
  rows.sort((a,b)=>b.at-a.at||a.turn.localeCompare(b.turn))
  return {rows,version:hash([scope,project,chat,rows])}
}
export function discardNotes(store,jobs,a){
  const {rows,version}=noteSources(store,a)
  if(!rows.length||a.version!==version)throw Error(changed)
  const chosen=a.all===true?rows:rows.filter(r=>r.source===a.source&&r.turn===a.turn)
  if(!chosen.length)throw Error(changed)
  const blocks={...store.prefs.noteBlocks},targets=new Set()
  for(const r of chosen){
    if(jobs.get(r.source))throw Error('来源对话有任务进行中，请结束后再清除。')
    const row=blocks[r.source]={...blocks[r.source]}
    row[r.turn]=a.scope==='chat'||row[r.turn]==='all'?'all':'shared'
    targets.add(r.source)
  }
  // One durable decision before any chat is rewritten. Even after a crash
  // Store.get(), Store.index() and Store.save() enforce that decision.
  store.change({noteBlocks:blocks})

  for(const id of targets){
    const c=store.get(id)
    if(c)store.save(c)
  }
}
