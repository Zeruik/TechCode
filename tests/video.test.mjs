import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {randomUUID,createHash} from 'node:crypto'
import {TaskLedger} from '../src/task-ledger.mjs'
import {TaskPort} from '../src/task-port.mjs'
import {checkMedia,attachmentBlocks,clipBytes} from '../src/attachments.mjs'
import {PhoneUploads,largeChunk} from '../src/mobile-attachments.mjs'
import {Store} from '../src/store.mjs'
import {finishFixture} from './fixture-finished.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function movie(size=160000){
  const bytes=Buffer.alloc(size,23)
  bytes.write('\0\0\0\x18ftypisom')
  return bytes
}
function setup(t){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'tc-clip-')),root=path.join(home,'Project')
  fs.mkdirSync(root)
  const store=new Store(path.join(home,'data'),root)
  const ledger=new TaskLedger(path.join(home,'db.sqlite'))
  store.select('local','test-model')
  const bytes=movie()
  const chat=store.begin('movie',[],{mediaInput:[{name:'夜色.mp4',raw:bytes.toString('base64')}]})
  const turn=chat.turns[0],m=turn.media[0]
  finishFixture(turn)
  store.save(chat)
  const port=new TaskPort({store,jobs:{get:()=>null},ledger,root,device:'tester',control:true,valid:()=>true})
  t.after(()=>{ledger.close();store.ledger?.close();fs.rmSync(home,{recursive:true,force:true})})
  const base={device:'tester',v:1,project:port.project,thread:chat.id,turn:turn.id}
  const call=(op,x)=>port.handle({...base,op,...x})
  const info=()=>call('thread.history').items[0].attachments[0].video
  const local={chat:chat.id,turn:turn.id,id:m.id}
  const grant=allow=>port.clips.share(port,{...local,key:port.clips.share(port,local).key,allow})
  const read=(meta,index=0,extra={})=>Buffer.from(call('video.read',{token:meta.token,item:m.id,index,sha256:m.sha256,...extra}).chunk,'base64')
  return {turn,m,store,chat,info,grant,read,bytes,port,call}
}
test('a downgrade expires clip reads and stale controls until a new host grant',t=>{
  const {info,read,grant,bytes,port,chat,turn,m}=setup(t)
  grant(true)
  const before=info(),request={chat:chat.id,turn:turn.id,id:m.id}
  const {key}=port.clips.share(port,request)
  port.clips.forget(randomUUID())
  assert.equal(info().token,before.token)
  port.clips.forget(chat.id)
  assert.equal(info(),null)
  assert.throws(()=>read(before))
  assert.throws(()=>port.clips.share(port,{...request,key,allow:true}))
  grant(true)
  assert.notEqual(info().token,before.token)
  assert.deepEqual(read(info()),bytes.subarray(0,before.chunkBytes))
})
test('Only a desktop opt-in grants a single clip, even when two chats have the same source',t=>{
  const {info,read,grant,bytes,port,call,chat,store}=setup(t)
  assert.equal(info(),null)
  assert.throws(()=>call('video.share',{allow:true}))
  grant(true)
  const meta=info()
  assert.equal(meta.sha256,hash(bytes))
  store.branch(chat.id,chat.turns[0].id)
  assert.equal(call('thread.history',{thread:store.prefs.chat}).items[0].attachments[0].video,null)
  assert.deepEqual(Buffer.concat([read(meta),read(meta,1)]),bytes)
  assert.deepEqual(read(meta,1),read(meta,1))
  for(const change of [{thread:randomUUID()},{item:randomUUID()},{turn:randomUUID()},{token:'other'},{sha256:'wrong'},
    {project:'else'},{device:'else'},{index:2},{index:-1},{index:0.5}])assert.throws(()=>read(meta,0,change))
  grant(false)
  assert.equal(info(),null)
  assert.throws(()=>read(meta))
  grant(true)
  assert.throws(()=>read(meta))
  const live=info()
  port.valid=()=>false
  assert.throws(()=>read(live))
  assert.equal(store.get(chat.id).turns[0].media[0].sha256,hash(bytes))
})
test('A same-length replacement never crosses as authorized bytes, even between chunks',t=>{
  const {info,read,grant,bytes,m,store,chat}=setup(t)
  const name=store.mediaFile(chat.id,m)
  grant(true)
  const meta=info(),other=Buffer.from(bytes)
  other[other.length-1]++
  fs.writeFileSync(name,other)
  assert.throws(()=>read(meta,0))
  fs.writeFileSync(name,bytes)
  assert(read(meta,0))
  fs.writeFileSync(name,other)
  assert.throws(()=>read(meta,1))
})
test('The phone can reopen its own validated video without a broad grant, never an unrelated one',t=>{
  const {info,read,bytes,turn,store,chat,grant,call}=setup(t)
  turn.companion='tester'
  store.save(chat)
  const meta=info()
  assert.deepEqual(read(meta),bytes.subarray(0,meta.chunkBytes))
  store.branch(chat.id,turn.id)
  assert.equal(call('thread.history',{thread:store.prefs.chat}).items[0].attachments[0].video,null)
  grant(false)
  assert.equal(info(),null)
  turn.companion='other'
  store.save(chat)
  assert.throws(()=>read(meta))
})
test('revoking access does not prevent an explicit new upload in the same chat',t=>{
  const {port,chat,turn,m}=setup(t)
  turn.companion='tester'
  assert.ok(port.clips.describe(port,chat,turn,m))
  port.clips.forget(chat.id,chat)
  assert.equal(port.clips.describe(port,chat,turn,m),null)
  assert.ok(port.clips.describe(port,chat,{...turn,id:randomUUID()},{...m,id:randomUUID()}))
})
test('Phone video requires matching type, byte count and digest, receipts replay without executing a turn',async()=>{
  const data=movie(largeChunk), raw=data.toString('base64')
  const phone=new PhoneUploads(),base={id:randomUUID(),name:'clip.mp4',kind:'video',bytes:data.length,sha256:hash(data)}
  const add=(i,props={})=>phone.add({...base,index:i,chunk:raw.slice(i*16384,(i+1)*16384),...props})
  await assert.rejects(add(0,{bytes:clipBytes+1}))
  await assert.rejects(add(0,{name:'note.bin'}))
  const finish=async props=>{
    let r
    for(let i=0;i<raw.length/16384;i++)r=await add(i,props)
    return r
  }
  assert((await finish({sha256:'0'.repeat(64)})).issue)
  const r=await finish({})
  assert.equal(r.sha256,base.sha256)
  assert.deepEqual(await add(r.next-1),r)
  assert.throws(()=>phone.take({...base,upload:'wrong'}))
  const media=phone.take({...base,upload:r.upload})
  assert.equal(media[0].raw,raw)
  assert(!JSON.stringify(attachmentBlocks(media)).includes(raw.slice(-64)))
  assert.throws(()=>phone.take({...base,upload:r.upload}))
  phone.clear()
  for(let index=0;index<2;index++){
    const fast=await phone.add({...base,index,big:true,chunk:raw.slice(index*largeChunk,(index+1)*largeChunk)})
    assert.equal(fast.next,index+1)
    if(index===1)assert.equal(fast.sha256,base.sha256)
  }
  phone.clear()
  assert.throws(()=>checkMedia([{name:'file.mp4',raw:'a'.repeat(clipBytes/3*4+4)}]))
})

test('an outstanding phone video dialog cannot revive a grant after explicit withdrawal',t=>{
  const {port,turn,m,chat,info,grant}=setup(t)
  const target={chat:chat.id,turn:turn.id,id:m.id}
  const pending=port.clips.share(port,target)
  grant(true)
  const first=info()
  grant(false)
  assert.equal(info(),null)
  assert.throws(()=>port.clips.share(port,{...target,key:pending.key,allow:true}))
  assert.equal(info(),null)
  grant(true)
  assert.notEqual(info().token,first.token)
})
test('archived video is unavailable even with a prior grant',t=>{
  const {chat,store,info,read,grant}=setup(t)
  grant(true)
  const meta=info()
  chat.archived=Date.now()
  store.save(chat)
  assert.equal(info(),null)
  assert.throws(()=>read(meta))
})
test('video export confirmation returns a bounded receipt without bytes and rechecks unseen changes',t=>{
  const {info,grant,store,m,chat,turn,call,bytes,read}=setup(t)
  grant(true)
  const meta=info(),body={item:m.id,index:0,token:meta.token,sha256:m.sha256,checkOnly:true}
  assert(read(meta))
  const receipt=call('video.read',body)
  assert(!receipt.chunk)
  assert.deepEqual(receipt,{id:m.id,bytes:m.size,verified:true,token:meta.token,sha256:m.sha256})
  const file=store.mediaFile(chat.id,m),other=Buffer.from(bytes)
  other[other.length-1]^=1
  fs.writeFileSync(file,other)
  assert.throws(()=>read(meta))
  assert.throws(()=>call('video.read',body))
  fs.writeFileSync(file,bytes)
  assert(call('video.read',body).verified)
  grant(false)
  assert.throws(()=>call('video.read',body))
})

test('an optional current-frame poster is requested separately and cannot outlive a clip grant',t=>{
  const {port,call,chat,turn,m,info,grant,read,bytes}=setup(t)
  const target={chat:chat.id,turn:turn.id,id:m.id}
  const thumbnail='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const share=poster=>port.clips.share(port,{...target,poster,key:port.clips.share(port,target).key,allow:true})
  for(const bad of [null,'file:///test',thumbnail.repeat(1000),thumbnail.slice(0,21)+'YYs'+thumbnail.slice(24)]){
    share(bad)
    assert.equal(info().poster,undefined)
    assert.deepEqual(read(info()),bytes.subarray(0,98304))
  }
  share(thumbnail)
  const meta=info()
  assert.equal(meta.poster,true)
  assert.ok(!JSON.stringify(call('thread.history')).includes(thumbnail))
  const args={token:meta.token,item:m.id,index:0,sha256:m.sha256,posterOnly:true}
  const reply=call('video.read',args)
  assert.equal(reply.poster,thumbnail)
  assert.equal(reply.chunk,undefined)
  for(const change of [{checkOnly:true},{index:1},{sha256:'0'.repeat(64)}])assert.throws(()=>call('video.read',{...args,...change}))
  grant(false)
  assert.equal(port.clips.posters.size,0)
  assert.throws(()=>call('video.read',args))
  share(thumbnail)
  port.retire(chat.id,chat)
  assert.equal(port.clips.posters.size,0)
  assert.throws(()=>call('video.read',args))
})
