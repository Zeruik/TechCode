// Negotiate on discovery only. An application request is never a protocol probe.
import {randomUUID} from 'node:crypto'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {SSEClientTransport} from '@modelcontextprotocol/sdk/client/sse.js'
import {ListToolsResultSchema,McpError} from '@modelcontextprotocol/sdk/types.js'
import {createParser} from 'eventsource-parser'
import {taskVersion,extension} from './mcp-task.mjs'
import {headerPlan,callHeaders} from './mcp-headers.mjs'
import {version} from './team.mjs'

const info={name:'TechCode',version}
const sizeLimit=8*1024*1024
const invalid=()=>Error('插件应答无效，请检查本机服务。')
const timed=(signal,ms)=>AbortSignal.any([signal,AbortSignal.timeout(ms)])
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
const capabilities='io.modelcontextprotocol/clientCapabilities'
function request(method,params,tasks){
  return {id:randomUUID(),jsonrpc:'2.0',method,params:{...params,_meta:{
    'io.modelcontextprotocol/protocolVersion':taskVersion,
    'io.modelcontextprotocol/clientInfo':info,
    [capabilities]:tasks?{extensions:{[extension]:{}},elicitation:{form:{}}}:{}
  }}}
}
function unpack(req,msg){
  if(msg?.jsonrpc!=='2.0'||msg.id!==req.id||'method' in msg)throw invalid()
  if('error' in msg){
    if('result' in msg||!Number.isSafeInteger(msg.error?.code))throw invalid()
    throw new McpError(msg.error.code,'本机 MCP 服务拒绝了请求。')
  }
  if(!object(msg.result))throw invalid()
  return msg.result
}

// A legacy initialize must share the already approved process. The SDK starts
// the transport itself, so share a single start promise across the hand-off.
class Pipe extends StdioClientTransport{
  start(){return this.started??=super.start()}
}
function stdio(transport){
  const pending=new Map()
  let closed=false
  const fail=()=>{
    closed=true
    for(const p of pending.values())p.reject(invalid())
  }
  transport.onclose=fail
  transport.onerror=fail
  transport.onmessage=msg=>{
    if('method' in msg)return
    pending.get(msg.id)?.resolve(msg)
  }
  return async(req,signal)=>{
    signal.throwIfAborted()
    if(closed)throw invalid()
    let stop
    try{
      const msg=await new Promise((resolve,reject)=>{
        pending.set(req.id,{resolve,reject})
        stop=()=>{
          // Abandon only this in-flight exchange. Cancelling a durable task
          // requires its own user decision and a tasks/cancel receipt.
          transport.send({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:req.id}}).catch(()=>{})
          reject(signal.reason)
        }
        signal.addEventListener('abort',stop,{once:true})
        transport.send(req).catch(reject)
      })
      return unpack(req,msg)
    }finally{
      pending.delete(req.id)
      signal.removeEventListener('abort',stop)
    }
  }
}

async function responseMessage(res,req){
  const type=res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if(!res.body||!['application/json','text/event-stream'].includes(type)){
    await res.body?.cancel()
    throw invalid()
  }
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let bytes=0,json='',reply
  const parser=type==='text/event-stream'&&createParser({
    onEvent({data}){
      const msg=JSON.parse(data)
      if(msg?.jsonrpc==='2.0'&&msg.id===undefined&&msg.method?.startsWith('notifications/'))return
      if(reply||msg?.id!==req.id)throw invalid()
      reply=msg
    }
  })
  for await(const part of res.body){
    bytes+=part.length
    if(bytes>sizeLimit)throw invalid()
    const chunk=decoder.decode(part,{stream:true})
    if(parser){
      parser.feed(chunk)
      if(reply)return reply
    }else json+=chunk
  }
  if(parser)throw invalid()
  return JSON.parse(json+decoder.decode())
}

function localHttp(url,headersByTool){
  return async(req,signal)=>{
    const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream',
      'MCP-Protocol-Version':taskVersion,'Mcp-Method':req.method}
    if(req.method==='tools/call')Object.assign(headers,callHeaders(headersByTool.get(req.params.name),req.params))
    const res=await fetch(url,{method:'POST',headers,body:JSON.stringify(req),signal,redirect:'error',credentials:'omit'})
    try{
      const msg=await responseMessage(res,req)
      if(!res.ok&&!msg?.error)throw invalid()
      if(!res.ok&&msg?.error&&msg.id==null)msg.id=req.id
      return unpack(req,msg)
    }catch(e){
      if(res.status===400)throw Object.assign(e,{badRequest:true})
      throw e
    }
  }
}

export async function connectMcp(cfg,project,env,signal,{recover=false,tasks=false}={}){
  signal.throwIfAborted()
  const pipe=cfg.type==='stdio'?new Pipe({...cfg,cwd:project,env:{...env,...cfg.env},stderr:'ignore',maxBufferSize:sizeLimit}):null
  const url=!pipe&&new URL(cfg.url)
  if(url&&(!['127.0.0.1','[::1]'].includes(url.hostname)||url.protocol!=='http:'||
    url.username||url.password||url.search||url.hash))throw Error('只接入本机 MCP 服务。')
  let discovery,exchange
  const headersByTool=new Map()
  try{
    if(cfg.type!=='sse'){
      exchange=pipe?stdio(pipe):localHttp(url,headersByTool)
      if(pipe)await pipe.start()
      signal.throwIfAborted()
      try{
        discovery=await exchange(request('server/discover',{},tasks),timed(signal,pipe?2500:10000))
      }catch(e){
        signal.throwIfAborted()
        if(recover||[-32020,-32021,-32022].includes(e.code)||!pipe&&!e.badRequest)
          throw Error('未能协商 MCP 版本，未重试工具调用。')
      }
    }
    if(discovery){
      if(discovery.resultType!=='complete'||!Array.isArray(discovery.supportedVersions)||
        !discovery.supportedVersions.includes(taskVersion)||!object(discovery.capabilities?.tools))
        throw Error('此插件未提供兼容的 MCP 工具协议。')
      const negotiated=tasks&&!!object(discovery.capabilities.extensions?.[extension])
      const rpc=(method,params,abort=signal)=>exchange(request(method,params,negotiated),abort)
      return {discovery,negotiated,rpc,
        close:async()=>{if(pipe)await pipe.close()},
        // Header conversion can fail before the first byte leaves the host.
        // Check it before recording an in-flight action or asking for consent.
        validateCall(name,args){
          if(!pipe)callHeaders(headersByTool.get(name),{name,arguments:args})
        },
        listTools:async(params,options)=>{
          const result=await rpc('tools/list',params,options.signal)
          if(result.resultType!=='complete')throw invalid()
          const page=ListToolsResultSchema.parse(result)
          if(!pipe)page.tools=page.tools.filter(t=>{
            const plan=headerPlan(t.inputSchema)
            if(!plan||headersByTool.has(t.name))return false
            headersByTool.set(t.name,plan)
            return true
          })
          return page
        },
        callTool:async(params,_,options)=>{
          const result=await rpc('tools/call',params,timed(options.signal,options.timeout))
          if(result.resultType!=='complete'||!Array.isArray(result.content))throw invalid()
          return result
        }}
    }
    if(recover)throw Error('服务不再支持原任务协议。')
    if(pipe)pipe.onmessage=pipe.onclose=pipe.onerror=undefined
    const client=new Client(info)
    const legacy=pipe||(cfg.type==='sse'?new SSEClientTransport(url):new StreamableHTTPClientTransport(url))
    try{
      await client.connect(legacy,{signal,timeout:20000})
      return client
    }catch(e){await client.close().catch(()=>{});throw e}
  }catch(e){if(pipe)await pipe.close().catch(()=>{});throw e}
}

export async function* mcpToolPages(client,signal){
  const listing=timed(signal,15000),seen=new Set()
  let cursor
  for(let page=0;page<8;page++){
    listing.throwIfAborted()
    const result=await client.listTools(cursor===undefined?undefined:{cursor},{signal:listing,timeout:15000})
    yield result.tools
    cursor=result.nextCursor
    if(cursor===undefined||seen.has(cursor))return
    seen.add(cursor)
  }
}
