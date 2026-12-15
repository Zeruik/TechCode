import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clipPacer} from '../src/phone-clips.mjs'

test('a full 24 MiB clip leaves relay headroom for approvals and history in every rolling minute',async()=>{
  let at=0
  const times=[],waits=[]
  const take=clipPacer({clock:()=>at,delay:async ms=>{waits.push(ms);at+=ms}})
  for(let i=0;i<256;i++){
    assert.ok(await take(()=>true))
    times.push(at)
    at+=i%4===0?280:20
  }
  const peak=Math.max(...times.map(t=>times.filter(x=>x>=t&&x<=t+60000).length))
  assert.ok(peak*(128*1024+2048)<10*1024*1024)
  assert.ok(waits.length&&Math.max(...waits)<1300)
  assert.ok(times[21]<5000)
})
test('a revocation during pacing does not authorize a delayed read or queue another one',async()=>{
  let back,live=true
  const take=clipPacer({clock:()=>0,delay:()=>new Promise(r=>{back=r})})
  for(let i=0;i<22;i++)assert.equal(await take(()=>true),true)
  const waiting=take(()=>live)
  assert.equal(await take(()=>true),false)
  live=false;back()
  assert.equal(await waiting,false)
  assert.equal(await take(()=>live),false)
})
