import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {providers,efforts,visionFor} from '../src/providers.mjs'
import {officialModel,officialDocs,groupedModels} from '../src/official-models.mjs'
import {windowFor} from '../src/context.mjs'
import {Catalog} from '../src/catalog.mjs'
test('only direct endpoints have dated reference capabilities, provider responses win',()=>{
  for(const [vendor,first] of Object.entries({openai:'gpt-6.3-astra',deepseek:'deepseek-flash',glm:'glm-5.4',kimi:'kimi-k3.1-pro',
    minimax:'MiniMax-M4',mimo:'mimo-v2.6-pro',anthropic:'claude-opus-5-5',grok:'grok-4.7'})){
    assert.equal(providers[vendor].models[0],first)
    assert.equal(new URL(officialDocs[vendor]).protocol,'https:')
    for(const id of providers[vendor].models){
      const meta=officialModel(vendor,id)
      assert.equal(meta.stage,'stable')
      assert.equal(meta.size,windowFor(vendor,id).size)
      assert.equal(visionFor(vendor,id),meta.vision)
      assert.deepEqual(efforts(vendor,id).filter(k=>k!=='auto'),meta.levels)
    }
  }
  assert.equal(officialModel('local','gpt-6.3-astra'),null)
  assert.equal(officialModel('relay','gpt-6.3-astra'),null)
  assert.equal(officialModel('constructor','toString'),null)
  assert.equal(officialModel('mimo','mimo-v2.5').stage,'retired')
  assert.equal(officialModel('kimi','kimi-k2.6').stage,'restricted')
  assert.equal(officialModel('deepseek','deepseek-v4-flash').to,'deepseek-flash')
  assert.deepEqual(efforts('anthropic','claude-haiku-5-5',{levels:['low']}),['auto','low'])
  assert.equal(visionFor('kimi','kimi-k3.1-pro',{vision:false}),false)
  assert.equal(windowFor('grok','grok-4.7',{context:7000}).size,7000)
})
test('group only account-supplied IDs, highlights never disguise expiring models or reshuffle local and proxy entries',()=>{
  const history=['a','b','a','kimi-k2.6','kimi-k2.6'].map(lastModel=>({provider:'kimi',lastModel}))
  const s={models:{kimi:'kimi-k3'},history}
  const rows=['kimi-k2.6','x-preview','a','b','kimi-k3','kimi-k3.1-pro'].map(id=>({id}))
  const snapshot=structuredClone(rows)
  const grouped=groupedModels(s,'kimi',rows)
  assert.deepEqual(grouped.map(g=>g.section),['recent','stable','unknown','preview','restricted'])
  assert.deepEqual(grouped[0].items.map(i=>i.id),['kimi-k3','a'])
  assert.deepEqual(grouped.flatMap(g=>g.items).map(i=>i.id).sort(),snapshot.map(i=>i.id).sort())
  for(const key of ['relay','local'])assert.deepEqual(groupedModels(s,key,rows),[{section:'',items:rows}])
  assert.deepEqual(rows,snapshot)
})
test('account refusal and outage do not replace last good results or change the current model',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-directory-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const prefs={models:{openai:'gpt-6.2-astra',local:''}},original=structuredClone(prefs)
  let status=200,sent=0
  const create=()=>new Catalog(dir,{prefs},{key:async()=>'sk-'+'A'.repeat(40),status:()=>({openai:'stored'})},async (url,opts)=>{
    sent++
    assert.equal(url,'https://api.openai.com/v1/models')
    assert(!opts.body)
    if(!status)throw Error('offline')
    return Response.json({data:[{id:'gpt-6.2-sol'}]},{status})
  },()=>{})
  const init=create()
  await init.refresh('openai')
  for(status of [429,403,0]){
    const cur=create()
    await assert.rejects(cur.refresh('openai'))
    const state=cur.view()
    assert.deepEqual(state.cloudLists.openai,['gpt-6.2-sol'])
    assert(!state.verified.openai&&state.catalog.openai.time>0)
    assert.deepEqual(prefs,original)
  }
  assert.equal(sent,4)
})

test('account aliases keep their original IDs but retired models cannot move to recent',()=>{
  for(const [provider,gone,end] of [
    ['kimi',['kimi-latest','kimi-k2-0711-preview','kimi-k2-thinking','moonshot-v1-128k-vision-preview'],'kimi-k2.7-code'],
    ['openai',['gpt-5','gpt-5-pro-2025-10-06','gpt-5-mini','o3','o3-2025-04-16'],'gpt-4o-mini-2024-07-18']
  ]){
    const rows=[...gone,end].map(id=>({id}))
    const state={models:{[provider]:gone[0]},history:rows.flatMap(r=>Array(3).fill({provider,lastModel:r.id}))}
    const before=structuredClone({state,rows})
    const groups=groupedModels(state,provider,rows)
    assert.deepEqual(groups.map(g=>[g.section,g.items.map(r=>r.id)]),[['restricted',[end]],['retired',gone]])
    assert.deepEqual({state,rows},before)
    assert.equal(officialModel('relay',end),null)
  }
  assert.equal(officialModel('openai','gpt-4o-mini-fine-tuned').stage,'unknown')
  assert.equal(officialModel('openai','gpt-5-2027-02-01').stage,'unknown')
  assert.equal(officialModel('openai','gpt-5.4-mini').stage,'stable')
})
