import test from 'node:test'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import path from 'node:path'
import fs from 'node:fs'
import nacl from 'tweetnacl'
import WebSocket from 'ws'
import {bytes,endpoint} from '../companion/channel.mjs'
import {roomIdentity} from '../src/companion-identity.mjs'
import {sharedRelay,relayOrigin} from '../src/companion-host.mjs'
const directory=process.env.TECHCODE_RELAY_TEST_HOME
test('Temporary rooms use independent signing and box keys. A ticket is bound to the room, endpoint, role and expiry',()=>{
  const a=roomIdentity(),b=roomIdentity(),now=Date.now()+100000
  assert.equal(relayOrigin(sharedRelay),sharedRelay)
  assert.notEqual(a.publicId,b.publicId)
  const ticket=a.ticket(sharedRelay,a.publicId,'phone',now)
  const verify=(origin,room,role,until)=>nacl.sign.detached.verify(Buffer.from(origin+'/'+role+'.'+room+'.'+until),
    Buffer.from(ticket.split('.')[3],'base64url'),bytes(room))
  assert(verify(sharedRelay,a.publicId,'phone',now))
  assert(!verify(sharedRelay,b.publicId,'phone',now))
  assert(!verify('https://example.invalid',a.publicId,'phone',now))
  assert(!verify(sharedRelay,a.publicId,'host',now))
  assert(!verify(sharedRelay,a.publicId,'phone',now+1))
  assert.throws(()=>a.ticket(sharedRelay,b.publicId,'phone',now))
  a.release()
  assert.throws(()=>a.ticket(sharedRelay,a.publicId,'host',now))
})

test('Two computers and phones use one relay concurrently. Other sessions and expired or swapped tickets cannot replace a peer',
  {skip:!directory&&!process.env.TECHCODE_SHARED_LIVE,timeout:65000},async t=>{
  let origin=sharedRelay
  if(process.env.TECHCODE_SHARED_LIVE!=='1'){
    const req=createRequire(path.resolve(directory,'companion/package.json'))
    const {Miniflare}=req('miniflare')
    const mf=new Miniflare({modules:true,script:fs.readFileSync(path.resolve(directory,'companion/worker.mjs'),'utf8'),
      compatibilityDate:'2026-05-01',host:'127.0.0.1',durableObjects:{LINKS:{className:'Link',useSQLite:true}},
      ratelimits:{JOINS:{namespace_id:'29201',simple:{limit:48,period:60}},CAPACITY:{namespace_id:'29202',simple:{limit:480,period:60}}},
      bindings:{RELAY_MODE:'temporary-rooms'}})
    t.after(()=>mf.dispose())
    origin=(await mf.ready).origin
  }
  const url=origin.replace(/^http/,'ws')+'/link'
  async function open(ticket,code=101,headers={}){
    return new Promise((resolve,reject)=>{
      const s=new WebSocket(url,ticket,{handshakeTimeout:12000,headers})
      t.after(()=>{if(s.readyState===1)s.terminate()})
      s.on('error',e=>reject(Error('Socket handshake '+(e.code||'failed'))))
      s.on('unexpected-response',(_,r)=>{
        r.resume()
        if(r.statusCode===code)resolve()
        else reject(Error('HTTP '+r.statusCode+' expected '+code))
        s.terminate()
      })
      s.on('open',()=>code===101?resolve(s):reject(Error('unexpected admission')))
    })
  }
  const end=Date.now()+110000
  async function join(android=false){
    const signer=roomIdentity(),room=signer.publicId
    const host=await open(signer.ticket(origin,room,'host',end))
    const ticket=signer.ticket(origin,room,'phone',end)
    // React Native's Android WebSocket implementation sends the endpoint
    // Origin automatically. This does not grant access to any other origin.
    if(android){
      await open(ticket,403,{Origin:'https://unrelated.example'})
      await open(ticket,403,{Origin:origin,Cookie:'demo=blocked'})
      await open(signer.ticket(origin,room,'host',end),403,{Origin:origin})
    }
    const mobile=await open(ticket,101,android?{Origin:origin}:{})
    const a=endpoint(),b=endpoint()
    const desktop=a.connect(b.pub,room,'host'),phone=b.connect(a.pub,room,'phone')
    assert.equal(desktop.code,phone.code)
    return {host,mobile,signer,desktop,phone,room,ticket}
  }
  const [a,b]=await Promise.all([join(true),join()])
  async function round(x,v){
    const back=once(x.host,'message'),out=once(x.mobile,'message')
    x.mobile.send(x.phone.seal({command:v}))
    const [packet]=await back
    const value=x.desktop.open(packet)
    assert.deepEqual(value,{command:v})
    assert.throws(()=>x.desktop.open(packet))
    assert.throws(()=>(x===a?b:a).desktop.open(packet))
    x.host.send(x.desktop.seal({reply:v}))
    const [response]=await out
    assert.deepEqual(x.phone.open(response),{reply:v})
  }
  await Promise.all([round(a,'A-1'),round(b,'B-1')])
  await open(a.ticket.replace(a.room,b.room),403)
  await open(a.signer.ticket(origin,a.room,'phone',Date.now()-1000),403)
  await open(a.ticket,409)
  await Promise.all([round(a,'A-2'),round(b,'B-2')])
  const replaced=once(a.mobile,'close')
  const next=a.signer.ticket(origin,a.room,'phone',Date.now()+3600000)
  a.mobile=await open(next)
  await replaced
  await open(a.ticket,409)
  await open(next,409)
  await Promise.all([round(a,'A-rejoin'),round(b,'B-not-replaced')])
  const close=once(a.mobile,'close')
  a.host.close()
  await close
  await round(b,'B-3')
  await open(a.ticket,409)
  a.signer.release();b.signer.release()
})
