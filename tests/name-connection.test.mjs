import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {WebSocketServer} from 'ws'
import {openName,endName} from '../src/companion-name.mjs'

// A local registration service only. No real invitations, keys or credentials.
async function start(t,mode){
  const server=createServer()
  const gateway=new WebSocketServer({noServer:true})
  let attempts=0
  server.on('upgrade',(req,socket,head)=>{
    attempts++
    if(mode==='reject')return socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n')
    if(mode==='drop'||mode==='reset-once'&&attempts===1)return socket.destroy()
    gateway.handleUpgrade(req,socket,head,s=>{if(mode==='close')s.close()})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const s={origin:'http://127.0.0.1:'+server.address().port,signer:{ticket:()=> 'fixture'},end:Date.now()+90000}
  const host={active:scope=>scope===s&&s.end>Date.now()}
  t.after(()=>{
    endName(s)
    for(const peer of gateway.clients)peer.terminate()
    gateway.close()
    server.close()
  })
  openName(host,s,'example-box','fixture')
  return {s,count:()=>attempts}
}
async function until(predicate){
  const limit=Date.now()+6500
  while(!predicate()){
    assert.ok(Date.now()<limit,'timeout waiting for local pairing state')
    await delay(15)
  }
}
test('one transient reset before registration can recover without restarting pairing',async t=>{
  const {s,count}=await start(t,'reset-once')
  const deadline=s.end
  await until(()=>s.name||s.nameError)
  assert.equal(s.name,'example-box')
  assert.equal(count(),2)
  assert.equal(s.end,deadline)
  assert.ok(!s.channel&&!s.confirmed&&!s.pin&&!s.nameRequest)
})
test('a second pre-registration drop leaves only QR and cannot keep dialing',async t=>{
  const {s,count}=await start(t,'drop')
  await until(()=>s.nameError)
  assert.equal(s.nameError,'unavailable')
  assert.equal(count(),2)
  assert.ok(!s.name&&!s.knock&&!s.nameTimer)
})
for(const mode of ['reject','close'])test('no registration retry after '+mode,async t=>{
  const {s,count}=await start(t,mode)
  await until(()=>s.nameError)
  assert.equal(count(),1)
  assert.ok(!s.name&&!s.knock&&!s.nameTimer)
})
test('cancel or QR admission invalidates a pending name retry',async t=>{
  const {s,count}=await start(t,'reset-once')
  await until(()=>s.nameTimer||s.nameError)
  assert.ok(s.nameTimer)
  endName(s)
  s.channel={}
  await delay(1300)
  assert.equal(count(),1)
  assert.ok(!s.name&&!s.knock&&!s.nameTimer)
})
