import assert from 'node:assert/strict'
import test from 'node:test'
import {zipSync,strToU8} from 'fflate'
import {boardOutline} from '../src/board-outline.mjs'
import {attachmentBlocks,checkMedia} from '../src/attachments.mjs'
import {sha,unpack} from '../src/office-parts.mjs'

const source={schematics:{s1:{name:'Control',sheets:[{name:'private'}]},s2:{name:'Display',sheets:[{},{}]}},
  pcbs:{p:'Main card'},devices:{LED:{title:'local only'}}}
const manifest=strToU8(JSON.stringify(source))
const archive=(value=manifest,extras={},level=6)=>Buffer.from(zipSync({'project.json':value,...extras},{level}))
const file=(raw,name='test.epro')=>({name,raw:raw.toString('base64')})

test('only the selected manifest is read and raw board content stays out of attachment blocks',()=>{
  const b=archive(manifest,{'assets/unrelated.bin':strToU8('never execute')},0)
  b[b.indexOf('never execute')]=1 // unrelated data is not read or silently certified
  const f=file(b,'原理图.EPRO')
  const before=Buffer.from(b)
  const {digest,...shape}=boardOutline(f)
  assert.deepEqual(shape,{schematics:2,pages:3,pcbs:1,schematicLabels:['Control','Display'],pcbLabels:['Main card']})
  assert.equal(digest,sha(before))
  assert.deepEqual(b,before)
  assert.doesNotMatch(JSON.stringify(shape),/private|local only|unrelated/)
  const sent=JSON.stringify(attachmentBlocks(checkMedia([f])))
  assert.doesNotMatch(sent,/private|local only|Control|Display|Main card/)
  assert.ok(!sent.includes(f.raw))
  assert.throws(()=>unpack(b))
})
test('textual EDA manifests also stay local before explicit summary sharing',()=>{
  const f=file(Buffer.from(manifest))
  assert.equal(boardOutline(f).schematics,2)
  assert.doesNotMatch(JSON.stringify(attachmentBlocks(checkMedia([f]))),/Control|Display|Main card/)
  assert.equal(boardOutline(file(Buffer.from('{"unrelated":1}'))).issue,'format')
})

test('missing manifest, different schema and bad archive have separate outcomes',()=>{
  for(const row of [Buffer.from(zipSync({'nested/project.json':manifest})),archive(strToU8('{}')),
    archive(strToU8('{"schematics":{"a":0},"pcbs":[]}'))])assert.equal(boardOutline(file(row)).issue,'format')
  for(const bad of [Buffer.from('opaque\x00'),archive(strToU8('{')),archive().subarray(0,50)]){
    const f=file(bad)
    assert.equal(boardOutline(f).issue,'unreadable')
    assert.equal(checkMedia([f])[0].raw,f.raw)
  }
  assert.throws(()=>boardOutline(file(archive(),'file.zip')))
  assert.throws(()=>boardOutline({name:'note.epro',text:'text file'}))
})
test('ambiguous paths, oversized declarations, corrupt CRC and forged smaller lengths cannot be trusted',()=>{
  for(const key of ['PROJECT.JSON','../project.json','./project.json','a/../../q','/absolute','__proto__/readme']){
    assert.equal(boardOutline(file(archive(manifest,{[key]:manifest}))).issue,'unreadable')
  }
  assert.equal(boardOutline(file(archive(new Uint8Array(524289)))).issue,'limit')
  const damaged=archive(manifest,{},0)
  damaged[damaged.indexOf('Control')]=65
  assert.equal(boardOutline(file(damaged)).issue,'unreadable')
  const small=archive()
  small.writeUInt32LE(3,small.indexOf(Buffer.from('504b0102','hex'))+24)
  assert.equal(boardOutline(file(small)).issue,'unreadable')
})
test('a display label is not an executable path or a control character channel',()=>{
  const pcbs={a:'folder/board',b:'\u2069hidden',c:'<img>',d:'可见'}
  const {pcbLabels,pcbs:count}=boardOutline(file(archive(strToU8(JSON.stringify({...source,pcbs})))))
  assert.equal(count,4)
  assert.deepEqual(pcbLabels,['可见'])
})
