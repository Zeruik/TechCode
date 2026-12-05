import {runAgent} from '../src/framework.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
fs.mkdirSync('qa',{recursive:true})
const root=fs.mkdtempSync(path.resolve('qa/local-team-'))
fs.writeFileSync(root+'/A.txt','星辰-A7182')
fs.writeFileSync(root+'/B.txt','海洋-B4796')
const controller=new AbortController(),team={provider:'local',model:'qwen3.5:4b',limit:2,enabled:true,effort:'enabled'}
const events=[]
let answer=''
const timer=setTimeout(()=>controller.abort(),300000)
try {
await runAgent({project:root,prompt:'/分工 请派两人分别读取 A.txt 和 B.txt 的内容，然后向我汇总。',controller,mode:'read',provider:team.provider,model:team.model,effort:'enabled',team,
  emit:e=>{ if(e.type==='text')answer+=e.delta; if(e.type==='tool'||e.type==='toolResult')console.log('tool',e.tool,e.summary||e.text?.slice(0,200)); if(e.type==='worker'){events.push(e.worker.status);console.log('worker',e.worker.name,e.worker.status,e.worker.model,e.worker.effort)} },ask:async()=>false})
console.log(answer,events.filter(v=>v==='done').length)
assert.equal(events.filter(v=>v==='done').length,2)
assert.match(answer,/7182/);assert.match(answer,/4796/)
}finally{clearTimeout(timer)}
