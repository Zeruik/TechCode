import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {appendFileSync,mkdirSync,mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'

const version='2026-07-28',ext='io.modelcontextprotocol/tasks'
export const label='ORCHID-729104'
export async function provider(t,{directory,port=0}={}){
  const root=directory??mkdtempSync(join(tmpdir(),'tc-mcp-reopen-'))
  if(!port)for(const folder of ['home','project'])mkdirSync(join(root,folder))
  const audit=join(root,'events.ndjson'),output=join(root,'project','one.txt')
  const f={root,output,calls:[],models:[],task:'server-id-'+randomUUID(),errors:[],writes:0,now:0,inputs:[]}
  if(port)f.now=readFileSync(audit,'utf8').trim().split('\n').length
  const record=kind=>appendFileSync(audit,JSON.stringify({seq:++f.now,kind,at:Date.now()})+'\n')
  f.record=record
  f.events=()=>readFileSync(audit,'utf8').trim().split('\n').map(JSON.parse)
  f.finish=()=>{
    // Count all write attempts independently of the no-clobber check.
    record('write-attempt')
    f.writes++
    writeFileSync(output,'synthetic receipt '+label+'\n',{flag:'wx'})
    record('written')
    f.end=true
  }
  function model(req,res,msg){
    res.setHeader('Content-Type','application/json')
    if(req.url==='/api/tags')return res.end(JSON.stringify({models:[{name:'local:tiny',details:{format:'gguf'},size:2000000}]}))
    if(req.url==='/api/show'){
      const file=join(root,'sha256-'+'d'.repeat(64))
      writeFileSync(file,'fixture')
      return res.end(JSON.stringify({modelfile:'FROM '+file,details:{format:'gguf'},capabilities:['tools','thinking']}))
    }
    if(req.url==='/api/chat'&&f.onChat){
      f.models.push(msg)
      const message=f.onChat(msg)
      return res.end(JSON.stringify({done:true,message,prompt_eval_count:90,eval_count:20})+'\n')
    }
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'synthetic/local',max_model_len:16384}]}))
    if(req.url!=='/v1/chat/completions'){res.writeHead(400);return res.end('{}')}
    f.models.push(msg)
    if(f.dropAfterTool&&msg.messages.some(x=>x.role==='tool'))return res.destroy()
    const name=msg.tools?.find(t=>t.function.name.endsWith('__renderOne'))?.function.name
    const call=name&&(f.forceCall||!JSON.stringify(msg.messages).includes(label))
    const message=call?{role:'assistant',tool_calls:[{id:'caller',type:'function',index:0,function:{name,arguments:JSON.stringify(f.args||{})}}]}:
      {role:'assistant',content:JSON.stringify(msg.messages).includes(label)?label:'no receipt'}
    res.end(JSON.stringify({choices:[{message,finish_reason:call?'tool_calls':'stop'}]}))
  }
  const server=createServer(async(req,res)=>{
    let raw=''
    for await(const part of req)raw+=part
    const msg=JSON.parse(raw||'{}')
    if(req.url!=='/mcp')return model(req,res,msg)
    const {id,method,params}=msg
    f.calls.push(method)
    record(method)
    const reject=(code,message='synthetic')=>{res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({jsonrpc:'2.0',id,error:{code,message}}))}
    const reply=result=>{
      const json=JSON.stringify({id,jsonrpc:'2.0',result:{resultType:'complete',...result}})
      if(f.sse){
        res.writeHead(200,{'Content-Type':'text/event-stream'})
        res.write('data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}'+'\n\n')
        res.write('data: '+json.slice(0,19));res.end(json.slice(19)+'\n\n')
      }else{res.setHeader('Content-Type','application/json');res.end(json)}
    }
    const meta=params?._meta
    if(meta?.['io.modelcontextprotocol/protocolVersion']!==version||req.headers['mcp-protocol-version']!==version||
       req.headers['mcp-method']!==method||!meta?.['io.modelcontextprotocol/clientInfo']?.name||
       !meta?.['io.modelcontextprotocol/clientCapabilities']?.extensions?.[ext]||
       (method==='tools/call'&&req.headers['mcp-name']!=='renderOne')){
      f.errors.push('bad negotiation for '+method)
      return reject(-32021)
    }
    if(method==='server/discover')return reply({supportedVersions:[version],capabilities:{tools:{},extensions:f.noTasks?{}:{[ext]:{}}},
      _meta:{'io.modelcontextprotocol/serverInfo':{name:'Atlas',version:'1'}}})
    if(method==='tools/list')return reply({tools:[{name:'renderOne',description:f.description||'输出单个合成标记，返回编号',
      inputSchema:f.schema||{type:'object',properties:{},additionalProperties:false}}]})
    const state=()=>({taskId:f.task,status:'working',createdAt:f.created,lastUpdatedAt:new Date().toISOString(),
      ttlMs:f.ttl??600000,pollIntervalMs:f.interval||0})
    const done=()=>({...state(),status:'completed',result:{content:[{type:'text',text:label}]}})
    const question=()=>({...state(),status:'input_required',inputRequests:{compact:{method:'elicitation/create',
      params:{mode:'form',message:'精简合成结果吗？',requestedSchema:{type:'object',properties:{short:{type:'boolean'}},required:['short']}}}}})
    if(method==='tools/call'){
      if(f.created){f.errors.push('duplicate call');return reject(-32602)}
      f.created=new Date().toISOString()
      if(f.onStart)return f.onStart({res,reply,reject,state,done,question})
      return reply({resultType:'task',...state()})
    }
    if(params.taskId!==f.task){f.errors.push('mismatched id');return reject(-32602)}
    if(method==='tasks/get'){
      if(f.onGet)return f.onGet({res,reply,reject,state,done,question})
      return reply(f.end?done():state())
    }
    if(method==='tasks/update'){
      f.inputs.push(params.inputResponses)
      if(f.onUpdate)return f.onUpdate({reply,res})
      return reply({})
    }
    if(method==='tasks/cancel'){
      if(f.onCancel)return f.onCancel({reply,res})
      return reply({})
    }
    f.errors.push('unexpected '+method)
    reject(-32601)
  })
  await new Promise((r,reject)=>server.once('error',reject).listen(port,'127.0.0.1',r))
  f.port=server.address().port
  f.model={kind:'compatible',url:'http://127.0.0.1:'+f.port+'/v1',model:'synthetic/local',context:16384}
  if(!port)writeFileSync(join(root,'project','.mcp.json'),JSON.stringify({mcpServers:{Atlas:{url:'http://127.0.0.1:'+f.port+'/mcp'}}}))
  t.after(()=>{
    f.closeHost?.()
    server.closeAllConnections()
    server.close()
    if(!directory)rmSync(root,{recursive:true,force:true,maxRetries:3})
  })
  return f
}
