import test from 'node:test'
import assert from 'node:assert/strict'
import {RepairDesk} from '../src/repair.mjs'
import {localName,suggest,choiceOf} from '../src/repair-local.mjs'
import {IssueClient,publicIssue,issueURL} from '../src/repair-issue.mjs'
import {validList,repairLabels} from '../src/repair-options.mjs'

const config={models:{local:'qwen3.5:4b'},project:'DEMO_PRIVATE',secret:'MUST_STAY_LOCAL'}
const confirm=p=>({nonce:p.nonce,confirmed:true})
const request={kind:'titles',id:'two-lines',ai:false}
const report={kind:'titles',frequency:'once',direct:true}
function desk(opts={}){
  const prefs={...config}
  const d=new RepairDesk({version:'2.0.0',settings:()=>prefs,save:r=>{prefs.displayRepairs=r},...opts})
  return {prefs,d}
}
test('Only same-version, same-policy display fixes survive restart; no cross-version writes, stale or replayed previews',async()=>{
  let now=42
  const {d,prefs}=desk({now:()=>now})
  const p=await d.preview(request)
  assert.deepEqual(d.state().ids,[])
  assert.throws(()=>d.apply({nonce:p.nonce,confirmed:false}))
  assert.throws(()=>d.apply({...confirm(p),id:'three-lines'}))
  d.apply(confirm(p));assert.deepEqual(d.state().ids,['two-lines'])
  assert.throws(()=>d.apply(confirm(p)))
  const x=await d.preview({...request,id:'three-lines'})
  now+=300001;assert.throws(()=>d.apply(confirm(x)))
  const saved=structuredClone(prefs.displayRepairs)
  const upgraded=desk({version:'2.0.1',settings:()=>prefs}).d
  assert.deepEqual(upgraded.state().ids,[]);assert(upgraded.state().expired)
  assert.deepEqual(prefs.displayRepairs,saved)
  const same=desk({version:d.version,settings:()=>prefs}).d
  assert.deepEqual(same.state().ids,['two-lines'])
  prefs.displayRepairs.policy='tampered';assert.deepEqual(same.state().ids,[])
  prefs.displayRepairs=saved;d.revoke({kind:'titles'});assert(!prefs.displayRepairs)
  assert.equal(prefs.secret,config.secret)
})
test('Reject unreviewed scripts, same-kind duplicates, CSS, unknown repairs, canceled and mismatched recommendations',async()=>{
  const {d}=desk({advisor:()=> 'solid-block'})
  for(const id of ['script','--color:red;','constructor','__proto__','wrap-all']){
    await assert.rejects(d.preview({...request,id}))
  }
  await assert.rejects(d.preview({...request,ai:true}))
  await assert.rejects(d.preview({...request,instruction:'alter settings'}))
  for(const ids of [['two-lines','three-lines'],['two-lines','two-lines'],['evil'],['constructor']]){
    assert(!validList(ids))
    assert.equal(repairLabels({repairView:{version:'2.0.0',ids},version:'2.0.0'}),'')
  }
  const p=await d.preview(request);d.cancel()
  assert.throws(()=>d.apply(confirm(p)))
  const first=await d.preview(request),current=await d.preview({...request,id:'three-lines'})
  assert.throws(()=>d.apply(confirm(first)));d.apply(confirm(current))
  assert.deepEqual(d.state().ids,['three-lines'])
})
test('The advisor only accepts installed local Ollama weights, sends minimal preset facts and discards commands or extra fields',async()=>{
  const calls=[],signal=new AbortController().signal
  const model={name:'qwen3.5:4b',size:4e9,digest:'a'.repeat(64),details:{format:'gguf'}}
  let installed=model,content='{"choice":"two-lines"}',remote=false
  const call=async(route,body)=>{calls.push([route,body]);return !body?{models:[installed]}:{done:true,remote_model:remote,message:{role:'assistant',content}}}
  const go=()=>suggest(config,{kind:'titles',narrow:true,overflow:false},signal,call)
  assert.equal(await go(),'two-lines')
  assert(!JSON.stringify(calls).includes('DEMO_PRIVATE')&&!JSON.stringify(calls).includes('MUST_STAY_LOCAL'))
  assert.deepEqual(Object.keys(JSON.parse(calls[1][1].messages[1].content)).sort(),['choices','narrow','overflow','problem'])
  for(const raw of ['{"choice":"wrap-code"}','{"choice":"two-lines","code":"anything"}','{"choice":"x","choice":"two-lines"}','{"choice":"decline"}','eval(1)']){
    content=raw;await assert.rejects(go(),/范围/)
  }
  content='{"choice":"two-lines"}';remote=true;await assert.rejects(go(),/范围/)
  for(const override of [{remote_model:'other'},{size:1},{digest:''},{remote_host:'host'},{details:{format:'reference'}}]){
    installed={...model,...override};const n=calls.length;await assert.rejects(go());assert.equal(calls.length,n+1)
  }
  for(const local of ['name:cloud','name-cloud','host/path','https://example.org','hidden..name'])assert.equal(localName({models:{local}}),'')
  assert(!localName({...config,localService:{kind:'ollama',url:'http://127.0.0.1:11434/cloud'}}))
  assert(!localName({...config,localService:{kind:'compatible',url:'http://127.0.0.1:11434'}}))
})
test('the repair advisor accepts only an exact single-choice object on any model',()=>{
  const item={variants:['two-lines','three-lines']}
  assert.equal(choiceOf('{"choice":"two-lines"}',item),'two-lines')
  for(const raw of ['{"choice":"x"}','{"choice":"two-lines","x":1}','{"choice":"two-lines","choice":"three-lines"}',
    '{"choice":"two-lines"} trailing','{"choice":"two-lines"}\n{"choice":"three-lines"}','',null])
    assert.throws(()=>choiceOf(raw,item))
})
test('the repair desk records the connected advisor and rejects a model switch mid-preview',async()=>{
  const {d}=desk({advisor:()=>'two-lines',advisorInfo:()=>({id:'deepseek:deepseek-flash',name:'DeepSeek · deepseek-flash',provider:'deepseek'})})
  assert.equal(d.state().ai.provider,'deepseek')
  assert.equal((await d.preview({...request,ai:true})).id,'two-lines')
  const {d:changed,prefs}=desk({advisor:async()=>{prefs.provider='deepseek';return 'two-lines'}})
  await assert.rejects(changed.preview({...request,ai:true}))
})
test('Feedback sends exact preview only after deliberate confirmation, blocks private fields, duplicate posts and account switches',async()=>{
  const calls=[];let login='tester'
  const reporter=new IssueClient({binary:()=>'/system/gh',run:async(_bin,args,body)=>{
    if(args[0]==='user')return login
    calls.push({args,body});return issueURL+'/6'
  },open:async url=>calls.push({url})})
  const {d}=desk({reporter})
  assert.throws(()=>publicIssue('2.0.0','win32','x64','private path','once'))
  await assert.rejects(d.issue({...report,body:'sensitive'}))
  const preview=await d.issue(report)
  assert.equal(preview.login,'tester')
  await assert.rejects(d.submit({nonce:preview.nonce}))
  await assert.rejects(d.submit({...confirm(preview),body:'sensitive'}))
  assert.equal(calls.length,0)
  login='other';await assert.rejects(d.submit(confirm(preview)));assert(!calls.length)
  const second=await d.issue(report)
  assert.deepEqual(await d.submit(confirm(second)),{number:6})
  assert.deepEqual(calls[0].body,{title:second.title,body:second.body})
  assert(calls[0].args.includes('repos/Zeruik/TechCode/issues'))
  assert(!JSON.stringify(calls).includes('DEMO_PRIVATE'))
  await assert.rejects(d.submit(confirm(second)))
  const web=await d.issue({...report,direct:false})
  assert.deepEqual(await d.submit(confirm(web)),{draft:true})
  const url=new URL(calls[1].url)
  assert.equal(url.origin+url.pathname,issueURL+'/new')
  assert.equal(url.searchParams.get('body'),web.body)
})
