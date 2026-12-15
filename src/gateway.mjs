import {createServer} from 'node:http'
import {MAX_INPUT_CHARS} from './context.mjs'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {checkToolBatch,responses,localStep,compatible,systemText,lines,MessageSink,outputLimit} from './convert.mjs'
import {failure, validateModel, validateKey, providers,hasSecret,cloudBase} from './providers.mjs'

async function messagesStep(msg,res,{provider,request,key,model,signal,effort=provider==='deepseek'?'none':'auto',reasoning=new Map()}){
  const ds=provider==='deepseek'
  const think=effort!=='none'
  // Restore complete provider blocks for this tool loop without storing reasoning in desktop transcripts.
  const messages=msg.messages.map(m=>{
    const ids=m.role==='assistant'&&Array.isArray(m.content)&&m.content.filter(p=>p.type==='tool_use')
    const full=ids?.[0] && reasoning.get(ids[0].id)
    return full ? {...m,content:full} : m
  })
  const body={model,system:systemText(msg.system),messages,stream:true,
    max_tokens:Math.min(32768,msg.max_tokens||(effort==='max'?32768:8192)),
    ...(effort==='auto'?{}:{thinking:{type:think?(ds?'enabled':'adaptive'):'disabled'}}),
    ...(think&&effort!=='auto'&&effort!=='enabled'?{output_config:{effort}}:{})}
  if(msg.tools?.length)body.tools=msg.tools.map(({name,description,input_schema})=>({name,description,input_schema}))
  if(msg.tool_choice)body.tool_choice=msg.tool_choice
  const url=cloudBase(provider)+(ds?'/anthropic/v1':'')+'/messages'
  const send=()=>request(url,{method:'POST',redirect:'error',credentials:'omit',
    headers:{'content-type':'application/json',...(provider==='minimax'?{Authorization:'Bearer '+key}:{'x-api-key':key}),'anthropic-version':'2023-06-01'},body:JSON.stringify(body),signal})
  const reply=await send()
  // A bad parameter or model limit must not trigger a second request with
  // different thinking settings, especially on a metered connection.
  if(!reply.ok&&ds&&body.tools?.length&&body.thinking?.type==='enabled'&&[400,422].includes(reply.status)){
    await reply.body?.cancel().catch(()=>{})
    throw Error('DeepSeek 拒绝了本次请求（HTTP '+reply.status+'）。未自动重发或更改思考档位。请检查上下文、工具参数和模型兼容性，再决定是否关闭思考重试。')
  }
  if(!reply.ok)throw Error(failure(reply.status))
  const sink=new MessageSink(res,msg),content=[],arg=new Map(),closed=new Set(),usage={}
  const malformed=()=>{throw Error('模型响应不完整或工具参数无效。')}
  let reason,size=0
  for await(const line of lines(reply.body)){
    if((size+=line.length)>24000000)throw Error('服务商返回的数据过大。')
    if(!line.startsWith('data:'))continue
    const ev=JSON.parse(line.slice(5)),d=ev.delta,i=ev.index
    if(ev.type==='message_start'){res.report?.(ev.message.model);Object.assign(usage,ev.message.usage)}
    if(ev.type==='message_delta'){
      if(d?.stop_reason){
        if(reason&&reason!==d.stop_reason)malformed()
        reason=d.stop_reason
      }
      Object.assign(usage,ev.usage)
    }
    if(ev.type==='error')throw Error('模型响应不完整或工具参数无效。')
    if(ev.type==='content_block_start'){
      if(i!==content.length||!ev.content_block||typeof ev.content_block.type!=='string'||reason)malformed()
      content.push(ev.content_block)
      if(content[i].type==='text')sink.text(content[i].text)
    }
    if(ev.type==='content_block_delta'||ev.type==='content_block_stop'){
      if(!Number.isSafeInteger(i)||i<0||i>=content.length||closed.has(i)||reason)malformed()
      if(ev.type==='content_block_stop'){closed.add(i);continue}
      const part=content[i]
      if(d.type==='text_delta'){part.text=(part.text||'')+d.text;sink.text(d.text)}
      if(d.type==='thinking_delta')part.thinking=(part.thinking||'')+d.thinking
      if(d.type==='signature_delta')part.signature=(part.signature||'')+d.signature
      if(d.type==='input_json_delta'){
        if(part.type!=='tool_use'||typeof d.partial_json!=='string'||Object.keys(part.input||{}).length)malformed()
        arg.set(i,(arg.get(i)||'')+d.partial_json)
      }
    }
    if(ev.type==='message_stop'){
      if(reason==='max_tokens')throw outputLimit()
      if(!['end_turn','tool_use','stop_sequence'].includes(reason))throw Error('回复未完成，没有执行工具。')
      for(const [i,s] of arg)content[i].input=JSON.parse(s||'{}')
      const calls=content.filter(b=>b.type==='tool_use')
      if((reason==='tool_use')!==!!calls.length)malformed()
      checkToolBatch(calls)
      if(think&&calls.length)reasoning.set(calls[0].id,content)
      for(const t of calls)sink.tool(t.id,t.name,t.input)
      sink.finish((usage.input_tokens||0)+(usage.cache_read_input_tokens||0)+(usage.cache_creation_input_tokens||0),usage.output_tokens,false,usage.cache_read_input_tokens)
      return
    }
  }
  throw Error('回复未完成，没有执行工具。')
}
const translate={openai:responses,deepseek:messagesStep,anthropic:messagesStep,minimax:messagesStep,local:localStep,
  glm:compatible,kimi:compatible,grok:compatible,mimo:compatible,relay:compatible}
function checkInput(msg,key){
  let images=0
  function check(parts){
    if(!Array.isArray(parts))return
    for(const block of parts){
      if(block.type==='tool_result')check(block.content)
      if(block.type!=='image')continue
      const p=block.source
      if(p?.type!=='base64'||!['image/png','image/webp','image/gif','image/jpeg'].includes(p.media_type)||
        typeof p.data!=='string'||(images+=p.data.length)>27962028||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.data))
        throw Error('图片格式或大小无效。')
    }
  }
  for(const m of msg.messages||[])check(m.content)
  const raw=JSON.stringify(msg)
  if(hasSecret(raw)||key&&raw.includes(key))throw Error('上下文可能包含密钥，请移除后重试。')
  if(raw.length-images>MAX_INPUT_CHARS)throw Error('上下文过长，请拆分任务。')
}
export async function modelStep(msg,opts,onText){
  validateModel(opts.provider,opts.model)
  if(opts.provider!=='local')validateKey(opts.provider,opts.key)
  checkInput(msg,opts.key)
  let reply
  let reported
  const result={onText,report(id){
    if(reported||!id)return
    try{reported=validateModel(opts.provider,id)}catch{/* Untrusted service label. */}
  },usage:u=>opts.usage?.({...u,...(reported?{reported}:{})}),writeHead(){},end(value){reply=JSON.parse(value)}}
  const signal=opts.signal
  await translate[opts.provider]({...msg,stream:false},result,{...opts,signal})
  signal.throwIfAborted()
  if(!reply||reply.stop_reason==='max_tokens')throw Error('回复未完成，没有执行工具。')
  return reply.content
}
const json=(res,status,obj)=>{
  res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'})
  res.end(JSON.stringify(obj))
}
export async function gateway({provider,model,effort,key,relay,localService,request=fetch,signal,onError=()=>{}}) {
  validateModel(provider,model)
  if(provider!=='local')validateKey(provider,key)
  const token=randomBytes(32).toString('hex'), reasoning=new Map(), closing=new AbortController()
  const server=createServer(async(req,res)=>{
    const auth=req.headers['x-api-key']||req.headers.authorization?.replace(/^Bearer /,'')||''
    if(req.headers.host!==host||req.headers.origin||auth.length!==token.length||!/^[a-z0-9]+$/.test(auth)||!timingSafeEqual(Buffer.from(auth),Buffer.from(token)))return json(res,403,{})
    const path=req.url.split('?')[0]
    if(req.method!=='POST'||!['/v1/messages','/v1/messages/count_tokens'].includes(path))return json(res,404,{})
    const gone=new AbortController()
    res.on('close',()=>gone.abort())
    const linked=AbortSignal.any([signal,closing.signal,gone.signal])
    try{
      linked.throwIfAborted()
      const chunks=[]
      let size=0
      for await(const c of req){
        size+=c.length
        if(size>30*1024*1024)throw Error('输入内容过大，请减少附件。')
        chunks.push(c)
      }
      const raw=Buffer.concat(chunks).toString()
      if(hasSecret(raw))throw Error('上下文可能包含 API 密钥，已停止发送。请移除敏感内容后新建对话。')
      const msg=JSON.parse(raw)
      if(path.endsWith('/count_tokens'))return json(res,200,{input_tokens:Math.ceil(size/3)})
      msg.system=systemText(msg.system)+'\n当前应用框架是 TechCode，推理模型是 '+model+'，由 '+providers[provider].brand+' 提供。'
      checkInput(msg,key)
      await translate[provider](msg,res,{request,key,model,provider,relay,effort,signal:linked,reasoning,localService})
    }catch(e){
      if(signal.aborted||closing.signal.aborted||gone.signal.aborted){res.destroy();return}
      const message=e.name==='TimeoutError'?'模型服务响应超时，请重试。':
        e instanceof SyntaxError?'模型数据或工具参数解析失败，请重试。':
        /[\u3400-\u9fa5]/.test(e.message) && !/sk-/i.test(e.message)?e.message:
        '无法连接 '+providers[provider].endpoint+'，请检查服务或网络。'
      onError(message)
      const result={type:'error',error:{type:'invalid_request_error',message}}
      if(!res.headersSent)json(res,400,result)
      else res.end('event: error\ndata: '+JSON.stringify(result)+'\n\n')
    }
  })
  const close=()=>{closing.abort();server.close();server.closeAllConnections();reasoning.clear()}
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const host='127.0.0.1:'+server.address().port
  return {url:'http://'+host,token,close}
}
