import { DurableObject } from 'cloudflare:workers'
import { serve } from './service.mjs'
import assets from './generated.mjs'
export class Directory extends DurableObject {
  constructor(ctx,env){
    super(ctx,env)
    this.sql=ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS accounts(n INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,data TEXT NOT NULL)')
  }
  async exists(id){return this.sql.exec('SELECT 1 FROM accounts WHERE id=?',id).toArray().length>0}
  async save(id,value){this.sql.exec('INSERT INTO accounts(id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',id,JSON.stringify(value))}
  async remove(id){this.sql.exec('DELETE FROM accounts WHERE id=?',id)}
  async list(after){
    const rows=this.sql.exec('SELECT n,data FROM accounts WHERE n>? ORDER BY n LIMIT 101',after).toArray()
    return {next:rows.length>100?rows[99].n:null,records:rows.slice(0,100).map(r=>JSON.parse(r.data))}
  }
}
export default {async fetch(req,env,ctx){
  try{return await serve(req,env,()=>ctx.exports.Directory.getByName('profiles-v1'),assets)}
  catch{return new Response(null,{status:503,headers:{'cache-control':'no-store'}})}
}}
