// Opt-in real Ollama acceptance check with two synthetic JPEGs, no user data or cloud calls.
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {localBody} from '../src/convert.mjs'
import {attachmentBlocks,checkMedia} from '../src/attachments.mjs'
const model=process.argv[2]||'qwen3.5:4b'
async function post(route,body){const r=await fetch('http://127.0.0.1:11434/api/'+route,{method:'POST',redirect:'error',signal:AbortSignal.timeout(85000),headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert(r.ok,route+' '+r.status);return r.json()}
const meta=await post('show',{model})
assert(meta.capabilities?.includes('vision')&&!(meta.remote_model||meta.remote_host),'Requires installed local vision weights')
for(const [color,expected] of [['#0024f8',/blue/i],['#ffd600',/yellow/i]]){
 const data=(await sharp({create:{width:240,height:160,channels:3,background:color}}).jpeg().toBuffer()).toString('base64')
 const content=[{type:'text',text:'Name the dominant color in the attached image in one English word.'},...attachmentBlocks(checkMedia([{name:'sample.jpg',image:data}]))]
 const req=localBody({system:'Answer visual questions briefly.',messages:[{role:'user',content}],tools:[],max_tokens:24},model,'none')
 assert.equal(req.messages.at(-1).images[0],data)
 const response=await post('chat',{...req,stream:false,keep_alive:0,options:{...req.options,num_ctx:4096,temperature:0}})
 assert.match(response.message.content,expected)
 console.log(model+' recognized '+expected.source+' from synthetic JPEG pixels')
}
