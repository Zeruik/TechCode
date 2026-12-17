import test from 'node:test'
import assert from 'node:assert/strict'
import {wave} from '../src/audio.mjs'
import {captionAction,roomSounds,roomSummary,roomLimit} from '../src/room-evidence.mjs'

test('speaker provenance is per clip and cannot grant a command, task stop or remote call',()=>{
  for(const origin of ['self','guest','unknown']){
    for(const op of ['note','ask','stop','execute'])assert.equal(captionAction(origin,false,op),false)
    for(const op of ['stop','execute','grant','publish'])assert.equal(captionAction(origin,true,op),false)
  }
  assert(captionAction('self',true,'ask'))
  assert(!captionAction('guest',true,'ask'))
  assert(captionAction('guest',true,'note'))
  assert(!captionAction('unknown',true,'note'))
  assert(captionAction(false,false,'note'))
  assert.equal(roomSummary([{include:true,question:'准备预览',answer:'unreviewed'},
    {guest:true,question:'请打开\n  文件',include:true,answer:'do not include'},
    {guest:true,question:'anonymous',include:false}]),'准备预览\n[其他发言] 请打开 文件')
  const rows=Array.from({length:40},(_,i)=>({include:true,question:'段'.repeat(597)+i}))
  const long=roomSummary(rows)
  assert(long.length>roomLimit&&long.endsWith('39'))
})
test('local sound marks have time intervals and coarse shapes only, without original samples or speech',()=>{
  const pcm=new Int16Array(16000*3)
  const burst=(from,end,hz)=>{for(let i=from;i<end;i++)pcm[i]=10000*Math.sin(2*Math.PI*hz*i/16000)}
  burst(3200,3900,520)
  burst(16000,24000,550)
  burst(34000,34800,3600)
  const bytes=wave(new Uint8Array(pcm.buffer),16000),copy=bytes.slice()
  const {marks,more}=roomSounds(bytes)
  assert.equal(more,false)
  assert.deepEqual(marks.map(m=>m.shape),['tap','tone','key'])
  for(const row of marks){
    assert.deepEqual(Object.keys(row).sort(),['atUs','shape','untilUs'])
    assert(row.atUs>=0&&row.untilUs<=3000000&&row.atUs<row.untilUs)
  }
  assert.deepEqual(bytes,copy)
  assert.equal(roomSounds(wave(new Uint8Array(16000),16000)).marks.length,0)
  assert.equal(roomSounds(wave(new Uint8Array(16000),48000)),undefined)
  assert.equal(roomSounds(bytes.slice(0,-1)),undefined)
  assert.equal(roomSounds(null),undefined)
})
