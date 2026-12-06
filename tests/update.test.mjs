import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {Updates,client,release} from '../src/update.mjs'

// Public Ed25519 signature and digest from the v1.4.0 release. No signing key.
const hash='4ae12861504decd92cf17df3fc6c555c40f04be05f516f7ff4aa0bac3ae6d2fa'
const sig='E68cWbMQ2WzjmaP9OPOHilY1y1hca/YHm5jjH7WH9U3h/JHoyi1/rcn2049zzkuG9DzWc32rxpHkNO+OBaVdAg=='
const name='TechCode-1.4.0-x64-Setup.exe'
const r={tag_name:'v1.4.0',assets:[{name,id:1,digest:'sha256:'+hash,size:137891153},{name:name+'.sig',id:2,size:89}]}
function transport(entries){
  const seen=[]
  const request=options=>{
    seen.push(options)
    const {redirect,body=[],code=200}=entries.shift()
    const req=new EventEmitter()
    const deliver=()=>{
      const res=new EventEmitter()
      res.statusCode=code
      req.emit('response',res)
      for(const text of body)res.emit('data',Buffer.from(text))
      res.emit('end');req.emit('close')
    }
    req.abort=()=>req.emit('close')
    req.end=()=>redirect?req.emit('redirect',302,'GET',redirect):deliver()
    req.followRedirect=deliver
    return req
  }
  return {request,seen}
}
function fixture(t,entries){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-updater-'))
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}))
  return new Updates(dir,'1.3.0',()=>{},transport(entries))
}
test('Anonymous transport only follows HTTPS asset redirects to approved GitHub hosts',async()=>{
  const net=transport([{redirect:'https://release-assets.githubusercontent.com/a',body:['ab','cd']}])
  const api=await client(net),counts=[]
  assert.equal(await api(90,4,(_,total)=>counts.push(total)),4)
  assert.deepEqual(counts,[2,4])
  const opts=net.seen[0]
  assert.equal(opts.url,'https://api.github.com/repos/Zeruik/TechCode/releases/assets/90')
  assert.equal(opts.credentials,'omit')
  assert(!opts.headers.Authorization)
  for(const redirect of ['http://objects.githubusercontent.com/a','https://example.org','https://user@objects.githubusercontent.com','https://objects.githubusercontent.com.evil.invalid']){
    await assert.rejects(async()=> (await client(transport([{redirect}])))(90,4),/地址/)
  }
  await assert.rejects(async()=> (await client(transport([{body:['abc','def']}])))(90,4),/超过/)
  await assert.rejects(async()=>api('../private'),/附件/)
})
test('Automatic checks require a signed stable version, respect opt-out and retry after downtime',async t=>{
  const meta={body:[JSON.stringify(r)]}
  const u=fixture(t,[meta,{body:['forged']},meta,{body:[sig]}])
  assert.equal(u.view().auto,true)
  await u.auto()
  assert.match(u.view().error,/签名/)
  assert(!u.view().available)
  await u.auto()
  assert.equal(u.net.seen.length,2)
  u.info.time-=7*3600000
  await u.auto()
  assert(u.view().available&&!u.view().ready)
  assert.equal(u.view().v,'1.4.0')
  assert.equal(u.net.seen.length,4)
  await u.auto()
  assert.equal(u.net.seen.length,4)
  u.setting(false)
  const restart=new Updates(u.dir,'1.3.0',()=>{},u.net)
  assert(!restart.view().auto)
  assert(restart.view().cached)
  assert.equal(restart.view().v,'1.4.0')
  const upgraded=new Updates(u.dir,'1.8.0',()=>{},transport([meta]))
  await assert.rejects(upgraded.check(),/同步/)
  assert(!upgraded.view().v&&!upgraded.view().available)
  await restart.auto()
  assert.equal(u.net.seen.length,4)
})
test('Partial or tampered installers never become ready and can be retried',async t=>{
  const check=[{body:[JSON.stringify(r)]},{body:[sig]}]
  const u=fixture(t,[...check,...check,{body:['truncated']}])
  await u.check()
  await assert.rejects(u.check(true),/校验/)
  assert(!u.view().busy&&!u.view().ready&&u.view().available)
  const folder=path.join(u.dir,'updates',hash)
  assert.deepEqual(fs.readdirSync(folder),[])
  const file=path.join(folder,name)
  fs.writeFileSync(file,'changed')
  u.ready={...release(r),sig,file,size:7}
  assert.throws(()=>u.installer(),/变更/)
  assert(!u.view().ready)
})
