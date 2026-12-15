import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {MemorySource,IndexWriter,spaceId} from '../tools/lookup-lab/space.mjs'

const one={
  encoder:'test-local',revision:'1',prepare:'literal-1',chunker:'paragraph-1',
  dim:3,distance:'cosine',normalize:'l2',
  encode:text=>text.includes('青山')||text==='山林'?[1,0,0]:text.includes('bay')?[0,1,0]:[0,0,1]
}
const two={...one,revision:'2',encode:text=>one.encode(text).reverse()}
const rows=['青山 01','quiet bay 02','砂石滩 03'].map((body,i)=>({
  project:'A',root:'a',allowed:true,document:'a',chunk:'p'+i,anchor:'page '+(i+1),version:'v'+i,body
}))
const corpus=(changes={})=>new MemorySource({rows,project:'A',roots:['a'],current:()=> 'permit-1',...changes})
function location(t){
  const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tc-search-lab-'))
  t.after(()=>{
    assert.equal(fs.realpathSync(dir),dir)
    for(const base of ['index','index-journal','backup','backup-journal']){
      const p=path.join(dir,base)
      if(fs.existsSync(p)){assert.ok(fs.lstatSync(p).isFile());fs.unlinkSync(p)}
    }
    fs.rmdirSync(dir)
  })
  return path.join(dir,'index')
}
function complete(store,model=one){
  const g=store.begin(model)
  store.step(g,model,80)
  store.publish(g,model)
  return g
}
test('scope precedes indexing and the generator is not part of the embedding space',t=>{
  const id=spaceId(one)
  assert.equal(spaceId({...one,generator:'alternate chat model'}),id)
  for(const k of ['encoder','revision','prepare','chunker','dim']){
    assert.notEqual(spaceId({...one,[k]:k==='dim'?5:'next'}),id)
  }
  for(const delta of [{root:'other'},{project:'B'},{deleted:true},{allowed:false}]){
    assert.throws(()=>corpus({rows:[rows[0],{...rows[1],...delta}]}))
  }
  assert.throws(()=>corpus({rows:[rows[1],rows[1]]}))
  const file=location(t)
  const writer=new IndexWriter(file,corpus())
  assert.throws(()=>new IndexWriter(file,corpus({roots:['a','another']})),/partition/)
  complete(writer)
  writer.close()
  assert.throws(()=>new IndexWriter(file,corpus({roots:['a','b']})),/partition/)
})
test('a writer can stop without switching and a crash does not publish half the new space',t=>{
  const file=location(t),engine=new IndexWriter(file,corpus())
  const a=complete(engine)
  const previous=engine.search('山林',one,{mode:'exact'})[0]
  assert.equal(engine.resolve(previous,one).body,'青山 01')
  engine.close()
  const lib=new URL('../tools/lookup-lab/space.mjs',import.meta.url)
  const script=[
    "import {IndexWriter,MemorySource} from "+JSON.stringify(lib.href),
    "const src=new MemorySource({project:'A',roots:['a'],current:()=> 'permit-1',rows:"+JSON.stringify(rows)+"})",
    'const writer=new IndexWriter(process.argv[1],src)',
    'const model={...'+JSON.stringify(two)+',encode:()=>[0,0,1]}',
    'const g=writer.begin(model)',
    'writer.step(g,model,1)',
    'process.exit(19)'
  ].join('\n')
  const child=spawnSync(process.execPath,['--input-type=module','--eval',script,file],{encoding:'utf8',windowsHide:true})
  assert.equal(child.status,19,child.stderr)
  const w=new IndexWriter(file,corpus())
  try{
    const [,shadow]=w.inspect()
    assert.equal(shadow.cursor,1)
    const b=shadow.g
    assert.throws(()=>w.publish(b,two),/Incomplete/)
    assert.throws(()=>w.step(b,one,1),/Encoder/)
    assert.throws(()=>w.search('山林',two,{mode:'exact'}),/Encoder/)
    assert.equal(w.resolve(previous,one).anchor,'page 1')
    let count=0
    w.step(b,{...two,encode:v=>{count++;return two.encode(v)}},10)
    assert.equal(count,2)
    w.publish(b,two)
    assert.throws(()=>w.resolve(previous,one))
    assert.throws(()=>w.resolve(previous,two))
    assert.throws(()=>w.search('青山',one),/Encoder/)
    const hit=w.search('山林',two,{mode:'hybrid'})[0]
    assert.equal(hit.anchor,'page 1')
    assert.equal(hit.generation,b)
    assert.equal(w.search('quiet bay',two)[0].anchor,'page 2')
    assert.deepEqual(w.search('no-hit',two),[])
    assert.throws(()=>w.resolve({...hit,anchor:'page 3'},two))
    w.publish(a,one)
    assert.throws(()=>w.resolve(previous,one),'re-activation must not revive a stale result')
    assert.equal(w.search('山林',one,{mode:'exact'})[0].anchor,'page 1')
    assert.deepEqual(w.inspect().filter(x=>x.selected).map(x=>x.g),[a])
  }finally{w.close()}
})
test('guarded mode checks the actual identifier or date including punctuation before returning a hit',()=>{
  const source=corpus({rows:['2027 / 05 / 13','2027-13-05','λ 2027-05-13','build FW 24'].map((body,i)=>({
    ...rows[0],body,chunk:'row'+i,anchor:'note'+i
  }))})
  const w=new IndexWriter(':memory:',source)
  try{
    complete(w)
    // The artificial encoder gives all four the same vector.
    const spec={...one,encode:()=>{throw Error('No approximate search for IDs')}}
    const search=text=>w.search(text,spec,{mode:'guarded'})
    assert.deepEqual(search('2027-05-13').map(r=>r.anchor),['note2'])
    assert.deepEqual(search('2027.05.13'),[])
    assert.deepEqual(search('FW-24'),[])
    assert.deepEqual(search('ＦＷ ２４').map(r=>r.anchor),['note3'])
  }finally{w.close()}
})
test('cancellation and mismatched vectors never advance a checkpoint',()=>{
  const w=new IndexWriter(':memory:',corpus())
  try{
    const a=complete(w),b=w.begin(two)
    const c=new AbortController()
    assert.throws(()=>w.step(b,{...two,encode:v=>{c.abort();return two.encode(v)}},1,{signal:c.signal}),/abort/i)
    for(const invalid of [[],[1,0],[1,2,NaN],[0,0,0]]){
      assert.throws(()=>w.step(b,{...two,encode:()=>invalid},1))
    }
    assert.equal(w.inspect()[1].cursor,0)
    assert.deepEqual(w.purge({discard:b}),[b])
    assert.deepEqual(w.purge({discard:a}),[])
    assert.equal(w.search('青山',one)[0].generation,a)
  }finally{w.close()}
})
test('deleted records stay out of both late jobs and a restored derivative',t=>{
  const f=location(t),backup=path.join(path.dirname(f),'backup')
  let epoch='permit-1'
  const current=()=>epoch
  const source=corpus({current})
  const w=new IndexWriter(f,source)
  const g=complete(w)
  const h=w.search('山林',one,{mode:'exact'})[0]
  fs.copyFileSync(f,backup)
  const pending=w.begin(two)
  assert.throws(()=>w.step(pending,{...two,encode:x=>{epoch='permit-2';return two.encode(x)}},1))
  assert.throws(()=>w.resolve(h,one))
  assert.throws(()=>w.search('青山',one))
  assert.throws(()=>w.publish(g,one))
  w.close()
  for(const file of [f,backup]){
    const clean=new IndexWriter(file,corpus({rows:rows.slice(1),current}))
    try{
      assert.throws(()=>clean.search('青山',one))
      assert.throws(()=>clean.step(g,one,1))
      assert.ok(clean.purge().includes(g))
      complete(clean)
      assert.deepEqual(clean.search('青山',one,{mode:'hybrid'}),[])
      assert.equal(clean.search('quiet',one).length,1)
      assert.throws(()=>clean.resolve(h,one))
    }finally{clean.close()}
  }
})
test('damaged vector bytes block cutover and late authorization changes block delivery',t=>{
  let epoch='yes'
  const f=location(t),s=corpus({current:()=>epoch}),w=new IndexWriter(f,s)
  try{
    const a=complete(w),b=w.begin(two)
    w.step(b,two,3)
    const db=new DatabaseSync(f)
    db.exec('UPDATE d'+b+" SET v=zeroblob(12) WHERE n=1");db.close()
    assert.throws(()=>w.publish(b,two),/Damaged/)
    assert.equal(w.search('bay',one)[0].generation,a)
    w.search('山林',one,{mode:'exact'})
    assert.throws(()=>w.search('山林',{...one,encode:t=>{epoch='no';return one.encode(t)}},{mode:'hybrid'}))
  }finally{w.close()}
})

test('a hot vector cache notices a corrupted generation and falls back to verified literal results only',t=>{
  const f=location(t)
  let epoch='open'
  const w=new IndexWriter(f,corpus({current:()=>epoch}))
  try{
    const g=complete(w)
    assert.equal(w.lookup('山林',one).hits[0].anchor,'page 1')
    const db=new DatabaseSync(f)
    db.exec('UPDATE d'+g+' SET v=zeroblob(12) WHERE n=2')
    db.close()
    assert.throws(()=>w.search('山林',one,{mode:'hybrid'}),/Damaged/)
    assert.deepEqual(w.lookup('山林',one),{engine:'fts',warning:'damaged-vectors',hits:[]})
    const r=w.lookup('quiet bay',one)
    assert.equal(r.warning,'damaged-vectors')
    assert.deepEqual(r.hits.map(h=>w.resolve(h,one).anchor),['page 2'])
    assert.equal(w.lookup('quiet bay 03',one).hits.length,0)
    assert.equal(w.lookup('bay-02',one).hits.length,0)
    assert.throws(()=>w.lookup('quiet',two),/Encoder/)
    epoch='revoked'
    assert.throws(()=>w.lookup('quiet',one),/scope/)
    assert.throws(()=>w.resolve(r.hits[0],one),/scope/)
  }finally{w.close()}
})
test('a corrupt lexical mirror or source stamp cannot be repurposed as the fallback',t=>{
  const f=location(t),w=new IndexWriter(f,corpus())
  try{
    const g=complete(w),db=new DatabaseSync(f)
    try{
      db.exec('UPDATE d'+g+' SET v=zeroblob(2) WHERE n=1;UPDATE f'+g+" SET words='not quiet' WHERE rowid=2")
      assert.throws(()=>w.lookup('quiet',one),/Damaged text/)
      db.exec('UPDATE f'+g+" SET words='quiet bay 02' WHERE rowid=2;UPDATE d"+g+" SET stamp='unknown' WHERE n=3")
      assert.throws(()=>w.lookup('quiet',one),/scope/)
    }finally{db.close()}
  }finally{w.close()}
})
test('a provider error, permission change or stale generation must never silently downgrade',t=>{
  const f=location(t)
  let allow='yes'
  const w=new IndexWriter(f,corpus({current:()=>allow}))
  try{
    complete(w)
    assert.throws(()=>w.lookup('quiet',{...one,encode:()=>{throw Error('Damaged generation')}}),/Damaged generation/)
    assert.throws(()=>w.lookup('quiet',{...one,encode:s=>{allow='no';return one.encode(s)}}),/scope/)
  }finally{w.close()}
})
test('strict vector queries do not use a previously cached table after external corruption',t=>{
  const f=location(t),w=new IndexWriter(f,corpus())
  try{
    const g=complete(w)
    assert.ok(w.search('山林',one,{mode:'exact'}).length)
    const db=new DatabaseSync(f)
    db.exec('UPDATE d'+g+' SET v=zeroblob(12) WHERE n=1')
    db.close()
    assert.throws(()=>w.search('山林',one,{mode:'exact'}),/Damaged/)
  }finally{w.close()}
})
