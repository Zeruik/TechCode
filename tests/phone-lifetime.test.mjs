import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {setTimeout as sleep} from 'node:timers/promises'
import QRCode from 'qrcode'
import WebSocket from 'ws'
import {CompanionHost} from '../src/companion-host.mjs'
import {peerInfo,validRelay} from '../src/link-wire.mjs'
import {endpoint,random} from '../companion/channel.mjs'

const minute=60000
test('dedicated relay accepts the same host lengths and default TLS port as a native invitation',()=>{
  assert.ok(validRelay('https://'+('a'.repeat(63))+'.example.workers.dev'))
  for(const bad of ['https://'+('a'.repeat(64))+'.example.workers.dev','http://name.example.workers.dev',
    'https://-name.example.workers.dev','https://a.b.workers.dev:8043','https://a.b.workers.dev/link',
    'https://a.b.workers.dev?x','https://test@a.b.workers.dev','https://a.b.workers.dev\n'])assert.ok(!validRelay(bad))
  assert.equal(peerInfo(undefined,null),null)
  assert.deepEqual(peerInfo({wire:1,app:'3.0.0',permissions:'full'}),{wire:1,app:'3.0.0'})
  assert.throws(()=>peerInfo(undefined,{wire:1,app:'3.0.0'}))
  for(const bad of [{wire:2,app:'3.0.0'},{wire:1,app:'3.0.0\nEXTRA'},[],null])assert.throws(()=>peerInfo(bad))
})
const relayDir=process.env.TECHCODE_RELAY_TEST_HOME
const req=createRequire(relayDir?path.resolve(relayDir,'companion/package.json'):import.meta.url)
let runtime
if(relayDir)runtime=req.resolve('miniflare')
const runtimeTest={skip:runtime?false:'Optional relay integration requires TECHCODE_RELAY_TEST_HOME',timeout:30000}

function desktop(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'phone-renew-'))
  const project=path.join(fs.realpathSync(dir),'project')
  fs.mkdirSync(project)
  const store={prefs:{project,projects:[project]},ledger:{id:'test',close(){}}}
  const host=new CompanionHost({store,testing:true,data:dir,jobs:{entries:new Map()},
    models:{connections:()=>[],authorize:()=>[]},
    storage:{isEncryptionAvailable:()=>true,encryptString:x=>Buffer.from(x),decryptString:b=>b.toString()}})
  t.after(()=>{host.close();fs.rmSync(dir,{recursive:true,force:true})})
  return {host,project}
}

test('A native QR is valid for two minutes only, even before the timeout gets CPU time',async t=>{
  const {host,project}=desktop(t)
  const now=Date.now(),origin='https://test.example.workers.dev'
  t.mock.method(Date,'now',()=>now)
  t.mock.method(host,'connect',s=>{s.state='scan'})
  const draw=t.mock.method(QRCode,'toString')
  const state=await host.pair({project,origin})
  const qr=draw.mock.calls[0].arguments[0]
  assert.equal(state.expires,now+2*minute)
  assert.match(qr,/^techcode:\/\/pair\/test\.example\.workers\.dev\/#phone\.[a-f0-9]{64}\.\d{13}\.[\w-]{86}\.[a-f0-9]{64}$/)
  assert.equal(qr.split('#')[1],host.identity().ticket(origin,host.session.room,'phone',state.expires)+'.'+host.session.key.pub)
  host.session.state='pending'
  host.session.channel={code:'123456'}
  Date.now.mock.mockImplementation(()=>state.expires)
  assert.throws(()=>host.confirm('123456'))
  assert.equal(host.status().state,'off')
  assert.equal(host.session,null)
})

test('A lock while rendering a QR cannot restart the link',async t=>{
  const {host,project}=desktop(t)
  const connect=t.mock.method(host,'connect',()=>{})
  const waiting=host.pair({project,origin:'https://test.example.workers.dev'})
  host.stop()
  assert.equal((await waiting).state,'off')
  assert.equal(connect.mock.callCount(),0)
})

test('A confirmed phone can renew beyond eight hours, but not after revocation',async t=>{
  const {host,project}=desktop(t)
  const origin='https://test.example.workers.dev',now=Date.now()
  t.mock.method(Date,'now',()=>now)
  t.mock.method(host,'connect',()=>{})
  const replies=[]
  t.mock.method(host,'send',(_,response)=>replies.push(response))
  await host.pair({project,origin})
  const s=host.session
  const challenge=random()
  Object.assign(s,{state:'pending',channel:{code:'123456'},device:'verified',supportsProof:true,challenge})
  host.handshake(s)
  assert.deepEqual(replies.pop(),{paired:false,pairVersion:1,challenge})
  const pending=host.confirm(s.channel.code)
  assert.equal(pending.state,'proof')
  assert.equal(pending.expires,now+5*minute)
  const {proof:attempt}=replies.pop()
  assert.equal(attempt.attemptsLeft,5)
  host.verifyPhone(s,{code:pending.verificationCode,challenge,proofId:attempt.id})
  const state=host.status()
  assert.equal(state.expires,null)
  assert.equal(state.ticket,undefined)
  const proof=time=>({paired:true,pairVersion:1,challenge,ticket:host.identity().ticket(origin,s.room,'phone',time+60*minute)})
  assert.deepEqual(replies.pop(),proof(now))
  for(const minutes of [29,30,60,480,720]){
    Date.now.mock.mockImplementation(()=>now+minutes*minute)
    host.handshake(s)
    assert.deepEqual(replies.pop(),proof(minutes===29?now:Date.now()))
    assert(host.active(s))
  }
  host.stop()
  host.handshake(s)
  assert.equal(replies.length,0)
  assert.equal(host.active(s),false)
  assert.throws(()=>s.port.handle({op:'device.status',device:s.device,v:1}))
})

async function relay(t,host){
  const {Miniflare}=req(runtime)
  const mf=new Miniflare({modules:true,script:fs.readFileSync(path.resolve(relayDir,'companion/worker.mjs'),'utf8'),
    compatibilityDate:'2026-05-01',host:'127.0.0.1',durableObjects:{LINKS:{className:'Link',useSQLite:true}},
    bindings:{HOST_PUBLIC_ID:host.identity().publicId}})
  t.after(()=>mf.dispose())
  const origin=(await mf.ready).origin
  const upgrade=async(ticket,headers={})=>(await mf.dispatchFetch(origin+'/link',{headers:{
    Upgrade:'websocket','Sec-WebSocket-Protocol':ticket,...headers}})).status
  async function open(ticket,options){
    const ws=new WebSocket(origin.replace('http:','ws:')+'/link',ticket,options)
    t.after(()=>{if(ws.readyState===1)ws.terminate()})
    await once(ws,'open')
    return ws
  }
  return {mf,origin,upgrade,open}
}

test('Native workerd link serves no pages, rejects unsigned, expired and cross-origin requests and accepts legacy admission',runtimeTest,async t=>{
  const {host}=desktop(t)
  const {mf,origin,upgrade,open}=await relay(t,host)
  for(const route of ['/','/sw.js','/app.webmanifest','/client.js','/notice','/icon.png']){
    const response=await mf.dispatchFetch(origin+route)
    assert.equal(response.status,404)
    assert.equal(await response.text(),'')
  }
  const room=random(),sign=(role,end)=>host.identity().ticket(origin,room,role,end)
  const legacy=sign('host',Date.now()+482*minute)
  assert.equal(await upgrade(sign('phone',Date.now()-1)),403)
  assert.equal(await upgrade(sign('phone',Date.now()+600*minute)),403)
  assert.equal(await upgrade(legacy.replace(room,random())),403)
  assert.equal(await upgrade(legacy,{Origin:origin}),403)
  const pc=await open(legacy)
  const phone=sign('phone',Date.now()+482*minute)
  for(const Origin of ['null',origin+'.elsewhere','https://unrelated.example'])
    assert.equal(await upgrade(phone,{Origin}),403)
  const peer=await open(phone,{origin})
  assert.equal(await upgrade(phone),409)
  const closed=once(peer,'close')
  pc.close()
  assert.equal((await closed)[0],4000)
  assert.equal(await upgrade(phone),409)
})

test('version exchange stays encrypted and incompatible peers get no confirmation or grant',runtimeTest,async t=>{
  const {host,project}=desktop(t)
  host.appVersion='3.0.0'
  const {origin,open}=await relay(t,host)
  await host.pair({project,origin})
  const s=host.session
  await once(s.socket,'open')
  const mobile=endpoint().connect(s.key.pub,s.room,'phone')
  const phone=await open(host.identity().ticket(origin,s.room,'phone',Date.now()+minute))
  const hello=async link=>{
    const response=once(phone,'message')
    phone.send(mobile.seal({op:'hello',pairVersion:1,challenge:random(),link}))
    const [packet]=await response
    assert.equal(packet.includes('3.0.0'),false)
    return mobile.open(packet)
  }
  const result=await hello({wire:1,app:'3.0.1'})
  assert.equal(result.paired,false)
  assert.deepEqual(result.link,{wire:1,app:'3.0.0'})
  assert.equal(host.status().peerInfo,undefined)
  assert.deepEqual(await hello({wire:2,app:'3.0.1'}),{revoked:true,reason:'linkVersion'})
  assert.equal(host.session,null)
  assert.equal(host.status().issue,'linkVersion')
})

test('Actual WebSockets survive admission expiry, refresh both tickets, reconnect and cannot rejoin after desktop exit',runtimeTest,async t=>{
  const {host,project}=desktop(t)
  const {origin,open,upgrade}=await relay(t,host)
  await host.pair({project,origin})
  const s=host.session,initialHost=s.socket
  await once(initialHost,'open')
  const mobile=endpoint().connect(s.key.pub,s.room,'phone')
  const short=host.identity().ticket(origin,s.room,'phone',Date.now()+1500)
  let phone=await open(short)
  const read=async()=>mobile.open((await once(phone,'message'))[0])
  const challenge=random()
  const hello=()=>{const r=read();phone.send(mobile.seal({op:'hello',pairVersion:1,challenge}));return r}
  assert.deepEqual(await hello(),{paired:false,pairVersion:1,challenge})
  const proof=read()
  const screen=host.confirm(mobile.code)
  const proofId=(await proof).proof.id
  const initial=read()
  phone.send(mobile.seal({op:'pair.verify',proofId,challenge,code:screen.verificationCode}))
  const {ticket,paired}=await initial
  assert.equal(paired,true)
  assert.match(ticket,/^phone\./)
  await sleep(1550)
  assert.equal(await upgrade(short),403)
  assert.deepEqual(await hello(),{paired:true,ticket,pairVersion:1,challenge})
  s.renewAt=Date.now()-1
  const renewed=await hello()
  assert.notEqual(renewed.ticket,ticket)
  const dropped=once(phone,'close')
  const stops=[]
  s.windowPeer='qa-peer'
  host.computer={link:{windowPeer:s.windowPeer},stop(cancel){stops.push(cancel);this.link=null}}
  initialHost.terminate()
  await dropped
  for(let i=0;i<100&&s.socket===initialHost;i++)await sleep(50)
  assert.notEqual(s.socket,initialHost)
  assert.deepEqual(stops,[true])
  assert.equal(s.windowPeer,undefined)
  if(s.socket.readyState===0)await once(s.socket,'open')
  assert.notEqual(s.socket.protocol,initialHost.protocol)
  phone=await open(renewed.ticket)
  assert.deepEqual(await hello(),renewed)
  assert.equal(s.windowPeer,undefined)
  assert.equal(host.computer.link,null)
  s.windowPeer='qa-reconnected'
  host.computer.link={windowPeer:s.windowPeer}
  s.seen=Date.now()-16000
  assert.deepEqual(await hello(),renewed)
  assert.deepEqual(stops,[true,true])
  assert.equal(s.windowPeer,undefined)
  const stopped=once(phone,'close')
  host.close()
  await stopped
  assert.equal(await upgrade(renewed.ticket),409)
  assert.equal(host.session,null)
})

test('stale mobile transport can reconnect after packet loss without replacing a responsive phone',runtimeTest,async t=>{
  const {host}=desktop(t)
  const {origin,open,upgrade}=await relay(t,host)
  const room=random(),expiry=Date.now()+2*minute
  const issue=(role,until)=>host.identity().ticket(origin,room,role,until)
  const pc=await open(issue('host',expiry))
  const phone=issue('phone',expiry)
  const peer=await open(phone)
  const echo=async socket=>{
    const message=once(pc,'message')
    socket.send(new Uint8Array(88))
    assert.equal((await message)[0].byteLength,88)
  }
  await echo(peer)
  assert.equal(await upgrade(phone),409)
  await sleep(17000)
  assert.equal(await upgrade(issue('phone',expiry-1000)),409)
  const closed=once(peer,'close')
  const next=await open(phone)
  assert.equal((await closed)[0],4001)
  await echo(next)
  assert.equal(await upgrade(phone),409)
})

test('suspending the phone invalidates only its own desktop control, including an open picker',()=>{
  const stopped=[]
  const host=Object.create(CompanionHost.prototype)
  host.jobs={entries:new Map()}
  host.computer={link:{windowPeer:'first'},stop(cancel){stopped.push(cancel);this.link=null}}
  const fresh=()=>({ports:new Map(),confirmed:true,leaseUntil:Date.now()+minute,windowPeer:'first',device:'sample',state:'online'})
  host.session=fresh()
  host.pause('lock')
  assert.deepEqual(stopped,[true])
  assert.ok(!host.session.windowPeer)
  for(const other of [undefined,'second']){
    host.session=fresh()
    host.computer.link={windowPeer:other}
    host.pause('lock')
    assert.equal(host.computer.link.windowPeer,other)
    assert.ok(!host.session.windowPeer)
  }
  assert.deepEqual(stopped,[true])
})
