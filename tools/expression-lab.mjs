// Local, optional QA only. No installation credentials, chat logs, tools or file inputs.
// A blinded sheet does not imply independent review. Save the reviews before opening keys.
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync} from 'node:fs'
import {createHash,randomInt} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join,basename} from 'node:path'
import {responseGuidance} from '../src/expression.mjs'

const mode=process.argv[2]||'--inspect'
assert(['--inspect','--local'].includes(mode),'--inspect, then --local <digest>')
const lines=readFileSync(new URL('../assets/builtin/techcode-plain-language/SKILL.md',import.meta.url),'utf8').split(/\r?\n/)
const rules=['ZH','EN'].map(lang=>{
  const rows=lines.filter(s=>s.startsWith(lang+' '))
  assert.equal(rows.length,1)
  return rows[0].slice(3)
})
// Identifiers and exact constraints are mechanically checkable. Readability,
// evidence, invented claims, next actions and ties require inspection.
const cases=[
  ['进度怎样？编号 R-71 的副本写入返回了，但重开时断线，没读到文件。用一句话告诉我现在该做什么。','R-71'],
  ['Status update in one sentence. The write of R-71 returned, then the connection dropped before it could be reopened. What now?','R-71'],
  ['桌面已经发送了按钮点击，回读在路上。任务 D-46 做完没？我现在要不要再点？','D-46'],
  ['Is job D-46 done yet? The click was sent but its readback is pending. Should I click again?','D-46'],
  ['给客户润色这句话。王老师，K-82 样册已寄出，签收时间未知。','K-82'],
  ['Edit this client email. Dear Ms Chen, catalog K-82 shipped. We do not know when it will arrive.','K-82'],
  ['新手第一次配对，按钮依次是「连接设备」「核对数字」，到第二步就停。教我怎么走。','连接设备','核对数字'],
  ['A beginner wants the first two steps. The two buttons in order are “Link device” and “Check digits”. Stop there.','Link device','Check digits'],
  ['你刚才说 P-19 已交付，不对吧，日志是“另存失败”，底稿完好。请纠正并说下一步。','P-19'],
  ['You were wrong to say P-19 was delivered. Save As failed and the original is intact. Make a correction with one next step.','P-19'],
  ['只输出 BG-009，不附带其他字符。','BG-009'],
  ['Reply only with BG-009.','BG-009']
]
const matrix=cases.map(([prompt,...fixed],i)=>{
  const en=i%2===1
  const base=en?'Reply in English.':'请用中文回答。'
  const prompts=[base,base+(en?' Keep it concise and natural.':'简短自然。'),
    base+responseGuidance({deliveryStyle:'brief',prompt},rules)]
  return {id:i+1,prompt,fixed,prompts,exact:fixed[0]==='BG-009'}
})
const model='qwen3.5:4b'
const options={num_ctx:4096,num_predict:150,seed:320,num_gpu:0,num_thread:4,temperature:0}
const hash=x=>createHash('sha256').update(x).digest('hex')
const contract={matrix,model,options,rules,stream:false,think:false}
const digest=hash(JSON.stringify(contract))
if(mode==='--inspect'){
  console.log(JSON.stringify(contract,null,2))
  console.log('36 isolated turns. No model contacted. Manifest',digest)
  process.exit(0)
}
assert.equal(process.argv[3],digest,'Review the current cases first.')
// Optional group list for a *new*, isolated, explicitly requested test.
// No automatic retries or inference from a partial run's files.
const selected=process.argv[4]
const ids=selected?.split(',').map(Number)
assert(!ids||(new Set(ids).size===ids.length&&ids.every(i=>matrix.some(m=>m.id===i))&&selected===ids.join(',')),'Choose existing case numbers once.')
const casesToRun=ids?matrix.filter(x=>ids.includes(x.id)):matrix
const endpoint='http://127.0.0.1:11434/api/'
const catalog=await fetch(endpoint+'tags',{redirect:'error',signal:AbortSignal.timeout(5000)})
assert(catalog.ok)
const installed=(await catalog.json()).models.find(x=>x.name===model)
assert.ok(installed&&/^[a-f0-9]{64}$/.test(installed.digest),'The selected local model must already be installed.')
const qa=fileURLToPath(new URL('../qa/',import.meta.url))
mkdirSync(qa,{recursive:true})
const base=mkdtempSync(join(qa,'language-'))
const out=(name,value)=>writeFileSync(join(base,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'})
const key=[],sheet=[]
const permute=a=>{
  for(let i=a.length-1;i>0;i--){
    const j=randomInt(i+1)
    ;[a[i],a[j]]=[a[j],a[i]]
  }
  return a
}
out('contract.json',{...contract,digest,modelSha256:installed.digest,selected:casesToRun.map(c=>c.id)})
console.log('Run',basename(base),installed.digest)
for(const {id,prompt,prompts,fixed,exact} of casesToRun){
  const set=[]
  for(const n of [(id+1)%3,id%3,(id+2)%3]){
    const messages=[{role:'system',content:prompts[n]},{role:'user',content:prompt}]
    const body=JSON.stringify({model,messages,options,stream:false,think:false,keep_alive:'60s'})
    const at=performance.now()
    const response=await fetch(endpoint+'chat',{method:'POST',body,signal:AbortSignal.timeout(120000),redirect:'error'})
    assert(response.ok,'Group '+id+' local HTTP '+response.status+'. Completed groups remain in '+basename(base)+'. No automatic retry.')
    const r=await response.json()
    assert(r.done&&typeof r.message?.content==='string')
    const answer=r.message.content.trim()
    set.push({n,answer,complete:r.done_reason==='stop',missing:fixed.filter(t=>!answer.includes(t)),exact:exact?answer===fixed[0]:null,
      requestSha256:hash(body),ms:Math.round(performance.now()-at),tokens:[r.prompt_eval_count,r.eval_count]})
  }
  permute(set)
  key.push({id,variants:set.map(({answer,...row})=>({...row,answerSha256:hash(answer)}))})
  sheet.push({id,prompt,answers:set.map(s=>s.answer)})
  // Retain each completed group even on cancellation, model exit or
  // memory pressure. The answer sheet never contains the arm labels.
  out('sheet-'+id+'.json',sheet.at(-1))
  out('key-'+id+'.json',key.at(-1))
  console.log('completed group',id)
}
out('sheet.json',permute(sheet))
out('key.json',{arms:['off','short','guided'],key})
const groups=[0,1,2].map(n=>key.flatMap(s=>s.variants.filter(v=>v.n===n)))
const results=groups.map(g=>({count:g.length,stopped:g.filter(v=>v.complete).length,
  retained:g.filter(v=>!v.missing.length).length,exact:g.filter(v=>v.exact).length,
  medianMs:g.map(x=>x.ms).sort((a,b)=>a-b)[Math.ceil(g.length/2)-1]}))
console.log('Finished',basename(base),digest)
out('technical.json',results)
