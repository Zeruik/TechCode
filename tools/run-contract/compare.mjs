// node tools/run-contract/compare.mjs [--baseline] [--rustc <absolute compiler path>]
// No compiler, downloader, shell, runtime plugin or model is required by the app.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {freemem} from 'node:os'
import {parseArgs} from 'node:util'
import {cases,phases,actions,reasons,reject} from './cases.mjs'
import {rustShadow} from './rust-shadow.mjs'
import {nextRunPhase,projectRun,replayRun,empty} from '../../src/run-projection.mjs'

const {values}=parseArgs({options:{baseline:{type:'boolean'},rustc:{type:'string'}}})
const sampleCount=31
const report={node:process.version,platform:process.platform,arch:process.arch,sampleCount}
function guard(){
  if(freemem()<1450*1024**2)throw Error('Paused because available memory is low.')
}
function measure(variants,expected,units){
  const names=Object.keys(variants),times=new Map(names.map(k=>[k,[]]))
  for(let round=-6;round<sampleCount;round++){
    guard()
    for(const name of round%2?[...names].reverse():names){
      const start=process.hrtime.bigint()
      const result=variants[name]()
      const elapsed=Number(process.hrtime.bigint()-start)
      assert.equal(result,expected)
      if(round>=0)times.get(name).push(elapsed/units)
    }
  }
  const out={}
  for(const [name,data] of times){
    data.sort((a,b)=>a-b)
    const p=q=>Math.round(data[Math.ceil(q*data.length)-1]*10)/10
    out[name]={p50:p(0.50),p95:p(0.95)}
  }
  return out
}

async function previousProjection(){
  // The optional historical benchmark loads only the reviewed, pinned pre-fix
  // module from this Git object store. Never run code from a user-supplied URL.
  const blob='68e9a21ee683a00d457a26a7a4321df2ceb0b705'
  const source=execFileSync('git',['cat-file','blob',blob],{
    env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'},maxBuffer:8192
  })
  assert.equal(createHash('sha256').update(source).digest('hex'),
    'ba5dc024d754f82027fe7091699af8c44b3a71df3e1ec4166be9d3c011dc559a')
  return import('data:text/javascript;base64,'+source.toString('base64'))
}
function project(impl,{phase,action,reason}){
  const initial={...empty('sample','run'),phase}
  const step=impl(initial,{task:'sample',run:'run',v:1,epoch:1,revision:0,seq:1,at:1,
    operation:'one',kind:action,reason})
  return step!==initial?step.phase:undefined
}
function tapeFor(pairs,persisted){
  const events=[]
  const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
  function add(kind,reason){
    const revision=events.length
    if(persisted)events.push({seq:revision+1,revision,epoch:1,operation:id(revision+2),kind,reason,at:1800000000000+revision})
    else events.push({kind,reason,seq:revision+1,epoch:1,revision,operation:'op'+revision,at:revision})
  }
  add('enqueue','queue')
  add('start','request')
  for(let n=0;n<pairs;n++){add('wait','review');add('resume','review')}
  add('verify','result')
  add('pass','verified')
  if(persisted){
    events.at(-1).evidence='a'.repeat(64)
    return JSON.parse(JSON.stringify({v:1,task:id(0),run:id(1),events,phase:'done',revision:events.length,epoch:1}))
  }
  return {v:1,task:'job',run:'run',events,epoch:1,revision:events.length,phase:'done'}
}

guard()
const previous=values.baseline?await previousProjection():null
const matrix=cases()
for(const row of matrix)assert.equal(project(projectRun,row),row.target)
report.decisions={matches:matrix.length,allowed:matrix.filter(x=>x.target).length}
if(previous){
  const mismatches=matrix.filter(x=>project(previous.projectRun,x)!==x.target)
  report.decisions.previousMismatches=mismatches.length
  report.decisions.previousUnexpectedSuccess=mismatches.filter(x=>project(previous.projectRun,x)==='done').length
}
report.replay=[]
for(const persisted of [false,true])for(const pairs of [2,64,512]){
  const tape=tapeFor(pairs,persisted)
  const expected=replayRun(tape)
  assert.equal(expected.phase,'done')
  if(previous)assert.deepEqual(previous.replayRun(tape),expected)
  const loops=Math.ceil(24576/tape.events.length)
  const replay=fn=>()=>{
    let total=0
    for(let at=0;at<loops;at++)total+=fn(tape).revision
    return total
  }
  const variants={current:replay(replayRun)}
  if(previous)variants.baseline=replay(previous.replayRun)
  report.replay.push({persisted,events:tape.events.length,nsPerTape:measure(variants,loops*expected.revision,loops)})
}

if(values.rustc){
  guard()
  const {decide,lookup,metadata}=rustShadow(values.rustc)
  report.shadow=metadata
  const codes=new Map()
  for(const {phase,action,reason,target} of matrix){
    assert.equal(lookup(phase,action,reason),target)
    if(target)codes.set(phases.indexOf(phase)*65536+actions.indexOf(action)*256+reasons.indexOf(reason),phases.indexOf(target))
  }
  // Exhaust only the three byte tags. This cannot prove journal, IPC or OS behavior.
  let allowed=0
  for(let p=0;p<256;p++){
    if(p%32===0)guard()
    for(let a=0;a<256;a++)for(let r=0;r<256;r++){
      const actual=decide(p,a,r)
      if(actual!==reject){
        assert.equal(actual,codes.get(p*65536+a*256+r))
        allowed++
      }
    }
  }
  assert.equal(allowed,codes.size)
  report.bytes={total:256**3,allowed}
  // Both variants take exactly the same strings and return a phase or undefined.
  // The bridge includes name→number and number→name translations on every call.
  const mix=matrix.filter((x,i)=>x.target||i%43===0)
  const iterations=1024
  const decideBatch=fn=>()=>{
    let total=0
    for(let n=0;n<iterations;n++)for(const {phase,action,reason} of mix){
      const next=fn(phase,action,reason)
      total+=next?.length??0
    }
    return total
  }
  const checksum=mix.reduce((s,x)=>s+(x.target?.length??0),0)*iterations
  report.nsPerDecision=measure({js:decideBatch(nextRunPhase),wasmBridge:decideBatch(lookup)},
    checksum,mix.length*iterations)
}
console.log(JSON.stringify(report,null,2))
