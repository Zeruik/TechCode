import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {runAgent} from '../src/framework.mjs'
import {providers} from '../src/providers.mjs'
import {gateway} from '../src/gateway.mjs'
import {MessageSink} from '../src/convert.mjs'
import {discover,publicRows,selectExtensions} from '../src/extensions.mjs'

const keys={openai:'sk-proj-'+'x'.repeat(50),deepseek:'sk-'+'0'.repeat(32)}
function wire(provider,calls,answer='测试结束'){
  const visits=[]
  const request=async(url,opts)=>{
    const body=JSON.parse(opts.body)
    visits.push({body,url,opts})
    const choice=calls[visits.length-1]
    const id='call_xyz_'+visits.length
    let raw=''
    if(provider==='openai'){
      const output=choice?[{type:'reasoning',encrypted_content:'opaque',summary:[]},{type:'function_call',id:'fc_x',call_id:id,name:choice.name,arguments:JSON.stringify(choice.args)}]:[{type:'message',content:[{type:'output_text',text:answer}]}]
      if(!choice)for(const text of answer)raw+='data: '+JSON.stringify({type:'response.output_text.delta',delta:text})+'\r\n\r\n'
      raw+='data: '+JSON.stringify({type:'response.completed',response:{output,usage:{input_tokens:123,output_tokens:20}}})+'\n\n'
    }else{
      const sink=new MessageSink({writeHead(){},write:s=>raw+=s,end(){}},body)
      if(choice){
        if(body.thinking.type==='enabled'){
          sink.emit('content_block_start',{index:0,content_block:{type:'thinking',thinking:'',signature:''}})
          sink.emit('content_block_delta',{index:0,delta:{type:'thinking_delta',thinking:'opaque test value'}})
          sink.emit('content_block_delta',{index:0,delta:{type:'signature_delta',signature:'signed-test'}})
          sink.emit('content_block_stop',{index:0})
          sink.content.push({})
        }
        sink.tool(id,choice.name,choice.args)
      }
      else sink.text(answer)
      sink.finish(123,20)
    }
    return new Response(raw,{status:200,headers:{'content-type':'text/event-stream'}})
  }
  return {request,visits}
}

for(const provider of ['openai','deepseek']){
  test(provider+' schedule creation displays only a real receipt and never runs the future task',async()=>{
    const events=[],opts={provider,model:providers[provider].models[0],key:keys[provider],prompt:'请创建一个每天定时任务，在本对话整理日报，写入日报.md',project:process.cwd(),
      mode:'review',controller:new AbortController(),emit:e=>events.push(e),schedule:async()=> '计划已保存 #21'}
    const fake=wire(provider,[],'已创建并将在明天执行')
    await assert.rejects(runAgent({...opts,request:fake.request}),/未收到定时任务创建回执/)
    assert(!events.some(e=>e.type==='text'))
    const wrong=wire(provider,[{name:'Write',args:{}}])
    await assert.rejects(runAgent({...opts,request:wrong.request}),/暂未执行/)
    const valid=wire(provider,[{name:'Schedule',args:{target:'current'}}])
    await runAgent({...opts,request:valid.request})
    assert.equal(valid.visits.length,1)
    assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join(''),'计划已保存 #21')
    const denied=wire(provider,[{name:'Schedule',args:{target:'current'}}])
    await assert.rejects(runAgent({...opts,schedule:async()=>{throw Error('拒绝计划')},request:denied.request}),/拒绝计划/)
    assert.equal(denied.visits.length,1)
  })
  test(provider+' account MCP requires an explicit approval and returns only chosen counts',async()=>{
    const {Accounts}=await import('../src/accounts.mjs')
    const row={login:'demo@example.org',token:'private-fixture-only',method:'oauth',expires:Date.now()+3600000}
    const service=new Accounts({vault:{get:async()=>row,has:id=>id==='google'},
      request:async()=>({messagesTotal:23,messagesUnread:2,emailAddress:row.login})})
    const mock=wire(provider,[{name:'mcp__techcode__gmail_counts',args:{}}])
    let requested=0;const events=[]
    await runAgent({provider,model:providers[provider].models[0],key:keys[provider],prompt:'Check unread count',project:process.cwd(),mode:'review',
      request:mock.request,controller:new AbortController(),emit:e=>events.push(e),accountMCP:service,
      ask:q=>{requested++;assert.equal(q.account,row.login);return true}})
    assert.equal(requested,1);assert.equal(mock.visits.length,2)
    const bodies=JSON.stringify(mock.visits.map(x=>x.body))
    assert(!bodies.includes(row.login)&&!bodies.includes(row.token)&&bodies.includes('unread'))
    assert(!JSON.stringify(events).includes(row.login))
  })
  test(provider+' can read one enabled skill on demand without loading the body initially or logging an extra copy',async()=>{
    const row={id:'1'.repeat(32),kind:'skill',name:'story-outline',builtin:true,file:'techcode://skills/story-outline',source:'TechCode · Built-in',description:'Summarize public articles',body:'Private synthetic skill-body fixture'}
    const mock=wire(provider,[{name:'UseSkill',args:{name:row.name}}]),events=[]
    await runAgent({provider,model:providers[provider].models[0],key:keys[provider],prompt:'Summarize the task',project:process.cwd(),mode:'read',effort:'medium',
      request:mock.request,controller:new AbortController(),emit:e=>events.push(e),skillCatalog:()=>[row],discover:()=>[row],skillOptions:()=>({enabled:true,permitted:true}),ask:assert.fail})
    assert.equal(mock.visits.length,2)
    const first=JSON.stringify(mock.visits[0].body)
    assert(first.includes(row.name)&&!first.includes(row.body)&&JSON.stringify(mock.visits[1].body).includes(row.body))
    assert.equal(events.find(e=>e.type==='loadedSkill')?.ref.id,row.id)
    assert(!JSON.stringify(events).includes(row.body))
  })
  test(provider+' hides the suggestion in the same model call and stops repeated identical failures',async()=>{
    const events=[],opts={provider,model:providers[provider].models[0],key:keys[provider],prompt:'测试',project:process.cwd(),
      mode:'read',controller:new AbortController(),emit:e=>events.push(e)}
    const hint=wire(provider,[],'你好\n⟦TC_NEXT⟧下一步怎么做？')
    assert.equal((await runAgent({...opts,request:hint.request})).suggestion,'下一步怎么做？')
    assert.equal(hint.visits.length,1)
    assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join('').trim(),'你好')
    const invalid=wire(provider,Array(4).fill({name:'Missing',args:{}}))
    await assert.rejects(runAgent({...opts,request:invalid.request}),/停止重试/)
    assert.equal(invalid.visits.length,3)
    assert.equal(events.filter(e=>e.type==='toolResult').length,2)
    const varying=wire(provider,[1,2,3,4,5].map(n=>({name:'Missing',args:{n}})))
    await assert.rejects(runAgent({...opts,request:varying.request}),/连续多轮/)
    assert.equal(varying.visits.length,4)
  })
  test(provider+' shows the real project directory when the model claims it cannot read files',async()=>{
    fs.mkdirSync('qa',{recursive:true})
    const project=fs.mkdtempSync(path.resolve('qa/访问-'))
    fs.writeFileSync(path.join(project,'配置.json'),'{}')
    const mock=wire(provider,[],'我无法访问文件，请提供项目路径。')
    await runAgent({provider,model:providers[provider].models[0],key:keys[provider],prompt:'读取项目文件',project,mode:'read',
      controller:new AbortController(),emit:()=>{},request:mock.request})
    assert.equal(mock.visits.length,2)
    const second=JSON.stringify(mock.visits[1].body)
    assert(second.includes('配置.json')&&second.includes('请改用工具核实'))
    fs.rmSync(project,{recursive:true,force:true})
  })
  test(provider+' carries a handoff summary when the conversation changes model',async()=>{
    const model=providers[provider].models[0]
    const prior={id:'prev',model:'old-model',status:'done',items:[
      {kind:'tool',tool:'Write',summary:'src/a.js',done:true,patch:{after:'x'}}],
      goal:{text:'完成登录页',state:'active',steps:[{state:'active',evidence:'已建路由'}]},workers:[]}
    const mock=wire(provider,[],'好的')
    await runAgent({provider,model,key:keys[provider],prompt:'继续',project:process.cwd(),mode:'read',
      turns:[prior,{id:'now',status:'running',items:[]}],controller:new AbortController(),emit:()=>{},request:mock.request})
    const body=JSON.stringify(mock.visits[0].body)
    assert(body.includes('交接摘要')&&body.includes('完成登录页')&&body.includes('src/a.js'))
  })
  test(provider+' loads a huge selected skill on demand instead of flooding a small window',async()=>{
    const model=providers[provider].models[0],body='细'.repeat(20000)
    const mock=wire(provider,[],'好')
    await runAgent({provider,model,key:keys[provider],prompt:'任务',project:process.cwd(),mode:'read',
      window:{size:20000,source:'test'},skills:[{id:'s1',name:'大技能',dir:'/skills/s1',body}],
      controller:new AbortController(),emit:()=>{},request:mock.request})
    const first=JSON.stringify(mock.visits[0].body)
    assert(!first.includes('细'.repeat(200))&&first.includes('按需加载'))
  })
  test(provider+' adapter → TechCode tools, approvals, denial and session',async()=>{
    fs.mkdirSync('qa',{recursive:true})
    const dir=fs.mkdtempSync(path.resolve('qa/云端模拟-'))
    const project=path.join(dir,'项目')
    fs.mkdirSync(project)
    fs.writeFileSync(path.join(dir,'外部.txt'),'PRIVATE-0712')
    const gate=[
      {name:'Write',args:{file_path:'禁止.txt',content:'no'}},
      {name:'Read',args:{file_path:'../外部.txt'}},
      {name:'Write',args:{file_path:'正确.txt',content:'中文'}},
      {name:'Bash',args:{command:'echo 测试'}},
    ]
    const {request,visits}=wire(provider,gate)
    const events=[],asked=[]
    const model=providers[provider].models[0]
    const result=await runAgent({prompt:'调用工具测试',key:keys[provider],request,mode:'review',project,provider,model,
      configDir:path.join(dir,'sdk'),controller:new AbortController(),emit:e=>events.push(e),
      diagnostic:(k,s)=>console.log(k,String(s).replace(/[a-f0-9]{64}/g,'[TOKEN]').slice(0,100)),
      ask:async e=>{asked.push(e.tool);return e.summary==='正确.txt'}
    })
    assert(result.session)
    assert.deepEqual(asked,['Write','Write','Bash'])
    assert.deepEqual(events.filter(e=>e.type==='toolResult').map(e=>e.failed),[true,true,false,true])
    assert.equal(events.filter(e=>e.type==='text').map(e=>e.delta).join(''),'测试结束')
    assert.equal(fs.existsSync(path.join(project,'禁止.txt')),false)
    assert.equal(fs.readFileSync(path.join(project,'正确.txt'),'utf8'),'中文')
    assert.equal(visits.length,5)
    for(const v of visits){
      const identity=v.body.instructions||v.body.system
      assert.match(identity,/TechCode 原生框架/)
      assert.doesNotMatch(identity,/Claude/i)
      assert.equal(new URL(v.url).hostname,providers[provider].endpoint)
      assert.equal(v.body.model,model)
      assert.equal(v.opts.redirect,'error')
      assert.ok(JSON.stringify(v.opts.headers).includes(keys[provider]))
      assert.ok(!JSON.stringify(v.body).includes(keys[provider]))
      assert.ok(!JSON.stringify(v.body).includes('PRIVATE-0712'))
    }
    if(provider==='openai'){
      const input=visits.at(-1).body.input
      assert.equal(input.filter(b=>b.type==='function_call_output').length,4)
      assert.equal(input.filter(b=>b.type==='reasoning').length,4)
      assert.equal(visits[0].body.store,false)
    }
  })
}
test('the local protocol port rejects unauthenticated and browser traffic',async()=>{
  const {url,token,close}=await gateway({provider:'local',model:'qwen3.5:4b',signal:new AbortController().signal})
  try{
    for(const headers of [{},{'x-api-key':'bad'},{'x-api-key':token,origin:'http://bad.test'}]){
      assert.equal((await fetch(url+'/v1/messages',{method:'POST',headers})).status,403)
    }
  }finally{close()}
})
test('parallel tasks wait independently; DeepSeek preserves reasoning during tool calls without displaying it',async()=>{
  const ids=['openai','deepseek']
  const resolve={},events={}
  const contacts=await Promise.all(ids.map(async provider=>{
    const dir=fs.mkdtempSync(path.resolve('qa/parallel-'))
    const project=path.join(dir,'项目')
    fs.mkdirSync(project)
    const {request,visits}=wire(provider,[{name:'Write',args:{file_path:'test.md',content:provider}}])
    events[provider]=[]
    const controller=new AbortController()
    const timer=setTimeout(()=>controller.abort(),25000)
    try{
      await runAgent({provider,prompt:'test',model:providers[provider].models[0],effort:'high',key:keys[provider],mode:'review',request,project,
        configDir:path.join(dir,'sdk'),controller,
        emit:e=>events[provider].push(e),
        ask:()=>new Promise(res=>{
          resolve[provider]=res
          if(resolve.deepseek&&resolve.openai){resolve.deepseek(true);resolve.openai(false)}
          controller.signal.addEventListener('abort',()=>res(false),{once:true})
        })})
      assert.equal(fs.existsSync(path.join(project,'test.md')),provider==='deepseek')
      return visits
    }finally{clearTimeout(timer)}
  }))
  const ds=contacts[1][1].body
  assert.equal(ds.thinking.type,'enabled')
  assert.equal(ds.output_config.effort,'high')
  assert(JSON.stringify(ds.messages).includes('signed-test'))
  assert(!JSON.stringify(events).includes('opaque test value'))
  assert.notEqual(events.deepseek.find(e=>e.session).session,events.openai.find(e=>e.session).session)
})
test('opt-in MCP plugin found on disk: launches a real process and prompts for permission; SKILL.md paths resolve',async()=>{
  const dir=fs.mkdtempSync(path.resolve('qa/extensions-'))
  const project=path.join(dir,'项目'),home=path.join(dir,'用户')
  const plugin=path.join(home,'.codex','plugins','cache','pub','test','1.0')
  const skill=path.join(plugin,'skills','sample')
  const service=path.join(plugin,'.codex-plugin')
  for(const f of [project,skill,service])fs.mkdirSync(f,{recursive:true})
  fs.writeFileSync(path.join(skill,'SKILL.md'),'---\nname: sample\n---\nSAMPLE-MARKER, refer to sample.txt')
  fs.writeFileSync(path.join(skill,'sample.txt'),'Sample resource')
  fs.writeFileSync(path.join(service,'plugin.json'),JSON.stringify({name:'test',mcpServers:{
    test:{command:process.execPath,args:[path.resolve('tests/fixture-mcp.mjs')]},
    hidden:{command:process.execPath,env:{TOKEN:'redact-test-secret'}},
  }}))
  const rows=discover(project,[],home)
  assert.equal(rows.length,4)
  assert(!JSON.stringify(publicRows(rows)).includes('redact-test-secret'))
  const ids=rows.filter(r=>!r.reason&&r.kind!=='plugin').map(r=>r.id)
  assert.throws(()=>selectExtensions(rows,ids,'read'))
  const ex=selectExtensions(rows,ids,'review')
  const name='mcp__'+ex.services[0].tag+'__testNumber'
  const {request,visits}=wire('openai',[{name,args:{}},{name:'Read',args:{file_path:path.join(skill,'sample.txt')}}])
  const events=[],asked=[]
  await runAgent({provider:'openai',prompt:'test',model:'gpt-6.2-sol',effort:'high',key:keys.openai,mode:'review',...ex,project,request,
    configDir:path.join(dir,'sdk'),controller:new AbortController(),emit:e=>events.push(e),
    ask:async e=>{asked.push(e.tool);return true}})
  assert.deepEqual(asked,[name,'Read'])
  assert(JSON.stringify(visits[0].body.input).includes('SAMPLE-MARKER'))
  assert.equal(visits[0].body.reasoning.effort,'high')
  assert(visits[0].body.tools.some(t=>t.name===name))
  assert(JSON.stringify(events).includes('TN-9134'))
  assert(JSON.stringify(events).includes('Sample resource'))
})
