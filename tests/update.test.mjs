import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {generateKeyPairSync,createHash,sign} from 'node:crypto'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {Updates,client,release,buildId,filename,payload} from '../src/update.mjs'
import {platforms,repo,manifest} from '../src/update-feed.mjs'
import {responseError} from '../src/update-network.mjs'

// Public Ed25519 signature and digest from the v1.4.0 release. No signing key.
const hash='4ae12861504decd92cf17df3fc6c555c40f04be05f516f7ff4aa0bac3ae6d2fa'
const sig='E68cWbMQ2WzjmaP9OPOHilY1y1hca/YHm5jjH7WH9U3h/JHoyi1/rcn2049zzkuG9DzWc32rxpHkNO+OBaVdAg=='
const name='TechCode-1.4.0-x64-Setup.exe'
const r={tag_name:'v1.4.0',assets:[{name,id:1,digest:'sha256:'+hash,size:137891153},{name:name+'.sig',id:2,size:89}]}
function transport(entries){
  const seen=[]
  const request=options=>{
    seen.push(options)
    const {redirect,body=[],code=200,headers={}}=entries.shift()
    const redirects=Array.isArray(redirect)?[...redirect]:redirect?[redirect]:[]
    const req=new EventEmitter()
    const deliver=()=>{
      if(redirects.length){req.emit('redirect',302,'GET',redirects.shift());return}
      const res=new EventEmitter()
      res.statusCode=code;res.headers=headers
      req.emit('response',res)
      for(const text of body)res.emit('data',Buffer.from(text))
      res.emit('end');req.emit('close')
    }
    req.abort=()=>req.emit('close')
    req.end=deliver
    req.followRedirect=deliver
    return req
  }
  return {request,seen}
}
function fixture(t,entries,opts={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-updater-'))
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}))
  return new Updates(dir,'1.3.0',()=>{},transport(entries),opts)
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
test('Legacy API reads signatures when the latest release has no manifest',async t=>{
  if(buildId!=='x64'){t.skip('archived Windows release');return}
  const meta={body:[JSON.stringify(r)]}
  const u=fixture(t,[{code:404},meta,{body:['forged']},{code:404},meta,{body:[sig]}])
  assert.equal(u.view().auto,true)
  await u.auto(true)
  assert.match(u.view().error,/签名/)
  assert(!u.view().available)
  await u.auto()
  assert.equal(u.net.seen.length,3)
  await u.check()
  assert.equal(u.view().source,'api')
  assert(u.view().available&&!u.view().ready)
  assert.equal(u.view().v,'1.4.0')
  assert.equal(u.net.seen.length,6)
  await u.auto()
  assert.equal(u.net.seen.length,6)
  u.setting(false)
  const restart=new Updates(u.dir,'1.3.0',()=>{},u.net)
  assert(!restart.view().auto)
  assert(restart.view().cached)
  assert.equal(restart.view().v,'1.4.0')
  const upgraded=new Updates(u.dir,'1.8.0',()=>{},transport([{code:404},meta]))
  await assert.rejects(upgraded.check(),/同步/)
  assert(!upgraded.view().v&&!upgraded.view().available)
  await restart.auto()
  assert.equal(u.net.seen.length,6)
})
test('Partial or tampered installers never become ready and can be retried',async t=>{
  if(buildId!=='x64'){t.skip('archived Windows release');return}
  const check=[{code:404},{body:[JSON.stringify(r)]},{body:[sig]}]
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

const signing=generateKeyPairSync('ed25519'),key=signing.publicKey.export({format:'der',type:'spki'}).toString('base64')
const bytes=Buffer.alloc(8*1024*1024,97),sha=createHash('sha256').update(bytes).digest('hex')
function makeFeed(v='1.9.0'){
  return {schema:1,repository:repo,version:v,artifacts:Object.fromEntries(platforms.map(id=>[id,{
    size:bytes.length,sha256:sha,signature:sign(null,payload(v,sha,id),signing.privateKey).toString('base64')}]))}
}
const feed=f=>({body:[JSON.stringify(f||makeFeed())]})
test('Only same-repository manifest redirects and release CDN hops are allowed',async()=>{
  const url='https://github.com/'+repo+'/releases/download/v1.9.0/TechCode.json'
  const cdn='https://release-assets.githubusercontent.com/a'
  const net=transport([{redirect:[url,cdn],body:['abcd']}])
  const api=await client(net)
  assert.equal((await api('manifest',4)).toString(),'abcd')
  assert.equal(net.seen[0].url,'https://github.com/'+repo+'/releases/latest/download/TechCode.json')
  for(const redirect of [url+'?next=https://example.com',url.replace(repo,'other/TechCode'),url.replace('TechCode.json','other.json'),[cdn,url]]){
    await assert.rejects(async()=> (await client(transport([{redirect}])))('manifest',4),/地址/)
  }
})
test('Only first startup of a local calendar day checks automatically, failures persist across restarts, manual checks are always available',async t=>{
  let clock=new Date(2026,1,5,23,59).getTime()
  const opts={now:()=>clock,key}
  const u=fixture(t,[{code:403},feed(),feed(),feed()],opts)
  await u.auto();assert.equal(u.net.seen.length,0)
  await u.auto(true);assert.match(u.info.error,/拒绝/);assert.equal(u.net.seen.length,1)
  let restart=new Updates(u.dir,u.version,()=>{},u.net,opts)
  await restart.auto(true);await restart.auto();assert.equal(u.net.seen.length,1)
  await restart.check();assert.equal(u.net.seen.length,2)
  clock=new Date(2026,1,6,0,1).getTime()
  await restart.auto(true);await restart.auto();assert.equal(u.net.seen.length,2)
  restart=new Updates(u.dir,u.version,()=>{},u.net,opts)
  await restart.auto(true);assert.equal(u.net.seen.length,3)
  restart.setting(false);const off=new Updates(u.dir,u.version,()=>{},u.net,opts)
  clock+=86400000;await off.auto(true);assert.equal(u.net.seen.length,3)
  await off.check();assert.equal(u.net.seen.length,4)
})
test('Rate limits use retry-after or reset and survive a restart; a normal access refusal does not start a cooldown',async t=>{
  const now=Date.now();let clock=now
  const opts={key,now:()=>clock},reset=Math.floor(now/1000)+660
  assert.equal(responseError(403,{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(reset)},'',now).retryAt,reset*1000)
  assert.equal(responseError(403,{'retry-after':new Date(reset*1000).toUTCString()},'',now).retryAt,reset*1000)
  assert.equal(responseError(403,{},'You have exceeded a secondary rate limit.',now).retryAt,now+60000)
  assert(!responseError(403,{},'Permission denied',now).retryAt)
  const u=fixture(t,[{code:429,headers:{'retry-after':'5'}},feed()],opts)
  await assert.rejects(u.check(),/限制/);const resume=u.view().retryAt
  const next=new Updates(u.dir,u.version,()=>{},u.net,opts)
  await assert.rejects(next.check(),/限制/);assert.equal(u.net.seen.length,1)
  clock=resume+1000;await next.check();assert(next.view().available&&!next.view().retryAt)
  const status=fixture(t,[{code:403,body:['access denied']},feed()],opts)
  await assert.rejects(status.check(),/拒绝/);await status.check()
})
test('A signed manifest binds all four targets, release version, exact shape and minimum size before any file download',async t=>{
  const f=makeFeed()
  for(const platform of platforms)assert.equal(manifest(f,platform,key).name,filename(f.version,platform))
  for(const change of [x=>x.version='1.9.1',x=>x.repository='other/repo',x=>x.artifacts.x64=x.artifacts['darwin-x64'],
    x=>x.artifacts.x64.size=5,x=>x.url='https://example.invalid',x=>x.artifacts.x64.url='https://other',
    x=>delete x.artifacts['linux-x64'],x=>x.artifacts.x64.sha256='0'.repeat(64)]){
    const bad=structuredClone(f);change(bad)
    assert.throws(()=>manifest(bad,buildId,key))
    const u=fixture(t,[feed(bad)],{key});u.configure({download:true,idle:true})
    // One feed request plus one releases-API fallback; neither yields an installer.
    await assert.rejects(u.check());assert.equal(u.net.seen.length,2);assert(!u.view().ready)
  }
  assert.throws(()=>release({...r,assets:[{...r.assets[0],size:64},r.assets[1]]},'x64'),/验证/)
})
test('A manifest missing a platform falls back to the per-target signed release',async t=>{
  if(buildId!=='x64'){t.skip('archived Windows release');return}
  const partial=makeFeed()
  for(const id of platforms)if(id!=='x64')delete partial.artifacts[id]
  const v='1.9.0',exe=filename(v,'x64'),sigText=sign(null,payload(v,sha,'x64'),signing.privateKey).toString('base64')
  const latest={tag_name:'v'+v,assets:[{name:exe,id:3,digest:'sha256:'+sha,size:bytes.length},{name:exe+'.sig',id:4,size:sigText.length}]}
  const u=fixture(t,[feed(partial),{body:[JSON.stringify(latest)]},{body:[sigText]}],{key})
  await u.check()
  assert.equal(u.view().source,'api')
  assert(u.view().available&&u.view().v===v&&!u.view().ready&&!u.view().errorKind)
})
test('Update failures expose an actionable kind for the interface',async t=>{
  const now=Date.now()
  const limited=fixture(t,[{code:429,headers:{'retry-after':'5'}}],{key,now:()=>now})
  await assert.rejects(limited.check(),/限制/)
  assert.equal(limited.view().errorKind,'limited')
  const bad=makeFeed()
  for(const id of platforms)bad.artifacts[id].sha256='0'.repeat(64)
  const broken=fixture(t,[feed(bad)],{key})
  await assert.rejects(broken.check())
  assert.equal(broken.view().errorKind,'signature')
})
test('Explicit auto-download streams byte counts and reuses only verified local content offline',async t=>{
  const u=fixture(t,[feed(),{body:[bytes.subarray(0,bytes.length/2),bytes.subarray(bytes.length/2)]}],{key})
  const events=[];u.send=e=>events.push(e.update)
  assert(!u.view().autoDownload&&!u.view().idleInstall)
  u.configure({download:true,idle:true});await u.auto(true)
  assert(u.view().ready&&u.info.autoDownload&&u.info.idleInstall);assert.equal(u.info.size,bytes.length)
  assert(events.some(e=>e.phase==='downloading'&&e.progress===50&&e.received===bytes.length/2))
  assert.equal(u.net.seen.length,2);assert(u.net.seen.every(s=>s.url.startsWith('https://github.com/'+repo+'/releases/')))
  const offline=new Updates(u.dir,u.version,()=>{},transport([]),{key})
  const file=offline.installer();assert(offline.view().ready&&offline.info.cached)
  await offline.check(true);assert.equal(offline.net.seen.length,0)
  offline.configure({download:false});assert(!offline.info.idleInstall)
  offline.configure({download:true,idle:true});offline.setting(false);assert(!offline.info.idleInstall&&!offline.info.autoDownload)
  fs.writeFileSync(file,Buffer.alloc(bytes.length,98))
  assert.throws(()=>offline.installer(),/变更/);assert(!offline.ready)
  const corrupt=new Updates(u.dir,u.version,()=>{},transport([]),{key})
  assert(!corrupt.ready)
})
