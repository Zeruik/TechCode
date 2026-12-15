import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {TaskLedger,digest} from '../src/task-ledger.mjs'

function legacy(t,alter=''){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tc-legacy-'))
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}))
  const file=path.join(temp,'ledger.sqlite')
  const db=new DatabaseSync(file)
  const device=randomUUID(),id=randomUUID(),request={project:'A',thread:'B'}
  try{
    db.exec('CREATE TABLE identity(key TEXT PRIMARY KEY,value TEXT);'+
      'CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,thread TEXT,turn TEXT,state TEXT,at INTEGER);'+
      'CREATE TABLE receipts(id TEXT PRIMARY KEY,hash TEXT,state TEXT,at INTEGER);')
    db.prepare('INSERT INTO identity VALUES (?,?)').run('device',device)
    db.prepare('INSERT INTO events (thread,turn,state,at) VALUES (?,?,?,?)').run('B','C','done',101)
    db.prepare('INSERT INTO receipts VALUES (?,?,?,?)').run(digest([device,id]),digest(request),'pending',101)
    db.exec(alter)
  }finally{db.close()}
  return {file,device,id,request}
}
test('pre-scope ledger migration preserves device, events and unknown effects without reapplying',t=>{
  const {file,device,id,request}=legacy(t)
  let writes=0
  const next=randomUUID()
  for(let i=0;i<2;i++){
    const ledger=new TaskLedger(file)
    try{
      assert.equal(ledger.id,device)
      assert.equal(ledger.db.prepare('PRAGMA user_version').get().user_version,1)
      assert.equal(ledger.list(0,()=>true).events[0].thread,'B')
      assert.equal(ledger.db.prepare('SELECT state FROM receipts WHERE id=?').get(digest([device,id])).state,'unknown')
      assert.throws(()=>ledger.once(device,id,request,()=>writes++),/conflicting/)
      const result=ledger.once(device,next,request,()=>{writes++;return {thread:'B'}})
      assert.equal(result.accepted,true)
      assert.equal(ledger.status(device,next,'A','B').accepted,true)
      assert.equal(ledger.status(device,next,'wrong','B').accepted,false)
    }finally{ledger.close()}
  }
  assert.equal(writes,1)
})
test('a newer or ambiguous task schema stays untouched and no foreign columns can reach a companion',t=>{
  for(const alter of ['PRAGMA user_version=99','ALTER TABLE events ADD COLUMN privateNote TEXT',
    'DROP TABLE receipts','CREATE TRIGGER surprise BEFORE UPDATE ON receipts BEGIN DELETE FROM events; END',
    'DELETE FROM identity']){
    const {file}=legacy(t,alter)
    const old=fs.readFileSync(file)
    assert.throws(()=>{const l=new TaskLedger(file);l.close()},e=>e.code==='LEDGER_FORMAT')
    assert.deepEqual(fs.readFileSync(file),old)
  }
})
test('a damaged ledger reports a stable recovery notice instead of filesystem details or success',t=>{
  const {file}=legacy(t)
  const bytes=Buffer.from('bad ledger image'.repeat(200))
  fs.writeFileSync(file,bytes)
  assert.throws(()=>new TaskLedger(file),e=>e.code==='LEDGER_UNAVAILABLE'&&/索引/.test(e.message)&&!e.message.includes(file))
  assert.deepEqual(fs.readFileSync(file),bytes)
})
test('the event projection cannot accidentally add private properties to an open reader',t=>{
  const {file}=legacy(t)
  const ledger=new TaskLedger(file)
  try{
    ledger.db.exec("ALTER TABLE events ADD COLUMN extra TEXT DEFAULT 'should not travel'")
    const event=ledger.list(0,()=>true).events[0]
    assert.deepEqual(Object.keys(event),['seq','thread','turn','state','at'])
    assert.equal(JSON.stringify(event).includes('should not travel'),false)
  }finally{ledger.close()}
})
