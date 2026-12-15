import {DatabaseSync} from 'node:sqlite'
import {randomUUID,createHash} from 'node:crypto'
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

// The transcript is authoritative. The ledger never copies prompts, paths, diffs or keys.
export class TaskLedger{
  constructor(file){
    const db=this.db=new DatabaseSync(file)
    db.exec('PRAGMA busy_timeout=2000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;'+
      'CREATE TABLE IF NOT EXISTS identity(key TEXT PRIMARY KEY,value TEXT);'+
      'CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,thread TEXT,turn TEXT,state TEXT,at INTEGER);'+
      'CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY,hash TEXT,state TEXT,at INTEGER);')
    if(!db.prepare('PRAGMA table_info(receipts)').all().some(c=>c.name==='thread'))
      db.exec('ALTER TABLE receipts ADD COLUMN thread TEXT')
    if(!db.prepare('PRAGMA table_info(receipts)').all().some(c=>c.name==='scope'))
      db.exec('ALTER TABLE receipts ADD COLUMN scope TEXT')
    db.prepare("INSERT OR IGNORE INTO identity VALUES ('device',?)").run(randomUUID())
    this.id=db.prepare("SELECT value FROM identity WHERE key='device'").get().value
    db.exec("UPDATE receipts SET state='unknown' WHERE state='pending';")
    this.add=db.prepare('INSERT INTO events(thread,turn,state,at) VALUES (?,?,?,?)')
    this.remove=db.prepare('DELETE FROM events WHERE thread=?')
  }
  record(chat){
    const t=chat.turns.at(-1)
    if(!t)return
    const state=t.status
    const seq=this.add.run(chat.id,t.id,state,Date.now()).lastInsertRowid
    if(seq%500===0)this.db.prepare('DELETE FROM events WHERE seq<=?').run(seq-10000)
  }
  list(since,allowed){
    const rows=this.db.prepare('SELECT * FROM events WHERE seq>? ORDER BY seq LIMIT 501').all(since)
    const head=this.db.prepare('SELECT coalesce(max(seq),0) AS n FROM events').get().n
    const reset=rows.length>500||since>head||!!rows.length&&rows[0].seq!==since+1
    return {reset,cursor:head,events:reset?[]:rows.filter(e=>allowed(e.thread))}
  }
  status(device,id,project,thread){
    if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))throw Error('Invalid operation ID')
    const record=this.db.prepare('SELECT state,thread FROM receipts WHERE id=? AND scope=?')
      .get(digest([device,id]),digest([project,thread??null]))
    if(!record)return {accepted:false}
    if(record.state!=='accepted')return {accepted:false,uncertain:true}
    return {accepted:true,...(record.thread?{thread:record.thread}:{})}
  }
  once(device,id,request,apply){
    if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))throw Error('Invalid operation ID')
    const key=digest([device,id]),hash=digest(request)
    const previous=this.db.prepare('SELECT * FROM receipts WHERE id=?').get(key)
    if(previous){
      if(previous.hash!==hash||previous.state!=='accepted')throw Error('Uncertain or conflicting operation')
      return {accepted:true,duplicate:true,...(previous.thread?{thread:previous.thread}:{})}
    }
    this.db.prepare("INSERT INTO receipts(id,hash,state,at,scope) VALUES(?,?,'pending',?,?)")
      .run(key,hash,Date.now(),digest([request.project,request.thread??null]))
    const result=apply()
    if(result?.then)throw Error('Receipt requires synchronous commit')
    const thread=typeof result?.thread==='string'?result.thread:null
    this.db.prepare("UPDATE receipts SET state='accepted',thread=? WHERE id=?").run(thread,key)
    return {accepted:true,...(thread?{thread}:{})}
  }
  close(){this.db.close()}
}
