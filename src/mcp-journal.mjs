// This journal lives with its conversation, including recycle/restore. Do not
// place plugin-issued ids in the chat, shared memory, logs or model context.
import {DatabaseSync} from 'node:sqlite'
import {existsSync,lstatSync} from 'node:fs'
import path from 'node:path'
import {TaskLedger,digest} from './task-ledger.mjs'
import {inside} from './paths.mjs'

const unavailable=()=>Error('插件任务记录不可用。请检查原对话和磁盘，不要重复执行。')
const table='CREATE TABLE receipts (operation TEXT PRIMARY KEY, revision INTEGER NOT NULL, expires INTEGER, ticket TEXT UNIQUE, state TEXT NOT NULL)'
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
function access(file,create,fn,opening=false){
  let db
  try{
    const fresh=!existsSync(file)
    if(fresh?!create:!lstatSync(file).isFile())throw unavailable()
    db=new DatabaseSync(file)
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON; PRAGMA synchronous=FULL; PRAGMA busy_timeout='+(opening?0:500))
    if(fresh)db.exec('BEGIN IMMEDIATE; '+table+'; PRAGMA user_version=1; COMMIT')
    const rows=db.prepare("SELECT sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").all()
    if(rows.length!==1||rows[0].sql!==table||db.prepare('PRAGMA user_version').get().user_version!==1)throw unavailable()
    // Expiry removes the lookup capability, not the operation tombstone.
    // There is no background sweeper and opening a chat never starts an MCP.
    db.prepare(`UPDATE receipts SET ticket=NULL,
      state=json_remove(state,'$.taskId','$.inputs','$.answered','$.questions')
      WHERE ticket IS NOT NULL AND expires<=?`).run(Date.now())
    return fn?.(db)
  }catch{throw unavailable()}
  finally{db?.close()}
}

// Reopening should expire lookup handles even if the card no longer offers
// "check". Skip unrelated conversations and never create or migrate an index.
export function expirePluginTickets(store,chat){
  const now=Date.now()
  if(!chat.turns.some(t=>t.items?.some(i=>{
    const m=i?.mcpTask
    return m?.v===1&&(!m.checked||m.expires!=null&&m.expires<=now)
  })))return
  try{access(inside(store.dir(chat.id),'plugin-tasks.sqlite'),false,undefined,true)}
  catch{} // Busy or incompatible journals cannot hide an otherwise readable chat.
}

export function operationJournal(store,chat,operation,service,create=false){
  if(!uuid.test(operation)||!store.history.has(chat))throw unavailable()
  const file=inside(store.dir(chat),'plugin-tasks.sqlite',true)
  const index=path.join(path.dirname(store.file),'task-index.sqlite')
  let device
  try{
    if(!create&&!store.ledger&&!existsSync(index))throw unavailable()
    store.ledger??=new TaskLedger(index)
    device=store.ledger.id
  }catch{throw unavailable()}
  const use=fn=>access(file,create,fn)
  const key=id=>{
    if(operation!==id)throw unavailable()
    return digest([device,chat,operation,service])
  }
  return {device,
    get:id=>use(db=>{
      const row=db.prepare('SELECT revision,ticket,state FROM receipts WHERE operation=?').get(key(id))
      if(!row)return
      const state=JSON.parse(row.state)
      if(state.revision!==row.revision||!Number.isSafeInteger(row.revision)||row.revision<1||
        (state.taskId?digest([device,service,state.taskId]):null)!==row.ticket)throw unavailable()
      return state
    }),
    cas:(id,previous,next)=>use(db=>{
      if(next.revision!==previous+1)return false
      const state=JSON.stringify(next)
      if(state.length>65536)throw unavailable()
      const values=[next.revision,next.expires??null,next.taskId?digest([device,service,next.taskId]):null,state]
      const changed=previous===0?
        db.prepare('INSERT OR IGNORE INTO receipts VALUES (?,?,?,?,?)').run(key(id),...values):
        db.prepare('UPDATE receipts SET revision=?,expires=?,ticket=?,state=? WHERE operation=? AND revision=?').run(...values,key(id),previous)
      return changed.changes===1
    })
  }
}
