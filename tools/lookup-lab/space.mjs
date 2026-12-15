// Research-only, synthetic data. No registration with Store, IPC or any model
// service. SQLite tables are disposable derivatives, never the policy authority.
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'

const digest=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const ok=(value,message='Stale source scope')=>{if(!value)throw Error(message)}
const name=s=>typeof s==='string'&&s.trim()!==''&&s.length<=192
const key=(s,keys)=>keys.map(k=>{ok(name(s[k]),'Missing '+k);return s[k]})

export function spaceId(spec){
  const {dim,distance,normalize}=spec
  ok(Number.isSafeInteger(dim)&&dim>=2&&dim<=1024&&distance==='cosine'&&normalize==='l2','Unsupported vector format')
  return digest(['tc-lab-space-1',...key(spec,['encoder','revision','prepare','chunker']),dim,distance,normalize])
}

// The provider resolves authority before this point, independently of prompts.
// Changes to membership, content, consent or tombstones rotate its epoch.
// A restored cache cannot roll that independent clock back.
export class MemorySource {
  #epoch
  #current
  #rows
  constructor({project,roots,current,rows}){
    ok(name(project)&&Array.isArray(roots)&&roots.length>0&&roots.every(name)&&typeof current==='function')
    const allowed=new Set(roots)
    ok(allowed.size===roots.length)
    this.#current=current
    this.#epoch=current()
    ok(name(this.#epoch))
    const seen=new Set(),seal=createHash('sha256')
    this.partition=digest([project,[...allowed].sort()])
    this.#rows=rows.map(r=>{
      ok(r.project===project&&allowed.has(r.root)&&!r.deleted&&r.allowed===true)
      const id=digest([this.partition,r.root,...key(r,['document','chunk'])])
      ok(!seen.has(id),'Duplicate chunk')
      seen.add(id)
      const [anchor,version]=key(r,['anchor','version'])
      ok(typeof r.body==='string'&&r.body.length>0&&r.body.length<=24000,'Invalid source')
      const stamp=digest([id,anchor,version,r.body])
      seal.update(stamp)
      return {id,anchor,version,body:r.body,stamp}
    })
    this.total=this.#rows.length
    this.id=digest([this.partition,this.#epoch,this.total,seal.digest('hex')])
    this.assert()
    Object.freeze(this)
  }
  assert(){ok(this.#epoch===this.#current())}
  read(n){
    this.assert()
    const item=this.#rows[n]
    ok(item,'Invalid chunk')
    return {...item}
  }
}

const tokens=s=>s.normalize('NFKC').toLowerCase().match(/\p{Script=Han}|[\p{Script=Latin}\p{Number}_]+/gu)||[]
const lex=s=>{
  const parts=tokens(s),out=[]
  for(let i=0;i<parts.length;i++){
    const t=parts[i],han=/^\p{Script=Han}$/u
    // Bigrams keep a two-character search from matching either character.
    if(han.test(t)&&han.test(parts[i+1]||''))out.push(t+parts[i+1])
    else if(!han.test(t)||!han.test(parts[i-1]||''))out.push(t)
  }
  return out
}
function unit(values,dim){
  ok(values?.length===dim,'Wrong dimension')
  let sum=0
  for(const x of values){ok(Number.isFinite(x),'Invalid coordinate');sum+=x*x}
  ok(sum>0&&Number.isFinite(sum),'Invalid norm')
  const length=Math.sqrt(sum)
  return Float32Array.from(values,x=>x/length)
}
const rowHash=(stamp,words,v)=>createHash('sha256').update(stamp).update(words).update(v).digest('hex')
const validId=n=>{ok(Number.isSafeInteger(n)&&n>0,'Invalid generation');return n}

class VectorDamage extends Error {}

export class IndexWriter {
  #db
  #cache
  constructor(file,source){
    Object.defineProperty(this,'source',{value:source})
    source.assert()
    this.#db=new DatabaseSync(file)
    try{
      this.#db.exec('PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON; PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE;'+
        'CREATE TABLE IF NOT EXISTS epochs (g INTEGER PRIMARY KEY AUTOINCREMENT, partition TEXT, source TEXT, space TEXT, total INTEGER, cursor INTEGER, ready INTEGER);'+
        'CREATE TABLE IF NOT EXISTS live (slot INTEGER PRIMARY KEY CHECK(slot=1),g INTEGER,activation TEXT NOT NULL);'+
        'CREATE TABLE IF NOT EXISTS owner (slot INTEGER PRIMARY KEY CHECK(slot=1),scope TEXT NOT NULL);')
      this.#db.prepare('INSERT OR IGNORE INTO owner VALUES(1,?)').run(source.partition)
      ok(this.#db.prepare('SELECT scope FROM owner WHERE slot=1').get().scope===source.partition,'Different partition')
    }catch(e){this.close();throw e}
  }
  close(){this.#cache?.vectors.fill(0);this.#cache=null;this.#db.close()}
  #transaction(fn){
    this.#db.exec('BEGIN IMMEDIATE')
    try{
      const v=fn()
      this.source.assert()
      this.#db.exec('COMMIT')
      return v
    }catch(e){this.#db.exec('ROLLBACK');throw e}
  }
  inspect(){
    this.source.assert()
    return this.#db.prepare('SELECT e.g,e.cursor,e.total,e.space,e.ready,e.source=? AS fresh,COALESCE(l.g=e.g,0) AS selected FROM epochs e LEFT JOIN live l ON l.slot=1 ORDER BY e.g').all(this.source.id)
  }
  #generation(g,spec){
    this.source.assert()
    const meta=this.#db.prepare('SELECT * FROM epochs WHERE g=?').get(validId(g))
    ok(meta&&meta.source===this.source.id&&meta.partition===this.source.partition&&meta.total===this.source.total)
    ok(meta.space===spaceId(spec),'Encoder changed')
    return meta
  }
  begin(spec){
    const space=spaceId(spec),source=this.source
    return this.#transaction(()=>{
      source.assert()
      const g=validId(this.#db.prepare('INSERT INTO epochs VALUES(NULL,?,?,?,?,0,0)').run(source.partition,source.id,space,source.total).lastInsertRowid)
      this.#db.exec('CREATE TABLE d'+g+' (n INTEGER PRIMARY KEY, stamp TEXT NOT NULL, v BLOB NOT NULL, checksum TEXT NOT NULL);'+
        'CREATE VIRTUAL TABLE f'+g+' USING fts5(words, tokenize="unicode61 remove_diacritics 0");')
      return g
    })
  }
  step(g,encoder,count,{signal}={}){
    ok(Number.isInteger(count)&&count>0&&count<=2048,'Batch out of bounds')
    const {cursor,ready,total}=this.#generation(g,encoder)
    ok(!ready,'Sealed')
    const end=Math.min(total,cursor+count),batch=[]
    // No write transaction held while deriving chunks.
    for(let i=cursor;i<end;i++){
      signal?.throwIfAborted()
      const item=this.source.read(i)
      const bytes=Buffer.from(unit(encoder.encode(item.body),encoder.dim).buffer)
      const words=lex(item.body).join(' ')
      batch.push([i+1,item.stamp,bytes,rowHash(item.stamp,words,bytes),words])
    }
    return this.#transaction(()=>{
      signal?.throwIfAborted()
      const current=this.#generation(g,encoder)
      ok(current.cursor===cursor&&!current.ready,'Stale write')
      const insert=this.#db.prepare('INSERT INTO d'+g+' VALUES(?,?,?,?)')
      const add=this.#db.prepare('INSERT INTO f'+g+'(rowid,words) VALUES(?,?)')
      for(const [n,stamp,v,hash,words] of batch){
        insert.run(n,stamp,v,hash)
        add.run(n,words)
      }
      this.#db.prepare('UPDATE epochs SET cursor=? WHERE g=?').run(end,g)
      return end
    })
  }
  #verify(g,spec,collect){
    const {total,cursor}=this.#generation(g,spec)
    ok(cursor===total,'Incomplete generation')
    const vectors=collect?new Float32Array(total*spec.dim):null
    let pos=0
    const rows=this.#db.prepare('SELECT d.n,d.stamp,d.v,d.checksum,f.words FROM d'+g+' d JOIN f'+g+' f ON f.rowid=d.n ORDER BY d.n')
    for(const {n,stamp,v,checksum,words} of rows.iterate()){
      ok(n===pos+1&&this.source.read(pos).stamp===stamp)
      if(!(v instanceof Uint8Array)||v.length!==spec.dim*4||rowHash(stamp,words,v)!==checksum)
        throw new VectorDamage('Damaged generation')
      if(collect)new Uint8Array(vectors.buffer,pos*v.length,v.length).set(v)
      pos++
    }
    ok(pos===total,'Missing chunks')
    return vectors
  }
  publish(g,spec){
    this.#transaction(()=>{
      this.#verify(g,spec,false)
      this.#db.exec("INSERT INTO f"+g+"(f"+g+") VALUES('integrity-check')")
      this.#db.prepare('UPDATE epochs SET ready=1 WHERE g=?').run(g)
      this.#db.prepare('INSERT OR REPLACE INTO live VALUES(1,?,?)').run(g,randomUUID())
    })
    this.#cache?.vectors.fill(0);this.#cache=null
  }
  // Delete obsolete generations only from this partition. No fallback to
  // older results during cleanup. Offline backups are handled separately.
  purge({discard}={}){
    return this.#transaction(()=>{
      const dropped=[]
      for(const m of this.inspect()){
        if(m.fresh&&(m.g!==discard||m.selected))continue
        const g=validId(m.g)
        this.#db.prepare('DELETE FROM live WHERE g=?').run(g)
        this.#db.exec('DROP TABLE f'+g+'; DROP TABLE d'+g)
        this.#db.prepare('DELETE FROM epochs WHERE g=?').run(g)
        dropped.push(g)
      }
      return dropped
    })
  }
  #active(spec){
    const pointer=this.#db.prepare('SELECT g,activation FROM live WHERE slot=1').get()
    ok(pointer&&this.#generation(pointer.g,spec).ready,'No active generation')
    return pointer
  }
  #revision(){return this.#db.prepare('PRAGMA data_version').get().data_version}
  // Corruption can only degrade to the *same*, independently verified lexical
  // mirror. Never widen a missing permission, provider failure or stale scope.
  lookup(text,encoder,options={}){
    const revision=this.#revision(),{g,activation}=this.#active(encoder)
    try{
      const hits=this.search(text,encoder,{...options,mode:'guarded'})
      return {engine:/\p{Number}/u.test(text)?'fts':'hybrid',warning:null,hits}
    }catch(e){
      if(!(e instanceof VectorDamage))throw e
      const rows=this.#db.prepare('SELECT d.n,d.stamp,f.words FROM d'+g+' d JOIN f'+g+' f ON f.rowid=d.n ORDER BY d.n')
      let pos=0
      for(const {n,stamp,words} of rows.iterate()){
        const item=this.source.read(pos++)
        ok(n===pos&&item.stamp===stamp)
        ok(lex(item.body).join(' ')===words,'Damaged text index')
      }
      ok(pos===this.source.total,'Missing chunks')
      const hits=this.search(text,encoder,{...options,mode:'lexical'})
      ok(this.#active(encoder).activation===activation&&this.#revision()===revision,'Generation switched')
      return {engine:'fts',warning:'damaged-vectors',hits}
    }
  }
  search(text,encoder,{mode='lexical',k=10,min=.4}={}){
    ok(typeof text==='string'&&text.length>0&&text.length<=300&&Number.isInteger(k)&&k>0&&k<=30,'Query bounds')
    ok(['lexical','exact','hybrid','guarded'].includes(mode)&&Number.isFinite(min)&&min>0&&min<=1,'Query type')
    const revision=this.#revision(),{g,activation}=this.#active(encoder),take=k*3
    const scores=new Map()
    const add=(n,i,how)=>{
      const item=scores.get(n)||{n,score:0}
      item[how]=i+1
      item.score+=1/(40+i+1)
      scores.set(n,item)
    }
    // Keep the unguarded hybrid as the control. A number, part identifier
    // or date cannot be supplied by a similar vector. Verify the original
    // punctuation and order as well as the terms indexed by FTS.
    const literal=mode==='guarded'&&/\p{Number}/u.test(text)?text.normalize('NFKC').toLowerCase().trim():''
    if(mode!=='exact'){
      const terms=[...new Set(lex(text))]
      if(terms.length&&terms.length<=30){
        const q=terms.map(t=>'"'+t+'"').join(' AND ')
        const list=this.#db.prepare('SELECT rowid AS n FROM f'+g+' WHERE f'+g+' MATCH ? ORDER BY rank,rowid LIMIT ?').all(q,take)
        list.forEach(({n},i)=>{
          if(!literal||this.source.read(n-1).body.normalize('NFKC').toLowerCase().includes(literal))add(n,i,'lexical')
        })
      }
    }
    if(mode!=='lexical'&&!literal){
      const values=encoder.encode(text)
      if(values!=null){
        const d=encoder.dim,query=unit(values,d)
        if(this.#cache?.activation!==activation||this.#cache.revision!==revision){
          this.#cache?.vectors.fill(0)
          this.#cache=null
          this.#cache={activation,revision,vectors:this.#verify(g,encoder,true)}
        }
        const {vectors}=this.#cache,best=[]
        for(let i=0,n=1;i<vectors.length;i+=d,n++){
          let score=0
          for(let j=0;j<d;j++)score+=vectors[i+j]*query[j]
          if(score<min||(best.length===take&&score<=best[take-1].score))continue
          let at=best.length
          while(at&&best[at-1].score<score)at--
          best.splice(at,0,{score,n})
          if(best.length>take)best.pop()
        }
        best.forEach(({n},i)=>add(n,i,'exact'))
      }
    }
    const list=[...scores.values()].sort((a,b)=>b.score-a.score||a.n-b.n).slice(0,k)
    const binding=this.#db.prepare('SELECT stamp FROM d'+g+' WHERE n=?')
    const hits=list.map(({n,...why})=>{
      const {id,anchor,version,stamp}=this.source.read(n-1)
      ok(binding.get(n)?.stamp===stamp)
      return {generation:g,activation,n,id,anchor,version,why}
    })
    ok(this.#active(encoder).activation===activation&&this.#revision()===revision,'Generation switched')
    return hits
  }
  resolve(hit,spec){
    const active=this.#active(spec)
    ok(hit?.generation===active.g&&hit.activation===active.activation&&Number.isSafeInteger(hit.n))
    const row=this.source.read(hit.n-1)
    ok(row.id===hit.id&&row.version===hit.version&&row.anchor===hit.anchor)
    return row
  }
}
