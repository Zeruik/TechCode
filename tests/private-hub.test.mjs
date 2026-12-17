import assert from 'node:assert/strict'
import {once} from 'node:events'
import test from 'node:test'
import WebSocket from 'ws'
import {openHub} from '../src/private-hub.mjs'
import {roomIdentity} from '../src/companion-identity.mjs'
import {privateRelay,validRelay} from '../src/link-wire.mjs'
import {endpoint} from '../companion/channel.mjs'

const origin='https://office.garden.ts.net'
test('the private route requires a supported, explicit TLS name and never accepts worker or IP lookalikes',()=>{
  for(const name of [origin,'https://tc-link.owned.example']){
    assert.equal(privateRelay(name),true)
    assert.equal(validRelay(name),true)
  }
  assert.equal(privateRelay('https://site.test.workers.dev'),false)
  assert.equal(validRelay('https://site.test.workers.dev'),true)
  for(const v of ['http://office.garden.ts.net','https://127.0.0.1','https://tc-link.ts.net',origin+'.example',origin+'/link',
    origin+':8443',origin+'@example.org','https://tc-link.test.local','https://tc-link.test.localhost','https://tc-link..site','https://tc-link.xn--foo.net'])
    assert.equal(validRelay(v),false,v)
})

async function fixture(t){
  const time=Date.now()
  const signer=roomIdentity()
  const id=signer.publicId
  const hub=await openHub({origin,publicId:id,port:0,now:()=>time})
  t.after(()=>{hub.close();signer.release()})
  const url='ws://127.0.0.1:'+hub.port
  const ticket=(role,delta=60000,at=origin)=>signer.ticket(at,id,role,time+delta)
  const dial=async(token,{path='/link',headers={}}={})=>{
    const ws=new WebSocket(url+path,token,{headers,handshakeTimeout:2000})
    ws.on('error',()=>{})
    await once(ws,'open')
    return ws
  }
  return {ticket,dial,id,hub,url}
}
test('the loopback hub admits one matching pair only, no plaintext or arbitrary signaling',async t=>{
  const {ticket,dial,id,hub,url}=await fixture(t)
  const host=ticket('host'),phone=ticket('phone')
  assert.equal((await fetch(url.replace(/^ws:/,'http:')+'/link')).status,404)
  for(const token of [phone,ticket('host',0),ticket('host',2*3600000),ticket('host',60000,'https://other.garden.ts.net'),host.slice(0,-3)+'xxx','host.bad']){
    await assert.rejects(dial(token),/403/)
  }
  for(const options of [{path:'/link?secret=1'},{headers:{Origin:'https://other.garden.ts.net'}},{headers:{Host:'other.garden.ts.net'}},{headers:{'X-Forwarded-Proto':'http'}}]){
    await assert.rejects(dial(host,options),/403/)
  }
  const a=await dial(host,{headers:{Host:new URL(origin).hostname,'X-Forwarded-Proto':'https'}})
  const b=await dial(phone,{headers:{Origin:origin+':443'}})
  await assert.rejects(dial(host),/403/)
  await assert.rejects(dial(phone),/403/)
  const left=endpoint(),right=endpoint()
  const pc=left.connect(right.pub,id,'host'),mobile=right.connect(left.pub,id,'phone')
  const message={id:'synthetic',value:'only in the envelope'}
  const delivered=once(a,'message')
  b.send(mobile.seal(message))
  const [raw]=await delivered
  assert.equal(raw.includes(message.value),false)
  assert.deepEqual(pc.open(raw),message)
  assert.throws(()=>pc.open(raw),/Stale/)
  const receipt=once(b,'message')
  a.send(pc.seal({seq:1}))
  assert.deepEqual(mobile.open((await receipt)[0]),{seq:1})
  const denied=once(b,'close')
  b.send('unsealed')
  await denied
  const rejoin=await dial(phone)
  const closed=once(rejoin,'close')
  hub.close()
  await closed
  await assert.rejects(dial(phone))
})
test('local relay cannot bind a user port or accept a shared network name',async()=>{
  const publicId=roomIdentity().publicId
  await assert.rejects(openHub({origin,publicId,port:12345}),/configuration/)
  await assert.rejects(openHub({origin:'https://demo.test.workers.dev',publicId,port:0}),/configuration/)
})
