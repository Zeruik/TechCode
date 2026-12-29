import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {connectMcp,mcpToolPages} from '../src/mcp-transport.mjs'
import {callHeaders,headerPlan} from '../src/mcp-headers.mjs'
import {extension,taskVersion} from '../src/mcp-task.mjs'

async function endpoint(t,handler){
  const requests=[]
  const server=createServer(async(req,res)=>{
    let data=''
    for await(const chunk of req)data+=chunk
    if(!data){res.writeHead(405);res.end();return}
    const msg=JSON.parse(data)
    requests.push({msg,headers:req.headers})
    const send=(data,code=200)=>{
      res.writeHead(code,{'Content-Type':'application/json'})
      res.end(JSON.stringify({jsonrpc:'2.0',id:msg.id,...data}))
    }
    handler(msg,send,res)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const cfg={type:'http',url:'http://127.0.0.1:'+server.address().port+'/test'}
  const signal=AbortSignal.timeout(15000)
  const cleanup=[]
  t.after(async()=>{
    for(const client of cleanup)await client.close()
    server.closeAllConnections()
    server.close()
  })
  return {cfg,requests,signal,connect:async opts=>{
    const client=await connectMcp(cfg,'.',{},signal,{tasks:true,...opts})
    cleanup.push(client)
    return client
  }}
}
const object=properties=>({type:'object',properties})
const field=(header,type='string')=>({type,'x-mcp-header':header})
const caps='io.modelcontextprotocol/clientCapabilities'
const pages=async(c,signal)=>{
  const rows=[]
  for await(const page of mcpToolPages(c,signal))rows.push(...page)
  return rows
}

test('protocol version error never falls back to a legacy initialize or an unapproved transport',async t=>{
  const h=await endpoint(t,(_,send)=>send({error:{code:-32022,message:'Unsupported version',data:{supported:['later']}}},400))
  await assert.rejects(h.connect(),/协商/)
  assert.deepEqual(h.requests.map(r=>r.msg.method),['server/discover'])
  for(const url of ['https://localhost/','http://127.0.0.1:123/a?q=1','http://invalid.example/'])
    await assert.rejects(connectMcp({...h.cfg,url},'.',{},h.signal),/只接入本机/)
})

test('legacy HTTP initializes only after a failed probe, without changing the old tool call',async t=>{
  const h=await endpoint(t,(msg,send,res)=>{
    if(msg.method==='server/discover')return send({error:{code:-32600,message:'Initialize first'}},400)
    if(msg.method==='initialize')return send({result:{protocolVersion:msg.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1'}}})
    if(msg.method==='notifications/initialized'){res.writeHead(202);res.end();return}
    if(msg.method==='tools/list')return send({result:{tools:[{name:'old',inputSchema:object({})}]}})
    if(msg.method==='tools/call')return send({result:{content:[{type:'text',text:'ok'}]}})
    res.writeHead(400);res.end()
  })
  const c=await h.connect()
  assert.deepEqual((await pages(c,h.signal)).map(x=>x.name),['old'])
  const out=await c.callTool({name:'old',arguments:{}})
  assert.equal(out.content[0].text,'ok')
  assert.deepEqual(h.requests.map(r=>r.msg.method),['server/discover','initialize','notifications/initialized','tools/list','tools/call'])
  assert.equal(h.requests.at(-1).msg.params._meta?.[caps],undefined)
})

test('a modern sync-only endpoint keeps its full request metadata but receives no task capability on tools/call',async t=>{
  const h=await endpoint(t,(msg,send)=>{
    if(msg.method==='server/discover')return send({result:{resultType:'complete',supportedVersions:[taskVersion],capabilities:{tools:{}}}})
    if(msg.method==='tools/list')return send({result:{resultType:'complete',tools:[
      {name:'bad',inputSchema:object({x:field('Zone'),y:field('zone')})},
      {name:'sync',inputSchema:object({x:object({name:field('Title'),n:field('Size','integer')})})}]}})
    send({result:{resultType:'complete',content:[{type:'text',text:'ok'}]}})
  })
  const c=await h.connect()
  assert.equal(c.negotiated,false)
  assert.deepEqual((await pages(c,h.signal)).map(x=>x.name),['sync'])
  await c.callTool({name:'sync',arguments:{x:{name:'合成样本',n:8}}},null,{signal:h.signal,timeout:15000})
  const {headers,msg}=h.requests.at(-1)
  assert.equal(headers['mcp-param-title'],'=?base64?'+Buffer.from('合成样本').toString('base64')+'?=')
  assert.equal(headers['mcp-param-size'],'8')
  assert.equal(headers['mcp-name'],'sync')
  assert.equal(msg.params._meta[caps].extensions?.[extension],undefined)
  for(const req of h.requests){
    assert.equal(req.headers['mcp-protocol-version'],taskVersion)
    assert.equal(req.msg.params._meta['io.modelcontextprotocol/protocolVersion'],taskVersion)
    assert.equal(req.headers['mcp-method'],req.msg.method)
  }
})

test('MCP header plans accept only reachable exact primitive fields, with safe value encoding',()=>{
  for(const schema of [field('top'),object({a:field('X','number')}),object({a:field('Bad name')}),
    object({x:{items:field('H')}}),object({x:{oneOf:[field('H')]}}),object({x:field(''),y:field('Z')})])
    assert.equal(headerPlan(schema),null)
  const plan=headerPlan(object({a:field('A'),b:field('B','integer'),c:field('C','boolean')}))
  const values=argument=>callHeaders(plan,{name:'fixture',arguments:argument})
  assert.deepEqual(values({c:false}),{'Mcp-Name':'fixture','Mcp-Param-C':'false'})
  assert.throws(()=>values({b:Number.MAX_SAFE_INTEGER+1}))
  for(const a of [' leading','trail ','c\r\nz','=?base64?dGVzdA==?='])
    assert.equal(values({a})['Mcp-Param-A'],'=?base64?'+Buffer.from(a).toString('base64')+'?=')
})
