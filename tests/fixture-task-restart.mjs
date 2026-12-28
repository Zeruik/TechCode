import {DatabaseSync} from 'node:sqlite'
import {pathToFileURL} from 'node:url'
import {taskProbe} from '../src/mcp-task.mjs'

export function openJournal(file){
  const db=new DatabaseSync(file)
  db.exec('CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,rev INTEGER,body TEXT)')
  return {
    close(){db.close()},
    get(id){const row=db.prepare('SELECT body FROM tasks WHERE id=?').get(id);return row&&JSON.parse(row.body)},
    cas(id,rev,row){
      const body=JSON.stringify(row)
      return (rev?db.prepare('UPDATE tasks SET rev=?,body=? WHERE id=? AND rev=?').run(rev+1,body,id,rev):
        db.prepare('INSERT OR IGNORE INTO tasks VALUES(?,?,?)').run(id,1,body)).changes===1
    }
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const journal=openJournal('journal.sqlite')
  const {operation,binding,version,discovery,now}=JSON.parse(process.argv[2])
  const p=taskProbe({operation,binding,version,discovery,journal,clock:()=>now,authorize:()=>true,
    rpc(method,params){
      if(method!=='tasks/cancel'||params.taskId!=='probe-7')throw Error('Unexpected method')
      // Local stand-in commits its own receipt before this client gets an answer.
      if(!journal.cas('server',0,{method,params}))throw Error('Duplicate cancel')
      process.exit(73)
    }})
  await p.cancel()
}
