import {randomUUID} from 'node:crypto'
import {failure,toolLabels,cloudBase,cloudHeaders} from './providers.mjs'
import {ollamaFailure,localRequest,inspectModel,residentStoryContext} from './local-transport.mjs'
import {localProfile} from './local-profile.mjs'

const blocks=v=>Array.isArray(v)?v:typeof v==='string'?[{type:'text',text:v}]:[]
const plain=v=>blocks(v).filter(x=>x.type==='text').map(x=>x.text).join('\n')
export const systemText=v=>plain(v).replace(/^x-anthropic-billing-header:.*$/gmi,'').trim()
const images=v=>blocks(v).filter(x=>x.type==='image'&&x.source?.type==='base64').map(x=>x.source)
const shortid=prefix=>prefix+randomUUID().replaceAll('-','')

export function responsesBody(msg,model,reasoning=new Map(),effort='auto') {
  const input=[]
  function pushImages(v){
    for(const s of images(v))input.push({role:'user',content:[{type:'input_image',image_url:'data:'+s.media_type+';base64,'+s.data}]})
  }
  for(const m of msg.messages){
    for(const p of blocks(m.content)){
      if(p.type==='text'&&p.text)input.push({role:m.role,content:p.text})
      if(p.type==='tool_use'){
        input.push(...(reasoning.get(p.id)||[]),{type:'function_call',name:p.name,arguments:JSON.stringify(p.input),call_id:p.id})
      }
      if(p.type==='tool_result'){
        input.push({type:'function_call_output',call_id:p.tool_use_id,output:(p.is_error?'工具未执行成功。\n':'')+(plain(p.content)||'（见附加内容）')})
        pushImages(p.content)
      }
      if(p.type==='image')pushImages([p])
    }
  }
  const tools=(msg.tools||[]).filter(t=>t.input_schema).map(t=>({type:'function',name:t.name,description:t.description||'',parameters:t.input_schema,strict:false}))
  return {model,store:false,stream:true,instructions:systemText(msg.system),input,include:['reasoning.encrypted_content'],
    ...(effort!=='auto'?{reasoning:{effort}}:{}),
    max_output_tokens:Math.max(msg.tools?.length?1024:128,Math.min(msg.max_tokens || (['xhigh','max'].includes(effort)?32768:8192),32768)),
    ...(tools.length?{tools,parallel_tool_calls:false,tool_choice:msg.tool_choice?.type==='tool'?{type:'function',name:msg.tool_choice.name}:'auto'}:{})}
}

export async function* lines(body){
  let rest=''
  const decoder=new TextDecoder()
  for await (const chunk of body) {
    rest+=decoder.decode(chunk,{stream:true})
    if (rest.length>24000000) throw Error('服务商返回的数据过大。')
    let i
    while((i=rest.indexOf('\n'))>=0) {
      yield rest.slice(0,i).replace(/\r$/,'')
      rest=rest.slice(i+1)
    }
  }
  rest+=decoder.decode()
  if(rest) yield rest
}

export const outputLimit=()=>Error('模型已达到本轮输出上限。已显示的内容会保留，这段未完成响应中的工具没有执行。可以从这里继续。')

// Convert live text and complete calls only. Never dispatch partially streamed arguments.
export class MessageSink {
  constructor(res, req) {
    this.res=res
    this.live=Boolean(req.stream)
    this.content=[]
    this.header={id:shortid('msg_'),type:'message',role:'assistant',content:[],model:req.model,stop_reason:null,stop_sequence:null,usage:{input_tokens:0,output_tokens:0}}
    if(this.live)res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'})
    this.emit('message_start',{message:this.header})
  }
  emit(type,obj) {
    if(this.live)this.res.write('event: '+type+'\ndata: '+JSON.stringify({type,...obj})+'\n\n')
  }
  text(text){
    if(!text)return
    if(this.open==null){
      this.open=this.content.length
      const content_block={type:'text',text:''}
      this.content.push(content_block)
      this.emit('content_block_start',{index:this.open,content_block})
    }
    this.content[this.open].text+=text
    this.res.onText?.(text)
    this.emit('content_block_delta',{index:this.open,delta:{type:'text_delta',text}})
  }
  close(){
    if(this.open!=null)this.emit('content_block_stop',{index:this.open})
    this.open=null
  }
  tool(id,name,input){
    if(!input||typeof input!=='object'||Array.isArray(input))throw Error('模型返回了不完整的工具参数，操作未执行。')
    this.close()
    this.called=true
    const index=this.content.length
    const content_block={type:'tool_use',id,name,input:{}}
    this.content.push({...content_block,input})
    this.emit('content_block_start',{index,content_block})
    this.emit('content_block_delta',{index,delta:{type:'input_json_delta',partial_json:JSON.stringify(input)}})
    this.emit('content_block_stop',{index})
  }
  finish(input_tokens,output_tokens,cut=false,cached=0,reasoning=0){
    this.res.usage?.({input:input_tokens,output:output_tokens,cached,reasoning})
    this.close()
    if(!this.content.length) throw Error('模型未返回可显示的内容，请重试或更换模型。')
    const usage={input_tokens:input_tokens||0,output_tokens:output_tokens||0}
    const stop_reason=cut?'max_tokens':this.called?'tool_use':'end_turn'
    if(this.live){
      this.emit('message_delta',{delta:{stop_reason,stop_sequence:null},usage})
      this.emit('message_stop',{})
      this.res.end()
    }else{
      this.res.writeHead(200,{'content-type':'application/json'})
      this.res.end(JSON.stringify({...this.header,content:this.content,stop_reason,usage}))
    }
  }
}

// Validate the entire batch before the first operation is visible to a
// streaming client. Correlation ids are scoped to a single model response.
export function checkToolBatch(calls){
  const ids=new Set()
  for(const {id,name,input} of calls){
    if(typeof id!=='string'||!id.trim()||ids.has(id)||typeof name!=='string'||!name.trim()||
      !input||typeof input!=='object'||Array.isArray(input))throw Error('模型响应不完整或工具参数无效。')
    ids.add(id)
  }
}

export async function responses(req,res,{key,model,request,signal,reasoning,effort}) {
  const upstream=await request('https://api.openai.com/v1/responses',{
    method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},credentials:'omit',redirect:'error',
    body:JSON.stringify(responsesBody(req,model,reasoning,effort)),signal
  })
  if(!upstream.ok)throw Error(failure(upstream.status))
  const sink=new MessageSink(res,req)
  for await (const line of lines(upstream.body)){
    if(!line.startsWith('data:')||line.slice(5).trim()==='[DONE]')continue
    const ev=JSON.parse(line.slice(5))
    if(ev.type==='response.output_text.delta'||ev.type==='response.refusal.delta') sink.text(ev.delta)
    if(ev.type==='error'||ev.type==='response.failed')throw Error('OpenAI 请求失败，请检查模型权限、账户额度或网络。')
    if(ev.type==='response.incomplete')throw Error('OpenAI 提前结束了回复，未执行本轮工具。请缩小任务范围后重试。')
    if(ev.type==='response.completed'){
      const {output,usage}=ev.response
      res.report?.(ev.response.model)
      const calls=output.filter(x=>x.type==='function_call').map(x=>({...x,args:JSON.parse(x.arguments)}))
      checkToolBatch(calls.map(c=>({id:c.call_id,name:c.name,input:c.args})))
      const thinking=output.filter(x=>x.type==='reasoning'&&x.encrypted_content)
      if(thinking.length && calls.length)reasoning.set(calls[0].call_id,thinking)
      if(!sink.content.length) for(const item of output)if(item.type==='message'){
        for(const bit of item.content||[])sink.text(bit.text||bit.refusal)
      }
      for(const call of calls)sink.tool(call.call_id,call.name,call.args)
      sink.finish(usage?.input_tokens,usage?.output_tokens,false,usage?.input_tokens_details?.cached_tokens,usage?.output_tokens_details?.reasoning_tokens)
      return
    }
  }
  throw Error('OpenAI 的回复流中断，操作未完成。')
}

const localFields={
  Read:'file_path offset limit',Glob:'pattern path',Grep:'pattern path glob output_mode',
  Write:'file_path content', Edit:'file_path old_string new_string replace_all',Bash:'command description'
}
export function localBody(req,model,effort='none'){
  const messages=[{role:'system',content:systemText(req.system)}], names=new Map()
  for(const m of req.messages){
    const calls=[]
    for(const p of blocks(m.content)){
      if(p.type==='tool_result'){
        const content=(p.is_error?'工具失败：':'')+plain(p.content)
        messages.push({role:'tool',tool_name:names.get(p.tool_use_id),content:content.length>7200?content.slice(0,7200)+'\n（内容过长，请分段读取）':content})
        if(images(p.content).length)messages.push({role:'user',content:'读取到的图片',images:images(p.content).map(s=>s.data)})
      }
      if(p.type==='tool_use'){
        calls.push({function:{name:p.name,arguments:p.input}})
        names.set(p.id,p.name)
      }
    }
    const content=plain(m.content).trim()
    const img=images(m.content).map(s=>s.data)
    if(content||calls.length||img.length)messages.push({role:m.role,content,...(calls.length?{tool_calls:calls}:{}),...(img.length?{images:img}:{})})
  }
  const tools=(req.tools||[]).filter(t=>Object.hasOwn(localFields,t.name)).map(t=>{
    const required=t.input_schema.required||[]
    const properties={}
    for (const k of new Set([...localFields[t.name].split(' '),...required])){
      const prop=t.input_schema.properties?.[k]
      if(prop)properties[k]={type:prop.type||'string',...(prop.enum?{enum:prop.enum}:{})}
    }
    return {type:'function',function:{name:t.name,description:t.description||toolLabels[t.name],parameters:{type:'object',properties,required}}}
  })
  for(const t of req.tools||[])if(!Object.hasOwn(localFields,t.name)&&t.input_schema)tools.push({type:'function',function:{name:t.name,description:t.description,parameters:t.input_schema}})
  const think=effort==='enabled'?true:effort==='none'?false:effort
  return {model,messages,tools,stream:true,think,options:{num_ctx:16384,num_predict:req.max_tokens&&req.max_tokens<512?req.max_tokens:think?8192:4096,temperature:0.25}}
}

export async function localStep(req,res,opts){
  const {model,signal,worker}=opts,profile=localProfile(opts.localService,model)
  // Local transports use a direct HTTP client. Metadata may take time to
  // load, and the phone lease can expire before we send any conversation.
  if(opts.phoneLive&&!opts.phoneLive())throw Error('手机授权已结束。')
  const info=await inspectModel(model,profile,signal)
  if(opts.phoneLive&&!opts.phoneLive())throw Error('手机授权已结束。')
  const effort=opts.effort||info.levels[0]
  if(!info.levels.includes(effort)||worker&&(!info.workerSafe||!['enabled','medium','high','xhigh','max'].includes(effort)))
    throw Error('本机模型不支持所选思考档位。请刷新模型列表后重试。')
  if(profile.kind==='compatible')return compatible(req,res,{...opts,profile,info,effort})
  const body=localBody(req,model,effort)
  if(opts.wordParagraphSchema&&!body.tools?.length)body.format=opts.wordParagraphSchema
  if(opts.storySchema&&!body.tools?.length)body.format=opts.storySchema
  Object.assign(body.options,info.tuning?.options)
  body.options.num_ctx=info.localContext
  if(opts.storySchema||opts.storyDraft){
    body.options.temperature=.15
    const resident=await residentStoryContext(profile,body,signal,opts.storyDraft)
    if(resident<body.options.num_ctx){
      // Auto-tuned batch and thread counts are also runner settings. Sending
      // them unconditionally may force a reload even when the context fits.
      delete body.options.num_batch
      delete body.options.num_thread
      body.options.num_ctx=resident
    }
  }
  body.options.num_predict=Math.min(body.options.num_predict,Math.floor(body.options.num_ctx/2))
  signal?.throwIfAborted()
  if(opts.phoneLive&&!opts.phoneLive())throw Error('手机授权已结束。')
  const upstream=await localRequest(profile,'chat',signal,body)
  const sink=new MessageSink(res,req)
  const calls=[]
  for await(const line of lines(upstream)){
    if(!line.trim())continue
    const ev=JSON.parse(line)
    if(ev.error)throw Error(ollamaFailure(ev.error))
    sink.text(ev.message?.content)
    calls.push(...(ev.message?.tool_calls||[]))
    if(ev.done){
      if(ev.done_reason==='length')throw Error('达到本地输出长度上限，请将任务拆小。')
      for(const t of calls) sink.tool(shortid('toolu_'),t.function.name,t.function.arguments)
      res.report?.(ev.model)
      sink.finish(ev.prompt_eval_count,ev.eval_count)
      return
    }
  }
  throw Error('本地模型的回复流中断。')
}
export const ollama=localStep

function compatibleBody(req,{model,effort='auto',info={},reasoning,provider}){
  const messages=[{role:'system',content:systemText(req.system)}]
  for(const m of req.messages){
    const calls=[],content=plain(m.content),pictures=images(m.content)
    for(const p of blocks(m.content)){
      if(p.type==='tool_result'){
        messages.push({role:'tool',tool_call_id:p.tool_use_id,content:(p.is_error?'工具失败：':'')+plain(p.content)})
        pictures.push(...images(p.content))
      }
      if(p.type==='tool_use')calls.push({id:p.id,type:'function',function:{name:p.name,arguments:JSON.stringify(p.input)}})
    }
    if(calls.length){
      const thought=reasoning?.get(calls[0].id)
      messages.push({role:'assistant',content:content||null,tool_calls:calls,...(thought?{reasoning_content:thought}:{})})
    }else if(content&&!pictures.length)messages.push({role:m.role,content})
    if(pictures.length)messages.push({role:'user',content:[{type:'text',text:content||'读取到的图片'},
      ...pictures.map(p=>({type:'image_url',image_url:{url:'data:'+p.media_type+';base64,'+p.data}}))]})
  }
  const tools=info.textOnly?[]:(req.tools||[]).map(t=>({type:'function',function:{name:t.name,description:t.description,parameters:t.input_schema}}))
  const toggle=['mimo','kimi','glm'].includes(provider)&&['enabled','none'].includes(effort)
  return {model,messages,stream:true,stream_options:{include_usage:true},
    [provider==='mimo'||provider==='relay'&&/^gpt-[56]/.test(model)?'max_completion_tokens':'max_tokens']:
      Math.min(req.max_tokens||(['max','high','xhigh'].includes(effort)?32768:8192),info.localContext?Math.floor(info.localContext/4):32768),
    ...(effort==='auto'?{}:toggle?{thinking:{type:effort==='none'?'disabled':'enabled'}}:{reasoning_effort:effort==='enabled'?'medium':effort}),
    ...(tools.length?{tools,tool_choice:'auto'}:{})}
}

// Never dispatch a partial tool call. Reasoning fields are transient and stay
// out of the transcript, including when a tool loop needs reasoning_content.
export async function compatible(req,res,opts){
  const body=compatibleBody(req,opts),allowed=new Set(body.tools?.map(t=>t.function.name))
  let stream,contentType
  if(opts.profile){
    if(opts.wordParagraphSchema&&!body.tools?.length){
      body.response_format={type:'json_schema',json_schema:{name:'paragraphs',strict:true,schema:opts.wordParagraphSchema}}
    }
    stream=await localRequest(opts.profile,'chat',opts.signal,body)
    contentType=stream.headers['content-type']
  }else{
    const {provider,relay,key,signal}=opts
    const r=await opts.request(cloudBase(provider,relay)+'/chat/completions',{method:'POST',redirect:'error',credentials:'omit',
      headers:{'content-type':'application/json',...cloudHeaders(provider,key)},signal,body:JSON.stringify(body)})
    if(!r.ok)throw Error(failure(r.status))
    stream=r.body;contentType=r.headers.get('content-type')
  }
  const sink=new MessageSink(res,req),calls=new Map()
  let finished,usage,thought='',bytes=0
  const malformed=()=>{throw Error('模型响应不完整或工具参数无效。')}
  function accept(o){
    if(o.error||!Array.isArray(o.choices))malformed()
    res.report?.(o.model)
    if(o.usage)usage=o.usage
    const c=o.choices[0]
    if(!c)return
    if(finished||c.index&&c.index!==0)malformed()
    const m=c.delta||c.message
    if(typeof m?.content==='string')sink.text(m.content)
    if(typeof m?.reasoning_content==='string')thought+=m.reasoning_content
    for(const [n,p] of (m?.tool_calls||[]).entries()){
      const i=p.index??n
      if(!Number.isSafeInteger(i)||i<0||p.type&&p.type!=='function')malformed()
      const call=calls.get(i)||{id:shortid('toolu_'),name:'',args:''}
      if(!opts.profile&&p.id){
        if(!/^[\w:./-]{1,200}$/.test(p.id))malformed()
        call.id=p.id
      }
      call.name+=p.function?.name||''
      call.args+=p.function?.arguments||''
      calls.set(i,call)
    }
    if(c.finish_reason)finished=c.finish_reason
  }
  try{
    if(contentType?.startsWith('application/json')){
      const parts=[]
      for await(const p of stream){
        if((bytes+=p.length)>8000000)malformed()
        parts.push(p)
      }
      accept(JSON.parse(Buffer.concat(parts).toString()))
    }else{
      let done=false
      for await(const line of lines(stream)){
        if((bytes+=line.length)>24000000)malformed()
        if(!line.startsWith('data:'))continue
        const value=line.slice(5).trim()
        if(value==='[DONE]'){done=true;break}
        accept(JSON.parse(value))
      }
      if(!done)malformed()
    }
    if(finished==='length')throw outputLimit()
    if(!['stop','tool_calls'].includes(finished)||finished==='tool_calls'&&!calls.size)malformed()
    // Keep protocol validation independent of batch size. A sparse index never
    // allocates a sparse array and duplicate receipts cannot be paired safely.
    const ids=new Set()
    const output=Array.from({length:calls.size},(_,i)=>{
      const t=calls.get(i)
      if(!allowed.has(t?.name)||ids.has(t.id))malformed()
      ids.add(t.id)
      const input=JSON.parse(t.args)
      if(!input||typeof input!=='object'||Array.isArray(input))malformed()
      return {...t,input}
    })
    opts.signal.throwIfAborted()
    if(output.length&&thought)opts.reasoning?.set(output[0].id,thought)
    for(const t of output)sink.tool(t.id,t.name,t.input)
    sink.finish(usage?.prompt_tokens,usage?.completion_tokens,false,
      usage?.prompt_tokens_details?.cached_tokens,usage?.completion_tokens_details?.reasoning_tokens)
  }catch(e){
    if(e instanceof SyntaxError||e instanceof TypeError)malformed()
    throw e
  }finally{stream.destroy?.()}
}
