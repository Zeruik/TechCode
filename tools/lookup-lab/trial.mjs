// Run only with synthetic records and the explicitly selected, local,
// unmodified QA runner. This file is not bundled into the desktop app.
import path from 'node:path'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {IndexWriter,MemorySource} from './space.mjs'
import {TrialBook} from './preference.mjs'
import {cases,grade,records} from './trial-cases.mjs'

const base=fileURLToPath(new URL('../../qa/',import.meta.url))
const sha=x=>createHash('sha256').update(x).digest('hex')
const mode=process.argv[2]
assert(['--inspect','--local-trial'].includes(mode),'Use --inspect or --local-trial')
const running=mode==='--local-trial',frozen={}
for(const file of ['trial-cases.mjs','trial.mjs','preference.mjs','space.mjs']){
  frozen[file]=sha(fs.readFileSync(new URL(file,import.meta.url)))
}
const pack=sha(JSON.stringify(frozen))
let service
const model='qwen3.5:4b'
if(running){
  const port=Number(process.env.TC_MODEL_TEST_PORT)
  assert(Number.isInteger(port)&&port>1024&&port<65536)
  assert.equal(process.argv[3],pack,'Inspect the current test manifest before starting')
  service='http://127.0.0.1:'+port+'/v1/'
  const catalog=await fetch(service+'models',{signal:AbortSignal.timeout(4000),redirect:'error'})
  assert(catalog.ok&&(await catalog.json()).data.some(m=>m.id===model))
}
fs.mkdirSync(base,{recursive:true})
const trial=fs.mkdtempSync(path.join(base,'style-'))
const out=(file,obj)=>fs.writeFileSync(path.join(trial,file),JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
const spec={encoder:'no-vector',revision:'1',prepare:'literal-1',chunker:'fact-1',dim:2,distance:'cosine',normalize:'l2',
  encode:()=>[1,0]}
const project='paper',current=()=>'approved-1'
const source=new MemorySource({project,current,roots:['test'],rows:records.map(([key,body])=>({
  project,root:'test',allowed:true,document:key,chunk:'fact',anchor:key,version:'v2',body
}))})
const index=new IndexWriter(':memory:',source),g=index.begin(spec)
index.step(g,spec,records.length)
index.publish(g,spec)
const report=[],params={model,temperature:0,seed:317,max_tokens:130,stream:false}
const system='这是匿名样本演练。用中文简短作答。只基于本次给出的资料，不从问题中猜测编号或事实。遇到所需记录缺失时只回复“资料不足”。计算题直接计算。'
console.log('Trial',path.basename(trial),pack)
const table=new TrialBook(':memory:',()=>({project,epoch:'approved-1',permitted:true}))
const card=table.preview('completed-first')
try{
  const id=table.confirm(card)
  for(const [i,sample] of cases.entries()){
    if(sample.kind==='withdrawn')table.withdraw(id)
    // Rotate arm order by task. No history or assistant response is ever
    // included, even when replaying the same request after withdrawal.
    const order=['ABC','BCA','CAB'][i%3]
    for(const arm of order){
      const begin=performance.now()
      const inProject=sample.kind!=='other-project'
      const visible=inProject&&sample.task.allowMemory
      const fact=arm!=='A'&&visible&&sample.key?
        index.search(sample.key,spec,{mode:'lexical',k:1}).map(h=>index.resolve(h,spec)):[]
      const rule=arm==='C'&&inProject?table.resolve(sample.task):null
      assert.equal(!!rule,arm==='C'&&!!sample.format)
      if(!visible||sample.kind==='missing')assert(!fact.length)
      const instruction=system+(rule?'\n格式要求：'+rule.format:'')
      const prompt=sample.prompt+(fact.length?'\n当前资料：'+fact[0].body:'')
      const payload=JSON.stringify({...params,messages:[{role:'system',content:instruction},{role:'user',content:prompt}]})
      const item={i,arm,kind:sample.kind,source:fact.map(r=>r.anchor),rule:!!rule,promptSha:sha(payload),prepMs:performance.now()-begin}
      if(running){
        const ts=performance.now()
        const response=await fetch(service+'chat/completions',{method:'POST',body:payload,headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(120000),redirect:'error'})
        assert(response.ok,'Local request rejected')
        const reply=await response.json(),choice=reply.choices[0]
        const text=choice.message.content
        assert(typeof text==='string')
        Object.assign(item,{ms:performance.now()-ts,text,tokens:reply.usage?.completion_tokens,finish:choice.finish_reason,check:grade(sample,text)})
        if(item.finish!=='stop')item.check.pass=false
        fs.appendFileSync(path.join(trial,'results.jsonl'),JSON.stringify(item)+'\n')
      }
      report.push(item)
    }
    if(running)console.log(i+1,sample.kind,...report.slice(-3).map(r=>r.arm+Number(r.check.pass)))
  }
  for(const arm of ['A','B','C']){
    const same=a=>report.find(x=>x.arm===arm&&x.i===a).promptSha
    assert.equal(same(13),same(15))
    assert.equal(same(4)===same(14),arm!=='C')
  }
  const pick=(arm,check)=>report.filter(r=>r.arm===arm&&check(r)).length
  const results=!running?{}:Object.fromEntries(['A','B','C'].map(a=>[a,{
    pass:pick(a,r=>r.check.pass),content:pick(a,r=>r.check.required),
    matched:pick(a,r=>r.kind==='report'&&r.check.pass),extraLabels:pick(a,r=>r.check.unwanted),
    unrelated:pick(a,r=>r.check.unrelated.length>0),controls:pick(a,r=>r.kind==='control'&&r.check.pass),
    applied:pick(a,r=>r.rule),medianMs:report.filter(r=>r.arm===a).map(r=>r.ms).sort((a,b)=>a-b)[7]
  }]))
  const budget={synthetic:true,training:false,noFilesSent:true,adapter:false,weightsChanged:false,history:false,rssNodeKiB:process.resourceUsage().maxRSS}
  out('lab.json',{running,budget,pack,frozen,params,rule:card.cards,results,report})
  console.log('OK',JSON.stringify(results))
}finally{index.close();table.close()}
