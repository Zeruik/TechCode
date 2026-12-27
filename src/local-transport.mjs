import {totalmem,freemem,availableParallelism} from 'node:os'
import http from 'node:http'
import https from 'node:https'
import {statSync} from 'node:fs'
import path from 'node:path'
import {localEndpoint,localProfile,localPresets,endpointKey} from './local-profile.mjs'
import {validateModel} from './providers.mjs'
import {estimate} from './context.mjs'

const unreachable='本机服务不可用，请检查地址、端口和服务状态。'
const invalid='本机模型列表无效。'
const maxJSON=8*1024*1024

// Direct numeric loopback connection. No DNS, Electron/session proxy, cookies,
// ambient credentials, inherited API headers, TLS bypass or redirect handling.
export function ollamaFailure(reason){
  const text=typeof reason==='string'?reason:''
  if(/timed?\s*out|timeout|deadline exceeded/i.test(text))return 'Ollama 服务等待超时，可直接重试。'
  if(/out of memory|not enough (?:system )?memory|requires more (?:system )?memory|cannot allocate memory|paging file is too small|页面文件太小|os error 1455\b|0xc000012d\b|memory allocation failed/i.test(text))return 'Ollama 可用内存不足，请缩小上下文或选择较小的模型。'
  if(/runner.*(?:stopped|exit|terminat|crash)|(?:^|\s|:)EOF\s*$|unexpected EOF|connection (?:reset|was forcibly closed)/i.test(text))return 'Ollama 推理进程已中断，请检查本机服务后重试。'
  return 'Ollama 生成失败，请检查本机服务。'
}
export function localRequest(service,op,signal,body){
  const {kind,url}=localEndpoint(service)
  const routes=kind==='ollama'?{list:'/api/tags',show:'/api/show',chat:'/api/chat',resident:'/api/ps'}:
    {list:'/models',chat:'/chat/completions'}
  if(!Object.hasOwn(routes,op))throw Error(unreachable)
  const target=new URL(url+routes[op]),client=target.protocol==='https:'?https:http
  return new Promise((resolve,reject)=>{
    const data=body?JSON.stringify(body):null
    const req=client.request(target,{agent:false,method:data?'POST':'GET',signal,
      headers:data?{'content-type':'application/json','content-length':Buffer.byteLength(data)}:{}},res=>{
      if(kind==='ollama'&&op==='chat'&&res.statusCode>=400){
        let bytes=0
        const chunks=[]
        res.on('error',()=>reject(Error(unreachable)))
        res.on('data',chunk=>{
          bytes+=chunk.length
          if(bytes<=8192)chunks.push(chunk)
          else {reject(Error(ollamaFailure()));res.destroy()}
        })
        res.on('end',()=>{
          let reason
          try{reason=JSON.parse(Buffer.concat(chunks)).error}catch{}
          reject(Error(ollamaFailure(reason)))
        })
      }else if(res.statusCode!==200){
        res.destroy()
        reject(Error(res.statusCode>=300&&res.statusCode<400?'本机服务重定向已阻止。':
          '本机服务拒绝了请求。请检查协议、工具与思考设置。'))
      }else resolve(res)
    })
    req.on('error',()=>reject(signal?.aborted?signal.reason:Error(unreachable)))
    req.end(data)
  })
}
async function json(s,op,signal,body){
  const res=await localRequest(s,op,signal,body)
  const chunks=[]
  let n=0
  for await(const part of res){
    if((n+=part.length)>maxJSON)throw Error(invalid)
    chunks.push(part)
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw Error(invalid)}
}
function idOf(x,ollama){
  try{
    const id=validateModel('local',ollama?x.model||x.name:x.id)
    if(x.remote_host||x.remote_model||/cloud|embed|rerank|:(?:\/|\\)|\.\.|(?:key_|gh[pousr]_|github_pat_)/i.test(id))return null
    if(ollama&&(x.details?.format!=='gguf'||!(x.size>1000000)||x.capabilities&&!x.capabilities.includes('tools')))return null
    return id
  }catch{return null}
}
// A small, independent writing job can fit in the selected model's already
// loaded context. Asking for a larger allocation can block behind other clients.
// Never change the profile, wake another model or shorten a conversation.
export async function residentStoryContext(profile,body,signal,draft=false){
  const cap=body.options.num_ctx
  const pages=draft&&!body.format?3:body.format?.properties?.slides?.maxItems
  if(!profile.tune&&profile.context!==0||profile.kind!=='ollama'||profile.layers!=null||body.think!==false||
    !Number.isSafeInteger(pages)||pages<1||pages>16||body.tools?.length||
    body.messages.some(m=>m.images||m.tool_calls)||body.model!==profile.model)return cap
  // Count mixed Chinese/Latin text with the same conservative estimator as
  // chat, plus headroom for the chat template. UTF-8 byte count alone often
  // forces a new runner for a few hundred Chinese characters.
  const serialized=JSON.stringify(body.messages)
  const input=Math.min(Buffer.byteLength(serialized),Math.ceil(estimate(serialized)*1.6))+144
  // A tightly bounded three-point slide needs room for text and JSON.
  // Do not reduce the context if either half (input or output) would be tight.
  const reserve=96+104*pages
  if(input+reserve>=cap)return cap
  try{
    const list=await json(profile,'resident',AbortSignal.any([signal,AbortSignal.timeout(650)]))
    const loaded=list.models.filter(m=>idOf(m,true)===body.model)
    const ctx=loaded[0]?.context_length
    if(loaded.length===1&&Number.isSafeInteger(ctx)&&ctx>=Math.max(2048,input+reserve,reserve*2)&&ctx<cap)return ctx
  }catch{signal.throwIfAborted()}
  return cap
}
const strengths=['none','enabled','low','medium','high','xhigh','max']
function knownLevels(options){
  if(!Array.isArray(options))return []
  return [...new Set(options.map(x=>x===true||x==='on'?'enabled':x===false||x==='off'?'none':x)
    .filter(x=>strengths.includes(x)))]
}
// Ollama places layers across available GPUs / system memory. Don't force
// an unavailable GPU or assume free RAM equals dedicated VRAM.
export function tuneLocal(profile,bytes,{ram=totalmem(),free=freemem(),cpus=availableParallelism()}={}){
  if(!profile.tune||profile.kind!=='ollama')return
  const GiB=2**30,pressure=ram<10*GiB||bytes>0.55*ram,busy=pressure||free<3*GiB||free<bytes+GiB
  return {window:pressure?8192:16384,options:{num_batch:busy?64:256,
    num_thread:Math.min(busy?4:16,Math.max(1,Math.ceil(cpus/2))),
    ...(profile.layers===0?{use_mmap:true}:{}),
    ...(profile.layers==null?{}:{num_gpu:profile.layers})}}
}
function item(id,service,x){
  const profile=localProfile(service,id)
  const {kind,context,manual,chatOnly}=profile
  const bytes=Number.isSafeInteger(x.size)?x.size:0,tuning=tuneLocal(profile,bytes)
  const ollama=kind==='ollama',caps=x.capabilities
  const allowed=knownLevels(ollama?x.thinking?.values:
    caps?.reasoning?.allowed_options??x.reasoning?.allowed_options??x.effort?.supported_levels)
  const declares=Array.isArray(caps)?caps.includes('thinking'):caps?.reasoning===true
  const report=allowed.length?allowed:declares?['none','enabled']:[]
  const levels=ollama?(report.length?report:['none']):
    ['auto',...(report.length?report:manual&&caps?.reasoning!==false?['low','medium','high']:[])]
  const limits=[x.context_window,x.context_length,x.max_context_length,x.max_model_len,
    x.loaded_instances?.[0]?.config?.context_length,...Object.entries(x.model_info||{}).filter(([k])=>k.endsWith('.context_length')).map(([,n])=>n)]
    .filter(n=>Number.isSafeInteger(n)&&n>0)
  const max=limits.length?Math.min(2097152,...limits):null
  const size=Math.min(context||tuning?.window||(!ollama&&max)||16384,max||2097152)
  const textOnly=chatOnly||caps?.trained_for_tool_use===false||caps?.tools===false
  const workerSafe=!textOnly&&caps?.reasoning!==false&&report.some(x=>['enabled','medium','high','xhigh','max'].includes(x))
  const vision=!!profile.vision||(Array.isArray(caps)?caps.includes('vision'):caps?.vision===true)
  return {id,levels,workerSafe,textOnly,localContext:size,maxContext:max,...(vision?{vision}:{}),...(bytes?{bytes}:{}),...(tuning?{tuning}:{})}
}
export async function localItems(service,signal=AbortSignal.timeout(5000)){
  const {kind,url}=localEndpoint(service),ollama=kind==='ollama'
  const data=await json(service,'list',signal),models=ollama?data?.models:data?.data
  if(!Array.isArray(models)||models.length>4000)throw Error(invalid)
  // LM Studio exposes reasoning options on its native model listing.
  const extra=new Map()
  if(!ollama&&new URL(url).pathname==='/v1'&&
    (new URL(url).port==='1234'||models.some(m=>/lm[\s-]?studio/i.test(m?.owned_by)))){
    try{
      const d=await json({kind,url:url.slice(0,-3)+'/api/v1'},'list',AbortSignal.any([signal,AbortSignal.timeout(1200)]))
      if(Array.isArray(d.models))for(const x of d.models.slice(0,4000)){
        extra.set(x.key,x)
        for(const i of x.loaded_instances||[])extra.set(i.id,{...x,loaded_instances:[i]})
      }
    }catch{signal.throwIfAborted()}
  }
  const items=new Map()
  for(const x of models){
    const id=idOf(x,ollama),m=extra.get(id)
    if(!id||m&&m.type!=='llm'||items.has(id))continue
    items.set(id,item(id,service,m?{...x,...m}:x))
  }
  return [...items.values()]
}
export async function inspectModel(model,service,signal,items){
  signal??=AbortSignal.timeout(10000)
  const found=(items||await localItems(service,signal)).find(m=>m.id===model)
  if(!found)throw Error('本机服务没有列出这个模型，请刷新列表。')
  if(localEndpoint(service).kind!=='ollama')return found
  const meta=await json(service,'show',signal,{model})
  const files=meta.modelfile?.split('\n').filter(s=>/^FROM /i.test(s)).map(s=>s.slice(5).trim().replace(/^"(.*)"$/,'$1'))
  const localFile=f=>{
    if(!path.isAbsolute(f)||/^[/\\]{2}/.test(f)||!/^sha256-[a-f0-9]{64}$/i.test(path.basename(f)))return false
    return statSync(f,{throwIfNoEntry:false})?.isFile()
  }
  if(meta.details?.format!=='gguf'||meta.remote_host||meta.remote_model||!files?.length||!files.every(localFile))
    throw Error('无法确认模型文件在本机，已停止连接。')
  if(!meta.capabilities?.includes('tools'))throw Error('本机模型不支持工具调用。')
  return item(model,service,{...meta,size:found.bytes})
}
export async function discoverLocal(current){
  const candidates=[...localPresets]
  if(current&&!candidates.some(s=>endpointKey(s)===endpointKey(current)))candidates.push(localEndpoint(current))
  const found=await Promise.all(candidates.map(async service=>{
    try{return {...service,items:await localItems(service,AbortSignal.timeout(3500))}}
    catch{return null}
  }))
  return found.filter(Boolean)
}
