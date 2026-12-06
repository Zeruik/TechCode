import test from 'node:test'
import assert from 'node:assert/strict'
import {marker,suggestionStream,cleanBlocks,safeSuggestion,nextPrompt} from '../src/suggestions.mjs'

test('All stream boundaries hide the sentinel and final suggestion',()=>{
  const raw='Completed!\r\n'+marker+' Cómo lo pruebo?\n'
  for(let split=0;split<=raw.length;split++){
    let visible=''
    const reader=suggestionStream(s=>visible+=s)
    reader.add(raw.slice(0,split));reader.add(raw.slice(split))
    assert.equal(reader.finish().suggestion,'Cómo lo pruebo?')
    assert.equal(visible.trim(),'Completed!')
  }
})
test('Reject unsafe, overlong, incomplete or misplaced hints; preserve trailing answer and ordinary delimiters',()=>{
  for(const s of ['sk-'+'abc'.repeat(15),'/分工 测试','a\nb','b\u200bb','go to www.example.org','text'.repeat(50)])assert.equal(safeSuggestion(s),'')
  for(const [raw,out] of [
    ['test⟦','test⟦'],['test'+marker,'test'],['test'+marker+'hint\nmore','test\nmore'],
    ['test'+marker+'多'.repeat(200),'test'],[marker+'hint','']
  ]){
    let visible=''
    const reader=suggestionStream(s=>visible+=s)
    for(const s of raw)reader.add(s)
    assert.equal(reader.finish().suggestion,'')
    assert.equal(visible,out)
  }
  const blocks=[{type:'text',text:'test'+marker.slice(0,3)},{type:'text',text:marker.slice(3)+'hint'},{type:'thinking',text:marker}]
  cleanBlocks(blocks)
  assert.deepEqual(blocks,[{type:'text',text:'test'},{type:'thinking',text:marker}])
})
test('No suggestions for stopped, scheduled, or ongoing tasks; use a localized fallback on successful edits',()=>{
  const turn={status:'done',suggestion:'¿Y las pruebas?',items:[{kind:'tool',tool:'Edit',done:true}]}
  for(const delta of [{status:'running'},{status:'stopped'},{status:'error'},{timer:true}])assert.equal(nextPrompt({...turn,...delta}),'')
  assert.equal(nextPrompt(turn),turn.suggestion)
  assert.equal(nextPrompt({...turn,suggestion:''},s=>'translated '+s),'translated 怎么验证这些改动？')
})
