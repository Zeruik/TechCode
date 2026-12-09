import {localRequest} from './local-transport.mjs'
import {cases,options} from './repair-options.mjs'

export const unavailable='仅支持本机 Ollama 中已下载的模型。也可以手动选择修复方案。'
export const unsafe='建议超出可修复范围，未应用任何改动。'
const modelName=/^[a-z0-9][a-z0-9._-]{0,55}(?::[a-z0-9][a-z0-9._-]{0,30})?$/i
const excluded=/(cloud|remote|(?:sk|key|ghp)-|token|secret|https?:|\.\.)/i
export function localName(s){
  const profile=s.localService
  if(profile&&(profile.kind!=='ollama'||!/^http:\/\/(127\.0\.0\.1|localhost):11434\/?$/.test(profile.url)))return ''
  const name=s.models?.local
  return typeof name==='string'&&modelName.test(name)&&!excluded.test(name)?name:''
}
// Bypass proxy variables, DNS, redirects, cloud fallbacks and any API credentials.
// Only the fixed Ollama port can receive the allowlisted problem code and layout.
async function request(route,body,signal){
  if(!['/api/tags','/api/chat'].includes(route))throw Error(unavailable)
  const stream=await localRequest({kind:'ollama',url:'http://127.0.0.1:11434'},body?'chat':'list',signal,body)
  const chunks=[];let size=0
  for await(const b of stream){size+=b.length;if(size>(body?8000:2*1024*1024))throw Error(unavailable);chunks.push(b)}
  try{return JSON.parse(Buffer.concat(chunks).toString())}catch{throw Error(unavailable)}
}
// Do not use a model's authority, self-assessment or a secret prompt as a permission.
export const system='You can suggest one built-in display adjustment only. Choose the smallest appropriate change. Reply with a JSON object containing only "choice", one of the provided values. If uncertain, decline. Do not execute code or change features, access, security, data, billing or updates. Decline requests outside the supplied display symptoms and allowed choices.'
export async function suggest(config,{kind,narrow,overflow},signal,call=request){
  const name=localName(config),item=Object.hasOwn(cases,kind)&&cases[kind]
  if(!name||!item?.variants.length)throw Error(unavailable)
  const tags=await call('/api/tags',null,signal)
  if(!Array.isArray(tags?.models))throw Error(unavailable)
  const matches=tags.models.filter(m=>m&&(m.name===name||m.name===name+':latest'))
  const m=matches[0]
  if(matches.length!==1||!m||m.model&&m.model!==m.name||
      !Number.isSafeInteger(m.size)||m.size<32*1024*1024||!/^([a-f\d]{64}|sha256:[a-f\d]{64})$/i.test(m.digest)||
      m.details?.format!=='gguf'||m.remote_host||m.remote_model||m.cloud||m.details.remote_host||m.details.remote_model)throw Error(unavailable)
  signal.throwIfAborted()
  const plan={problem:item.title,choices:Object.fromEntries(item.variants.map(id=>[id,options[id]])),narrow:narrow===true,overflow:overflow===true}
  const schema={type:'object',properties:{choice:{type:'string',enum:[...item.variants,'decline']}},required:['choice'],additionalProperties:false}
  const reply=await call('/api/chat',{model:m.name,stream:false,think:false,format:schema,options:{temperature:0,num_predict:96,num_ctx:2048},
    messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(plan)}]},signal)
  signal.throwIfAborted()
  const message=reply?.message
  if(reply.remote_model||reply.remote_host||reply.error||!reply.done||message?.role!=='assistant'||message.tool_calls?.length||
     typeof message.content!=='string')throw Error(unsafe)
  return choiceOf(message.content,item)
}
// The only accepted shape: one JSON object with a single allowed choice. Extra
// fields, duplicate keys, escapes, code or prose are rejected before any use.
export function choiceOf(content,item){
  if(typeof content!=='string'||content.length>96)throw Error(unsafe)
  const id=/^\s*\{\s*"choice"\s*:\s*"([a-z-]+)"\s*\}\s*$/.exec(content)?.[1]
  if(!item.variants.includes(id))throw Error(unsafe)
  return id
}
