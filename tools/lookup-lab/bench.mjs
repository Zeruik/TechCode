// node tools/lookup-lab/bench.mjs 1000  (10000 or 100000 in a separate process)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {control,material} from './corpus.mjs'
import {spaceId,IndexWriter,MemorySource} from './space.mjs'

const n=Number(process.argv[2])
assert.ok([1000,10000,100000].includes(n),'Choose one synthetic group')
const stamp=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const ms=()=>performance.now(),round=v=>Math.round(v*100)/100
const peak=()=>process.resourceUsage().maxRSS
const quantile=(v,p)=>round(v.slice().sort((a,b)=>a-b)[Math.ceil(v.length*p)-1])
const result={n,platform:[os.platform(),os.release(),os.arch(),process.version],cpu:os.cpus()[0]?.model,
  memoryMiB:Math.round(os.totalmem()/1048576),start:new Date().toISOString(),peakBeforeKiB:peak(),
  policy:'separate process, synthetic, OS caches retained, first query per method then 200 queries',
  control:'hash features and limited dictionary. No service, no trained model. Cosine minimum 0.75. Guarded mode requires literal numeric expressions.'}
const {rows,gold}=material(n)
assert.equal(gold.length,200)
result.gold=stamp(gold)
let epoch='auth-1'
const snapshot=rows=>new MemorySource({project:'blue',roots:['one','two'],current:()=>epoch,rows})
const source=snapshot(rows),old=control('v1'),next=control('v2')
result.sources=source.id
result.spaces=[spaceId(old),spaceId(next)]
const folder=fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'tc-index-')))
const file=path.join(folder,'derivative')
fs.mkdirSync('qa',{recursive:true})
const out=fs.mkdtempSync('qa/space-')
const log=path.join(out,'timings.csv')
fs.writeFileSync(log,'method,id,group,rank,hits,ms,peakKiB\n')
fs.writeFileSync(path.join(out,'gold.json'),JSON.stringify(gold,null,2))
console.log(out,n,result.gold)
let db
function build(g,space,from,to){
  while(from<to)from=db.step(g,space,Math.min(1024,to-from))
}
function elapsed(fn){
  const t=ms()
  fn()
  return round(ms()-t)
}
function stats(samples){
  const possible=samples.filter(q=>q.expected)
  const absent=samples.filter(q=>!q.expected)
  const hits=possible.filter(q=>q.rank)
  return {count:samples.length,answerable:possible.length,hits10:hits.length,first:hits.filter(q=>q.rank===1).length,
    recall10:possible.length?round(100*hits.length/possible.length):null,
    mrr:possible.length?round(hits.reduce((v,q)=>v+1/q.rank,0)/possible.length):null,
    absent:absent.length,incorrectPositive:absent.filter(q=>q.hits).length,
    p50:quantile(samples.map(q=>q.time),.5),p95:quantile(samples.map(q=>q.time),.95)}
}
try{
  result.initial=elapsed(()=>{
    db=new IndexWriter(file,source)
    const g=db.begin(old)
    build(g,old,0,n)
    db.publish(g,old)
  })
  result.bytes=fs.statSync(file).size
  result.peakBuildKiB=peak()
  const initial=db.inspect()[0].g
  const shadow=db.begin(next)
  const half=Math.floor(n/2)
  result.firstHalf=elapsed(()=>build(shadow,next,0,half))
  assert.equal(db.inspect().filter(x=>x.selected)[0].g,initial)
  db.close();db=null
  result.resume=elapsed(()=>{
    db=new IndexWriter(file,source)
    const current=db.inspect().find(x=>x.g===shadow)
    assert.equal(current.cursor,half)
    build(shadow,next,current.cursor,n)
  })
  result.switch=elapsed(()=>db.publish(shadow,next))
  assert.throws(()=>db.search('缓存',old))
  result.switchBack=elapsed(()=>db.publish(initial,old))
  result.bothBytes=fs.statSync(file).size
  assert.deepEqual(db.purge({discard:shadow}),[shadow])
  result.queries={}
  for(const mode of ['lexical','exact','hybrid','guarded']){
    db.close();db=null
    db=new IndexWriter(file,source)
    const search=q=>db.search(q,old,{mode,min:.75})
    const first=elapsed(()=>search(gold[2].query))
    let samples=[],lines=''
    for(const [i,{group,query,anchor}] of gold.entries()){
      let hits
      const time=elapsed(()=>{hits=search(query)})
      for(const h of hits)assert.equal(db.resolve(h,old).anchor,h.anchor)
      const rank=hits.findIndex(h=>h.anchor===anchor)+1
      samples.push({time,hits:hits.length,expected:!!anchor,rank,group})
      lines+=[mode,i,group,rank,hits.length,time,peak()].join(',')+'\n'
    }
    const groups={}
    for(const category of new Set(samples.map(q=>q.group)))groups[category]=stats(samples.filter(q=>q.group===category))
    result.queries[mode]={firstQueryMs:first,all:stats(samples),groups}
    console.log(mode,JSON.stringify(result.queries[mode].all))
    fs.appendFileSync(log,lines)
  }
  epoch='auth-2'
  result.revoke=elapsed(()=>assert.throws(()=>db.search('演示文稿',old)))
  db.close();db=null
  db=new IndexWriter(file,snapshot(rows.slice(1)))
  assert.throws(()=>db.search('演示文稿',old))
  result.purge=elapsed(()=>db.purge())
  result.fileAfterPurge=fs.statSync(file).size
  assert.deepEqual(db.inspect(),[])
  result.peakKiB=peak()
  result.end=new Date().toISOString()
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(result,null,2))
  console.log('Done',result.initial,result.peakKiB)
}finally{
  db?.close()
  assert.equal(fs.realpathSync(folder),folder)
  for(const filename of [file,file+'-journal']){
    if(fs.existsSync(filename)){assert.ok(fs.lstatSync(filename).isFile());fs.unlinkSync(filename)}
  }
  fs.rmdirSync(folder)
}
