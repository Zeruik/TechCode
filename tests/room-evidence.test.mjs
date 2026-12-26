import test from 'node:test'
import assert from 'node:assert/strict'
import {wave} from '../src/audio.mjs'
import {captionAction,roomSounds,soundGroups,roomSummary,roomLimit} from '../src/room-evidence.mjs'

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


test('recap search matches only the two local transcript readings and keeps the original row numbers',async()=>{
  const {recapMatches}=await import('../src/room-evidence.mjs')
  const rows=[{question:'今天的天气',answer:'不可泄漏的答复',include:false},
    {question:'核对清单',alternate:'核对 Qwen 清单',include:false},
    {question:'确认清单',include:true},{question:'一览 (A+B)'}]
  assert.deepEqual(recapMatches(rows,'清单'),[1])
  assert.deepEqual(recapMatches(rows,' qWEN '),[1])
  assert.deepEqual(recapMatches(rows,'不可泄漏'),[])
  assert.deepEqual(recapMatches(rows,'(a+b)'),[3])
  assert.deepEqual(recapMatches(rows,''),[0,1,3])
})

test('local grouping suggests only explicit labels, never drops repeated lines or edits the input',async()=>{
  const {noteGroups,renderGroups}=await import('../src/room-evidence.mjs')
  const source='待办，周五复核\n决定了吗？\n我还没决定\n决定：保留原件\n待办，周五复核\n[其他发言] 决定再谈\n【会议】\nTODO: measure again\n[echo]\n第二段  原样'
  const plan=noteGroups(source)
  assert.deepEqual(plan.map(v=>v.kind),['todo','question','other','decision','todo','other','other','todo','other','other'])
  const labels={decision:'决定',todo:'待办',question:'待核对',other:'原话'}
  const first=renderGroups(plan,labels)
  assert(first.indexOf('决定：保留原件')<first.indexOf('待办，周五复核'))
  assert.equal(first.match(/待办，周五复核/g).length,2)
  assert(first.includes('[其他发言] 决定再谈'))
  assert(first.includes('第二段  原样'))
  const adjusted=plan.map((v,i)=>i===0?{...v,kind:'question'}:v)
  assert.notEqual(first,renderGroups(adjusted,labels))
  assert.equal(plan.map(v=>v.text).join('\n'),source)
  assert.equal(renderGroups(plan,labels),first)
  assert.deepEqual(noteGroups('  \r\n'),[])
  assert(renderGroups(noteGroups('字'.repeat(roomLimit)),labels).length>roomLimit)
})

test('rapid incidental clicks occupy one row without labelling their source or joining across silence',()=>{
  const at=(start,shape='other',length=40)=>({atUs:start*1000,untilUs:(start+length)*1000,shape})
  const rows=[at(0),at(140,'key'),at(310,'tap'),at(600,'tone',500),at(1300),at(1510)]
  const input=structuredClone(rows)
  const before=soundGroups(rows)
  assert.deepEqual(before,[at(0,'series',350),...rows.slice(3)])
  assert.deepEqual(rows,input)
  assert.deepEqual(soundGroups(before),before)
  assert.deepEqual(soundGroups([...before.slice(0,1),at(402,'key')]),[at(0,'series',442)])
  const crowded=soundGroups(Array.from({length:79},(_,i)=>at(i*95)))
  assert(crowded.length>=4&&crowded.every(r=>r.untilUs-r.atUs<=2000000))
  const apart=[at(0),at(230),at(460)]
  assert.deepEqual(soundGroups(apart),apart)
  for(const shape of ['tone','low','rustle','burst']){
    const group=[at(0),at(75,shape),at(150)]
    assert.deepEqual(soundGroups(group),group)
  }
})
