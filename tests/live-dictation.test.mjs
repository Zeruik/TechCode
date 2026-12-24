import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {dictation} from '../src/live-dictation.mjs'
import {joinDictation} from '../src/live-mic.mjs'
import {speechEvents} from '../src/voice-stream.win.mjs'

const line=(kind,text)=>kind+Buffer.from(text).toString('base64')
test('a changing hypothesis is a preview, each final is committed once and rejected audio is flagged',()=>{
  const src=speechEvents()
  src.push(line('H','第一'))
  src.push(line('H','第一句'))
  assert.deepEqual(src.take(),{segments:[],draft:'第一句',missed:false})
  src.push(line('F','第一句。'))
  src.push(line('U','第二句。'))
  src.push(line('R','?'))
  const {segments,draft,missed}=src.take()
  assert.equal(draft,'')
  assert.equal(missed,true)
  assert.deepEqual(segments.map(r=>r.review),[false,true])
  assert.equal(joinDictation('已有草稿。',segments),'已有草稿。第一句。第二句。')
  assert.equal(joinDictation('hello',[{text:'world'}]),'hello world')
  assert.equal(src.take().segments.length,0)
  assert.throws(()=>joinDictation('a'.repeat(63999),segments))
  assert.throws(()=>src.push('F???'))
  src.push(line('H','do not keep'))
  src.clear()
  assert.deepEqual(src.take(),{segments:[],draft:'',missed:false})
})

function stub(t,{ready=Promise.resolve(),finish=async()=>({draft:'',segments:[]})}={}){
  const pending=new Map(),holds=new Set(),signals=[],heard=[]
  const audio={pending,holds,microphone:id=>pending.get(id)?.kind==='start',cancel(id,token){
    const e=pending.get(id)
    if(!e||e.token!==token)return false
    pending.delete(id);e.ctl.abort();return true
  }}
  const token=randomUUID(),context={valid:true,same:()=>context.valid,language:'zh-CN'}
  const create=(language,signal)=>{
    signals.push(signal)
    return {ready,finish,push(data){heard.push(data.length);return 'heard'}}
  }
  t.after(()=>{for(const [id,e] of pending)audio.cancel(id,e.token)})
  const send=(kind,args={})=>dictation(audio,1,{token,kind,...args},context,create)
  return {heard,token,send,context,signals,audio,async start(){await send('start');await send('capture')}}
}
test('continuous capture survives many frames but will not reuse an old sequence or copy a buffer', async t=>{
  const f=stub(t)
  await f.start()
  for(let seq=0;seq<420;seq++){
    const data=new Uint8Array(3840).fill(3)
    assert.equal(await f.send('chunk',{seq,data}),'heard')
    assert.deepEqual(data,new Uint8Array(data.length))
  }
  const data=new Uint8Array([1,2])
  await assert.rejects(f.send('chunk',{seq:419,data}))
  assert.deepEqual(data,new Uint8Array(2))
  assert.equal(f.signals[0].aborted,true)
  assert.equal(f.heard.length,420)
  await assert.rejects(f.send('finish',{seq:420}))
})
test('late initialization and finalization cannot put text into a new project or microphone',async t=>{
  const begin=Promise.withResolvers(),f=stub(t,{ready:begin.promise})
  const opening=f.send('start')
  await f.send('cancel')
  begin.resolve()
  await assert.rejects(opening)
  const end=Promise.withResolvers(),g=stub(t,{finish:()=>end.promise})
  await g.start()
  const finishing=g.send('finish',{seq:0})
  await g.send('cancel')
  const next=randomUUID()
  await g.send('start',{token:next})
  end.resolve({segments:[{text:'old'}]})
  await assert.rejects(finishing)
  assert.equal(await g.send('cancel'),false)
  assert.equal(g.signals[1].aborted,false)
  assert.equal(await g.send('cancel',{token:next}),true)
})
test('source changes and loss of the window grant close the original stream; stale chunks cannot stop its successor',async t=>{
  for(const failure of ['context','held','truncated']){
    const f=stub(t)
    await f.start()
    for(const token of ['invalid',randomUUID()]){
      const data=new Uint8Array([7,9])
      await assert.rejects(f.send('chunk',{seq:0,data,token}))
      assert.deepEqual([...data],[0,0])
      assert.equal(f.signals[0].aborted,false)
    }
    if(failure==='context')f.context.valid=false
    if(failure==='held')f.audio.holds.add('new')
    await assert.rejects(f.send('chunk',{seq:0,data:new Uint8Array(failure==='truncated'?3:4)}))
    assert.equal(f.signals[0].aborted,true)
    assert.equal(f.heard.length,0)
  }
})

test('a background call cannot start and the warning distinguishes focus, session, lock and existing input',async t=>{
  const f=stub(t)
  const args={confirmed:true,conversation:randomUUID()}
  f.context.roomKey=randomUUID()
  f.context.focused=()=>false
  f.context.valid=false
  await assert.rejects(f.send('start',args),/请切回通话窗口/)
  assert.equal(f.signals.length,0)
  f.context.focused=()=>true
  await assert.rejects(f.send('start',args),/对话或模型/)
  f.context.valid=true
  f.audio.holds.add('locked')
  await assert.rejects(f.send('start',args),/授权已过期/)
  f.audio.holds.clear()
  assert.equal(f.signals.length,0)
  await f.send('start',args)
  await assert.rejects(f.send('start',{...args,token:randomUUID()}),/结束当前录音/)
  assert.equal(f.signals.length,1)
  assert(!f.signals[0].aborted)
})

test('a duplicate start cannot revoke the existing microphone with the same token',async t=>{
  const f=stub(t)
  await f.start()
  await assert.rejects(f.send('start'),/结束当前录音/)
  assert(!f.signals[0].aborted)
  assert.equal(await f.send('chunk',{seq:0,data:new Uint8Array([0,0])}),'heard')
  assert.equal(await f.send('cancel'),true)
})
