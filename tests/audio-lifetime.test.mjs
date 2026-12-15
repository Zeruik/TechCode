import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {AudioService} from '../src/voice.mjs'
import {wave} from '../src/audio.mjs'

function fixture(delay=false){
  let deliver,started
  const pending=new Promise(r=>started=r)
  const hits=[]
  const vault={key:()=>['sk','a'.repeat(32)].join('-'),status:()=>({deepseek:true})}
  const svc=new AudioService(vault,async(_url,options)=>{
    hits.push(options.signal)
    if(delay)await new Promise(resolve=>{deliver=resolve;started()})
    return Response.json({text:'isolated study'})
  })
  const cfg={asr:'deepseek',tts:'deepseek'}
  const act=(kind,token='red',id=4)=>svc.handle(id,kind,{provider:'deepseek',token,data:wave(new Uint8Array(8000),16000)},cfg)
  return {svc,act,pending,deliver:()=>deliver(),hits}
}
test('a late provider reply after cancel never becomes a successful transcript',async()=>{
  const {svc,act,pending,deliver,hits}=fixture(true)
  await act('start')
  const response=act('asr')
  await pending
  svc.cancel(4)
  assert.ok(hits[0].aborted)
  deliver()
  await assert.rejects(response)
  assert.equal(svc.pending.size,0)
})
test('a stale recorder cannot spend a newer capture or cancel it in the same WebContents',async()=>{
  const {svc,act,hits}=fixture()
  await act('start')
  await act('start','blue')
  await assert.rejects(act('asr'))
  await act('cancel')
  assert.equal(hits.length,0)
  assert.equal(svc.microphone(4),true)
  assert.equal(await act('asr','blue'),'isolated study')
  assert.equal(hits.length,1)
  await assert.rejects(act('asr','blue'))
})
test('a cancel in quick chat does not end main capture; late cancel cannot silence the next utterance',async()=>{
  const {svc,act}=fixture()
  await act('start','red',5)
  await act('start','blue',4)
  await act('cancel','red',5)
  assert.equal(svc.microphone(5),false)
  await act('cancel','red',4)
  assert.equal(svc.microphone(4),true)
  await act('cancel','blue',4)
  assert.equal(svc.microphone(4),false)
})
import {VoiceFocus,watchTracks,stopTracks} from '../src/voice-focus.mjs'

test('lock and sleep revoke both windows; waking while locked is not a grant',async()=>{
  const {svc,act,hits}=fixture()
  let quiet=0
  const events=new EventEmitter()
  const off=svc.watchPower(events,()=>quiet++)
  await act('start','a',4)
  await act('start','b',5)
  events.emit('lock-screen');events.emit('suspend');events.emit('resume')
  assert.equal(quiet,2)
  assert.equal(svc.pending.size,0)
  for(const id of [4,5]){
    assert.equal(svc.microphone(id),false)
    await assert.rejects(act('start','new',id))
  }
  events.emit('unlock-screen')
  await assert.rejects(act('asr','b',5))
  assert.equal(hits.length,0)
  await act('start','fresh',5)
  assert.equal(await act('asr','fresh',5),'isolated study')
  off()
  assert.equal(events.listenerCount('suspend'),0)
})
test('initially locked and inverse event order both keep microphone off until a fresh request',async()=>{
  const {svc,act}=fixture()
  const events=Object.assign(new EventEmitter(),{getSystemIdleState:()=> 'locked'})
  svc.watchPower(events,()=>{})
  await assert.rejects(act('start'))
  events.emit('suspend');events.emit('unlock-screen')
  await assert.rejects(act('start'))
  events.emit('resume')
  assert.equal(svc.microphone(4),false)
  await act('start')
  svc.forget('deepseek')
  assert.equal(svc.microphone(4),false)
  await assert.rejects(act('asr'))
})
test('power transition during network wait never sends the late result back to a renderer',async()=>{
  const {svc,act,hits,pending,deliver}=fixture(true)
  const events=new EventEmitter()
  svc.watchPower(events,()=>{})
  await act('start')
  const result=act('asr')
  await pending
  events.emit('suspend');events.emit('resume')
  await act('start','another')
  deliver()
  await assert.rejects(result)
  assert.ok(hits[0].aborted)
  assert.equal(svc.microphone(4),true)
})
test('a renderer has one cancellation subscription; hide and freeze stop and never resume output',()=>{
  const focus=new VoiceFocus(), doc=new EventTarget(), win=new EventTarget()
  let notify
  const bridge={listen:fn=>{notify=fn;return ()=>{notify=null}}}
  const off=focus.watch(bridge,doc,win)
  let count=0
  const stop=()=>++count
  const release=focus.enter(stop)
  focus.enter(stop)
  assert.equal(release(),false)
  assert.equal(count,1)
  doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'))
  doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(count,2)
  focus.enter(stop);notify({type:'quiet'});notify({type:'quiet'})
  focus.enter(stop);doc.dispatchEvent(new Event('freeze'))
  focus.enter(stop);win.dispatchEvent(new Event('pagehide'))
  focus.enter(stop);notify({type:'collapse'})
  assert.equal(count,6)
  off()
  assert.equal(notify,null)
})
test('an unplugged headset or muted track exits locally, without requesting a transcript',()=>{
  for(const op of ['ended','mute','already','empty']){
    let stopped=0,lost=0
    const track=Object.assign(new EventTarget(),{stop(){stopped++},readyState:'live',muted:op==='already'})
    const stream={getAudioTracks:()=>op==='empty'?[]:[track],getTracks:()=>[track]}
    const off=watchTracks(stream,()=>{lost++;stopTracks(stream)})
    track.dispatchEvent(new Event(op))
    assert.equal(stopped,1)
    off()
    track.dispatchEvent(new Event('ended'))
    assert.equal(lost,1)
  }
})