import {DatabaseSync} from 'node:sqlite'
import {randomUUID,createHash} from 'node:crypto'
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Accept only the three layouts actually shipped, including the two older
// pre-scope formats. Never try to repair a damaged file by creating an empty
// receipt table inside it. This would turn an unknown write into a new one.
const definitions={
  identity:'identity(key TEXT PRIMARY KEY,value TEXT)',
  events:'events(seq INTEGER PRIMARY KEY AUTOINCREMENT,thread TEXT,turn TEXT,state TEXT,at INTEGER)',
  receipts:'receipts(id TEXT PRIMARY KEY,hash TEXT,state TEXT,at INTEGER,thread TEXT,scope TEXT)'
}
const format=()=>Object.assign(Error('任务索引版本或结构不兼容。已保留原记录，请使用匹配的桌面版本。'),{code:'LEDGER_FORMAT'})
const normalize=s=>s.replace(/\s+/g,'').toLowerCase()
function upgrade(db){
  const rev=db.prepare('PRAGMA user_version').get().user_version
  if(rev!==0&&rev!==1)throw format()
  const rows=db.prepare("SELECT name,type,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").all()
  if(!rows.length&&!rev&&!db.prepare('PRAGMA schema_version').get().schema_version){
    for(const table of Object.values(definitions))db.exec('CREATE TABLE '+table)
    db.prepare("INSERT INTO identity VALUES ('device',?)").run(randomUUID())
  }else{
    if(rows.length!==3)throw format()
    let missing=-1
    for(const [key,spec] of Object.entries(definitions)){
      const row=rows.find(r=>r.name===key&&r.type==='table')
      if(!row)throw format()
      const options=[spec]
      if(!rev&&key==='receipts')options.push(spec.replace(',scope TEXT',''),spec.replace(',thread TEXT,scope TEXT',''))
      const which=options.findIndex(s=>normalize('CREATE TABLE '+s)===normalize(row.sql))
      if(which<0)throw format()
      if(key==='receipts')missing=which
    }
    if(missing===2)db.exec('ALTER TABLE receipts ADD COLUMN thread TEXT')
    if(missing>0)db.exec('ALTER TABLE receipts ADD COLUMN scope TEXT')
  }
  const id=db.prepare("SELECT value FROM identity WHERE key='device'").get()?.value
  if(typeof id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw format()
  if(!rev)db.exec('PRAGMA user_version=1')
  db.exec("UPDATE receipts SET state='unknown' WHERE state='pending'")
  return id
}

function open(file){
  let db
  try{
    db=new DatabaseSync(file)
    db.exec('PRAGMA busy_timeout=2000; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; BEGIN IMMEDIATE')
    const id=upgrade(db)
    if(db.prepare('PRAGMA quick_check(1)').get()?.quick_check!=='ok')throw Error()
    db.exec('COMMIT; PRAGMA journal_mode=WAL')
    return {db,id}
  }catch(e){
    // Roll back DDL, identity and pending receipts together. Do not reveal
    // a local filename, SQL or raw database error in the pairing UI.
    try{db?.exec('ROLLBACK')}catch{}
    try{db?.close()}catch{}
    if(e?.code==='LEDGER_FORMAT')throw e
    throw Object.assign(Error('任务索引不可用，请检查磁盘并重启。'),{code:'LEDGER_UNAVAILABLE'})
  }
}

// The transcript is authoritative. The ledger never copies prompts, paths, diffs or keys.
export class TaskLedger{
  constructor(file){
    const {db,id}=open(file)
    this.db=db
    this.id=id
    this.add=db.prepare('INSERT INTO events(thread,turn,state,at) VALUES (?,?,?,?)')
    this.remove=db.prepare('DELETE FROM events WHERE thread=?')
  }
  record(chat){
    const t=chat.turns.at(-1)
    if(!t)return
    this.recordEvent(chat.id,t.id,t.status)
  }
  recordEvent(thread,id,state){
    const seq=this.add.run(thread,id,state,Date.now()).lastInsertRowid
    if(seq%500===0)this.db.prepare('DELETE FROM events WHERE seq<=?').run(seq-10000)
  }
  head(){
    this.headQuery??=this.db.prepare('SELECT coalesce(max(seq),0) AS n FROM events')
    return this.headQuery.get().n
  }
  list(since,allowed){
    const rows=this.db.prepare('SELECT seq,thread,turn,state,at FROM events WHERE seq>? ORDER BY seq LIMIT 501').all(since)
    const head=this.head()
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
    const previous=this.db.prepare('SELECT hash,state,thread FROM receipts WHERE id=?').get(key)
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
