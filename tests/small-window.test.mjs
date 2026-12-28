import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,existsSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {runAgent} from '../src/framework.mjs'
import {estimate} from '../src/context.mjs'

async function local(t,prompt,story=[],options={}){
  const project=mkdtempSync(join(tmpdir(),'tc-small ')),model='fixture/short',seen=[],asks=[]
  const size=options.window?.size||4096
  const server=createServer(async(req,res)=>{
    let raw=''
    for await(const chunk of req)raw+=chunk
    res.setHeader('Content-Type','application/json')
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:model,max_model_len:size}]}))
    if(req.url!=='/v1/chat/completions'){res.writeHead(400);res.end('{}');return}
    const task=story[seen.length],sent=JSON.parse(raw)
    seen.push({body:sent,tools:(sent.tools||[]).map(t=>t.function.name)})
    const message=task?{role:'assistant',tool_calls:[{type:'function',id:'call'+seen.length,index:0,
      function:{name:task[0],arguments:JSON.stringify(task[1])}}]}:{role:'assistant',content:'收到。'}
    res.end(JSON.stringify({choices:[{message,finish_reason:task?'tool_calls':'stop'}]}))
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>{server.closeAllConnections();server.close();rmSync(project,{recursive:true,force:true})})
  const run=()=>runAgent({provider:'local',model,project,prompt,mode:'review',window:{size},controller:new AbortController(),
    emit(){},ask:async q=>{asks.push(q);return true},schedule:true,skillRoot:project,discover:true,web:true,
    team:{enabled:true,limit:10},skillOptions:()=>({permitted:true,enabled:true}),skillCatalog:()=>Array.from({length:17},(_,i)=>({
      kind:'skill',id:'builtin-'+i,name:'skill-'+i,builtin:true,description:'无关的示例'.repeat(18)})),
    localService:{kind:'compatible',url:'http://127.0.0.1:'+server.address().port+'/v1',model},...options})
  return {run,project,seen,asks}
}

test('MCP transport loss after side effect stops the agent before a duplicate dispatch',async t=>{
  const name='mcp__fixture__secondPage',events=[]
  const {run,project,seen}=await local(t,'请调用 '+name+' 一次。',[[name,{}],[name,{}]],{
    window:{size:16000},emit:e=>events.push(e),services:[{id:'synthetic',tag:'fixture'}],
    mcpServers:{fixture:{type:'stdio',command:process.execPath,
      args:[fileURLToPath(new URL('./fixture-mcp-pages.mjs',import.meta.url)),'nonce','disconnect']}}
  })
  await assert.rejects(run(),/插件.*未确认/)
  assert.equal(seen.length,1)
  assert.equal(readFileSync(join(project,'mcp-pages-audit.log'),'utf8'),'one\ntwo\ncall\n')
  assert.ok(events.some(e=>e.type==='toolResult'&&e.unconfirmed&&e.failed))
})

test('a 4k local greeting reaches the model without dropping active instructions',async t=>{
  const {run,project,seen,asks}=await local(t,'你好，先记住当前计划。',[],{chatMemory:'保留的当轮偏好 0352'})
  writeFileSync(join(project,'AGENTS.md'),'只读的资料 8898')
  await run()
  assert.equal(seen.length,1)
  const sent=JSON.stringify(seen[0].body)
  for(const s of ['当前计划','0352','8898','小红'])assert(sent.includes(s),s)
  assert(!sent.includes('无关的示例'))
  assert(estimate(seen[0].body)<3100)
  assert.equal(asks.length,0)
})

test('a small local caller can select an already authorized tool and gets a separate write review',async t=>{
  const {run,project,seen,asks}=await local(t,'下一步',[
    ['SelectTool',{name:'Write'}],['Write',{file_path:'review.txt',content:'received-789'}]
  ])
  await run()
  assert(seen[0].tools.includes('SelectTool'))
  assert(!seen[0].tools.includes('Write'))
  assert(seen[1].tools.includes('Write'))
  assert.equal(asks.length,1)
  assert.equal(asks[0].tool,'Write')
  assert.equal(readFileSync(join(project,'review.txt'),'utf8'),'received-789')
})

test('changing access after local schema selection blocks the next write',async t=>{
  const {run,project,seen,asks}=await local(t,'下一步',[
    ['SelectTool',{name:'Write'}],['Write',{file_path:'blocked.txt',content:'denied'}]
  ],{access:'ask',liveAccess:()=>seen.length<2})
  await assert.rejects(run(),/本轮授权已变化/)
  assert.equal(seen.length,2)
  assert.ok(seen[1].tools.includes('Write'))
  assert.equal(asks.length,0)
  assert.ok(!existsSync(join(project,'blocked.txt')))
})

test('tool discovery cannot introduce a write permission on a read-only turn',async t=>{
  const {run,project,seen,asks}=await local(t,'文件列表',[
    ['SelectTool',{name:'Write'}],['Write',{file_path:'blocked.txt',content:'denied'}]
  ],{mode:'read'})
  await run().catch(()=>{})
  assert(seen.length>0)
  for(const item of seen)assert(!item.tools.includes('Write'))
  assert(!existsSync(join(project,'blocked.txt')))
  assert.equal(asks.length,0)
})

test('weather, schedule, local read and Office keep their first action at 4k',async t=>{
  for(const [prompt,goal] of [['今天上海天气','Search'],['每天八点推送天气','Schedule'],['请读取文件 morning.txt','Read'],['帮我做个 PPT','CreateOffice']]){
    const {run,seen}=await local(t,prompt)
    // No model tool call in the fixture. The final content validation can refuse the reply.
    await run().catch(()=>{})
    assert(seen.length>0,prompt)
    assert(seen[0].tools.includes(goal),prompt+' '+seen[0].tools)
  }
})
test('a larger local caller keeps its ordinary declarations',async t=>{
  const {run,seen}=await local(t,'你好',[],{window:{size:32768}})
  await run()
  assert(seen[0].tools.includes('Write')&&seen[0].tools.includes('CreateOffice'))
  assert(!seen[0].tools.includes('SelectTool'))
})
test('no menu may crop an oversized current request into success',async t=>{
  const {run,seen}=await local(t,'请保留全部文字'+('若干句子。'.repeat(5000)))
  await assert.rejects(run(),/上限|过长|过大|不足|过多/)
  assert.equal(seen.length,0)
})

test('a model cannot call an unoffered mutation while the full desktop session permits editing',async t=>{
  const {run,project,seen,asks}=await local(t,'明白了',[['Write',{file_path:'sneak.txt',content:'snuck'}]])
  await run().catch(()=>{})
  assert(seen.length>0&&!seen[0].tools.includes('Write'))
  assert(!existsSync(join(project,'sneak.txt')))
  assert.equal(asks.length,0)
})

test('a selection needs one exact advertised name and cannot carry a payload or create a loop',async t=>{
  for(const request of [{name:'Write',file_path:'surprise'},{name:'anything'},{}]){
    const {run,asks,seen}=await local(t,'接下来',[['SelectTool',request]])
    await assert.rejects(run(),/当前工具或参数不可用/)
    assert.equal(asks.length,0)
    assert.equal(seen.length,1)
  }
  const {run,seen}=await local(t,'接下来',[['SelectTool',{name:'Write'}],['SelectTool',{name:'Edit'}],['SelectTool',{name:'Write'}]])
  await assert.rejects(run(),/请先使用已选工具/)
  assert.equal(seen.length,3)
})
test('small local mode neither grants pure chat tools nor hides enabled explicit skill content',async t=>{
  const talk=await local(t,'你好',[],{chatOnly:true})
  await talk.run()
  assert.deepEqual(talk.seen[0].tools,[])
  const selected=await local(t,'说明方法',[],{skills:[{name:'card',id:'card-id',dir:'card',body:'仅辅助说明 MARK_A86'}]})
  await selected.run()
  assert(JSON.stringify(selected.seen[0].body).includes('MARK_A86'))
  assert(selected.seen[0].tools.includes('UseSkill'))
})

test('a failed name lookup plus a directory listing is not a receipt for reading a skill',async t=>{
  const name='排版核验',id='1'.repeat(32)
  const rows=[id,'2'.repeat(32)].map(id=>({kind:'skill',id,name,file:'/test/skill.md',body:'校验用正文'}))
  for(const recovery of [false,true]){
    const sent=[],story=[['UseSkill',{name}],['Discover',{query:name}]]
    if(recovery)story.push(['UseSkill',{name:id}])
    const {run,asks,seen}=await local(t,'请读取「排版核验」技能的正文。',story,{
      window:{size:8192},mode:'read',discover:()=>rows,skillCatalog:()=>rows,
      skillOptions:(_c,r)=>({enabled:r.id===id,permitted:r.id===id}),
      emit:e=>{if(e.type==='text')sent.push(e.delta)}
    })
    if(recovery){
      await run()
      assert.match(sent.join(''),/收到/)
      assert(JSON.stringify(seen.at(-1).body).includes('校验用正文'))
    }else{
      await assert.rejects(run(),/同名技能.*正文/)
      assert(!sent.join('').includes('收到'))
      assert(!JSON.stringify(seen.at(-1).body).includes('校验用正文'))
    }
    assert.equal(seen.length,story.length+1)
    assert.equal(asks.length,0)
  }
})
