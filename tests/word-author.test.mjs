import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import {createHash} from 'node:crypto'
import {authorPlan,parseParagraphs,similarParagraphs} from '../src/word-author.mjs'
import {chapterEdit,draftEditTarget} from '../src/word-drafts.mjs'
import {runAgent} from '../src/framework.mjs'
import {wordParagraphs} from '../src/word-reader.mjs'

const prompt='/分章写Word 双章观察.docx\n上游湿地 | 1-26 | 10\n下游湿地 | 27-34 | 10'
const model='fixture:local'
const base={prompt,model,chatId:'chat',provider:'local',effort:'none',mode:'review',enableWordSections:true}
const {output,specs}=authorPlan(base)
const value=key=>'在取样区域依据记录顺序核对水位记录与温度信息，参见附录'+key.slice(1,-1)+'。'
test('a near repetition advisory uses the real paragraph numbers without modifying the text',()=>{
  const a='# 采样\n第301段：底泥采样前需确认现场水文条件是否满足作业要求。'
  const b='# 复核\n第349段：底泥采样前需确认现场水文条件是否满足作业安全要求。'
  const c='# 记录\n第351段：相机需记录现场时间，并与个人笔记交叉核对。'
  assert.deepEqual(similarParagraphs([a,b,c]),[[301,349]])
  assert.deepEqual(similarParagraphs([a,c]),[])
})
test('authoring is limited to explicit, contiguous chapter plans; no paths or other tools from the model',()=>{
  assert.equal(output,'双章观察.docx')
  assert.equal(specs[0].from,1)
  assert.equal(specs[1].to,34)
  assert.notEqual(authorPlan({...base,chatId:'other'}).batch,authorPlan(base).batch)
  for(const bad of [prompt.slice(1),prompt.replace('双','../双'),prompt.replace('27-34','28-34'),prompt.replace('1-26','1-280'),
    prompt.replace('湿地','湿地\n/分工'),prompt+' | pic.png',prompt.replace('10','0'),prompt.replace('10','500')])
    assert.throws(()=>authorPlan({...base,prompt:bad}))
  const keys=['第2段','第3段'],lines=keys.map(value)
  const pair=(k,v)=>JSON.stringify(k)+':'+JSON.stringify(v),raw=(...items)=>'{'+items.join(',')+'}'
  const a=pair(keys[0],lines[0]),b=pair(keys[1],lines[1])
  assert.deepEqual(parseParagraphs(raw(a,b),keys,8,new Set()),lines)
  for(const bad of [raw(a),raw(b,a),raw(a,a,b),raw(a,pair(keys[1],lines[0])),raw(a,pair(keys[1],lines[1]+'\n# 标题')),
    raw(a,pair(keys[1],'短')),raw(a,b,pair('file_path','a.md'))])
    assert.throws(()=>parseParagraphs(bad,keys,8,new Set()))
  assert.throws(()=>parseParagraphs(raw(a,b),keys,8,new Set([lines[0]])))
})
test('chapter-targeted edits keep the intended number even when an identical phrase appears elsewhere',()=>{
  const target=specs[0].file,c={...base,prompt:'请仅修改第15段，'+target+'，把雨天改为晴天。'}
  const args={file_path:target,old_string:'雨天',new_string:'晴天'}
  const before='# 观察\n第14段：雨天测试\n第15段：雨天记录\n'
  assert.equal(draftEditTarget(c),target)
  assert.equal(chapterEdit(c,args,before),'# 观察\n第14段：雨天测试\n第15段：晴天记录\n')
  for(const edit of [{old_string:'测试'},{old_string:'15段',new_string:'18段'},{new_string:'晴天\n第16段：无数据'},{replace_all:true}])
    assert.throws(()=>chapterEdit(c,{...args,...edit},before))
  assert.throws(()=>chapterEdit(c,args,before+'第15段：重复'))
  const restore={file_path:target,old_string:'暂缺',new_string:'第15段：复测记录'}
  const gap='# 观察\n第14段：原文\n暂缺\n'
  assert.throws(()=>chapterEdit(c,restore,gap))
  assert.equal(chapterEdit({...c,prompt:'只修改第15段：'+JSON.stringify(restore)},restore,gap),gap.replace('暂缺',restore.new_string))
})
async function fixture(t,writer=value,compatible=false){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-word-author-'))
  const blob=path.join(dir,'sha256-'+'0'.repeat(64)),details={format:'gguf'}
  fs.writeFileSync(blob,'GGUF')
  const log=[],turns=[],approvals=[]
  const server=http.createServer(async(req,res)=>{
    let raw=''
    for await(const chunk of req)raw+=chunk
    if(req.url==='/v1/models')res.end(JSON.stringify({data:[{id:model,context_length:8192}]}))
    else if(req.url==='/api/tags')res.end(JSON.stringify({models:[{model,details,size:2000000}]}))
    else if(req.url==='/api/show')res.end(JSON.stringify({details,modelfile:'FROM '+blob,capabilities:['tools','thinking']}))
    else if(req.url==='/api/chat'||req.url==='/v1/chat/completions'){
      const body=JSON.parse(raw)
      log.push(body)
      if(compatible==='disconnect'&&log.length===2){
        res.writeHead(200,{'Content-Type':'text/event-stream'})
        res.write('data: {"choices":[{"index":0,"delta":{"content":"unfinished"}}]}\n\n')
        setImmediate(()=>res.destroy())
        return
      }
      if(compatible){
        const keys=body.response_format?.json_schema?.schema?.required||[]
        res.setHeader('Content-Type','application/json')
        const content=JSON.stringify(Object.fromEntries(keys.map(k=>[k,writer(k,log.length)])))
        res.end(JSON.stringify({id:'qa',model,choices:[{index:0,message:{role:'assistant',content},finish_reason:'stop'}]}))
        return
      }
      const content=JSON.stringify(Object.fromEntries(body.format.required.map(k=>[k,writer(k,log.length)])))
      res.end(JSON.stringify({done:true,message:{content},eval_count:40,prompt_eval_count:28})+'\n')
    }else{res.writeHead(404);res.end()}
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const localService={kind:'ollama',url:'http://127.0.0.1:'+server.address().port,context:8192,model}
  if(compatible){localService.kind='compatible';localService.url+='/v1'}
  t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true})})
  async function run(overrides={},onEvent=()=>{},approve=()=>true){
    const items=[],controller=new AbortController(),events=[]
    const find=id=>items.find(i=>i.id===id)
    const emit=e=>{
      events.push(e)
      if(e.type==='tool')items.push({kind:'tool',tool:e.tool,id:e.callId,summary:e.summary})
      if(e.type==='toolResult')Object.assign(find(e.callId),{done:true,failed:e.failed})
      if(e.type==='automatic')find(e.callId).patch=e.patch
      onEvent(e,controller)
    }
    const ask=async q=>{
      approvals.push(q.tool)
      if(!approve(q))return false
      find(q.callId).patch=q.patch
      return true
    }
    try{
      await runAgent({...base,project:dir,turns,localService,controller,emit,ask,...overrides})
      return events
    }finally{turns.push({prompt,model,items})}
  }
  return {run,log,approvals,file:f=>path.join(dir,f)}
}
test('loopback OpenAI-compatible local service gets a constrained no-tool schema and still needs approval',async t=>{
  const f=await fixture(t,value,true)
  await f.run({effort:'auto'})
  assert.ok(f.log.length>=2)
  for(const body of f.log){
    assert.equal(body.response_format?.type,'json_schema')
    assert.equal(body.response_format.json_schema.strict,true)
    assert.equal(body.response_format.json_schema.schema.additionalProperties,false)
    assert.ok(!body.tools&&!body.format)
  }
  assert.equal(f.approvals.at(-1),'CreateOffice')
  assert.equal(wordParagraphs(f.file(output)).filter(row=>/^第\d+段/.test(row)).length,34)
})
test('invalid local-compatible drafts never fall back to free-form edits',async t=>{
  const f=await fixture(t,()=>'',true)
  await assert.rejects(f.run({effort:'auto'}))
  assert.equal(f.approvals.length,0)
  assert.equal(f.log.length,2)
  assert.equal(fs.existsSync(f.file(output)),false)
})
test('losing the local stream after a confirmed chapter reports its real checkpoint',async t=>{
  const f=await fixture(t,value,'disconnect')
  await assert.rejects(f.run({effort:'auto'}),/第25段.*已核对 24 段.*续写/)
  assert.equal(f.log.length,2)
  assert.equal(f.approvals.length,1)
  assert.equal(fs.readFileSync(f.file(specs[0].file),'utf8').trim().split('\n').length,25)
  assert.equal(fs.existsSync(f.file(output)),false)
})
test('desktop-only local authoring fails closed for remote, unattended or read-only sessions before contacting a model',async t=>{
  const f=await fixture(t)
  for(const override of [{provider:'deepseek'},{companion:true},{worker:{}},{timer:true},{mode:'read'},{readOnly:()=>true},
    {plan:true},{goal:{state:'active'}},{skills:[{}]},{files:['a']},{mediaInput:[{}]},{enableWordSections:false},{hasInserts:()=>true}])
    await assert.rejects(f.run(override))
  assert.equal(f.log.length,0)
  assert.deepEqual(f.approvals,[])
})
test('runAgent writes real fragments, interrupts, resumes only missing ranges and separately approves the verified final file',async t=>{
  const f=await fixture(t),draft=f.file(specs[0].file)
  const stop=(event,controller)=>{if(event.type==='toolResult'&&!event.failed)controller.abort()}
  await assert.rejects(f.run({},stop))
  assert.equal(f.log.length,1)
  const first=fs.readFileSync(draft,'utf8')
  assert.equal(first.trim().split('\n').length,25)
  assert(!fs.existsSync(f.file(output)))
  const events=await f.run()
  assert.deepEqual(events.filter(e=>e.wordProgress).map(e=>e.wordProgress),
    [{saved:24,total:34},{saved:26,total:34},{saved:34,total:34}])
  assert(events.some(e=>e.type==='text'&&e.delta.includes('措辞相近')))
  assert(fs.readFileSync(draft,'utf8').startsWith(first))
  assert.deepEqual(f.log.map(q=>q.format.required[0]),['第1段','第25段','第27段'])
  assert(f.log.every(q=>!q.tools.length&&q.options.num_ctx===8192))
  assert.deepEqual(f.approvals,['Write','Edit','Write','CreateOffice'])
  const digest=createHash('sha256').update(fs.readFileSync(f.file(output))).digest('hex')
  const off=events.find(e=>e.office)
  assert.equal(off.office.sha256,digest)
  const doc=wordParagraphs(f.file(output))
  assert.equal(doc.length,36)
  assert.equal(doc.at(-1),'第34段：'+value('第34段'))
  await assert.rejects(f.run())
  assert.equal(f.log.length,3)
})
test('merge cannot be auto-approved, and a manual draft change invalidates later resume',async t=>{
  const f=await fixture(t)
  await assert.rejects(f.run({allowFull:()=>true},undefined,()=>false))
  assert.deepEqual(f.approvals,['CreateOffice'])
  assert(!fs.existsSync(f.file(output)))
  const draft=f.file(specs[0].file)
  const manual=fs.readFileSync(draft,'utf8').replace('温度信息','用户手工更改')
  fs.writeFileSync(draft,manual)
  await assert.rejects(f.run())
  assert.equal(fs.readFileSync(draft,'utf8'),manual)
  assert.equal(f.log.length,3)
  assert(!fs.existsSync(f.file(output)))
})
test('a new instruction during approval stops the pending write',async t=>{
  const f=await fixture(t)
  let inserted=false
  await assert.rejects(f.run({hasInserts:()=>inserted},undefined,()=>{inserted=true;return true}))
  assert.deepEqual(f.approvals,['Write'])
  assert(!fs.existsSync(f.file(specs[0].file)))
})
test('a short response retries only the incomplete batch, without duplicating earlier writes',async t=>{
  const f=await fixture(t,(key,n)=>n===2?'短':value(key))
  await f.run()
  assert.deepEqual(f.log.map(q=>q.format.required[0]),['第1段','第25段','第25段','第27段'])
  assert(f.log[2].messages.at(-1).content.includes('不足 10 个汉字'))
  assert.deepEqual(f.approvals,['Write','Edit','Write','CreateOffice'])
  assert.equal(wordParagraphs(f.file(output)).length,36)
})
test('a consistently weak response stops after two attempts and leaves prior work usable',async t=>{
  const f=await fixture(t,(key,n)=>n===1?value(key):value('第8段'))
  await assert.rejects(f.run(),/第 25 段.*重复/)
  assert.deepEqual(f.log.map(q=>q.format.required[0]),['第1段','第25段','第25段'])
  assert.deepEqual(f.approvals,['Write'])
  const prior=fs.readFileSync(f.file(specs[0].file),'utf8')
  assert.equal(prior.trim().split('\n').length,25)
  assert(!fs.existsSync(f.file(specs[1].file)))
  assert(!fs.existsSync(f.file(output)))
})
test('the merge detects a chapter changed through another application during approval',async t=>{
  const f=await fixture(t)
  const draft=f.file(specs[0].file)
  await assert.rejects(f.run({},undefined,q=>{
    if(q.tool==='CreateOffice')fs.writeFileSync(draft,fs.readFileSync(draft,'utf8').replace('温度信息','现场读数'))
    return true
  }),/确认期间有变动/)
  assert(!fs.existsSync(f.file(output)))
  assert(fs.readFileSync(draft,'utf8').includes('现场读数'))
})

test('generated Chinese paragraphs varying only in pauses must be redrafted, measurements keep their meaning',()=>{
  const one='过度修复会改变文献原本面貌，违背保护核心原则。',two=one.replace('，','')
  const rows=(a,b,known=new Set(),bad)=>parseParagraphs(JSON.stringify({第261段:a,第262段:b}),['第261段','第262段'],10,known,bad)
  const wet='修复纸张使用的胶料初始质量约为1.5千克。'
  assert.throws(()=>rows(one,two),/重复/)
  const bad=[]
  rows(wet,two,new Set([one]),bad)
  assert.deepEqual(bad,[1])
  assert.equal(rows(wet,wet.replace('1.5','15')).length,2)
  assert.equal(rows(wet.replace('1.5','-15'),wet.replace('1.5','15')).length,2)
})
test('a change in commas alone revises only the later generated paragraph, not its approved sibling',async t=>{
  const f=await fixture(t,(k,call)=>call===2&&k==='第25段'?value('第24段').replace('，',''):value(k))
  await f.run()
  assert.deepEqual(f.log.slice(1,3).map(q=>q.format.required),[['第25段','第26段'],['第25段']])
  assert.ok(fs.readFileSync(f.file(specs[0].file),'utf8').includes('第25段：'+value('第25段')))
})
test('selective Word retry repairs only cross-batch duplicates and preserves valid rows and the approved prefix',async t=>{
  const key=n=>'第'+n+'段'
  const f=await fixture(t,(k,call)=>call===2&&k===key(25)?value(key(24)):value(k))
  const draft=f.file(specs[0].file), stop=(event,controller)=>{if(event.type==='toolResult'&&!event.failed)controller.abort()}
  await assert.rejects(f.run({},stop))
  const before=fs.readFileSync(draft,'utf8')
  await f.run({},()=>{},q=>{
    if(q.tool==='Edit')assert.equal(fs.readFileSync(draft,'utf8'),before)
    if(q.tool==='CreateOffice')assert(!fs.existsSync(f.file(output)))
    return true
  })
  assert.deepEqual(f.log.slice(1,3).map(q=>q.format.required),[[key(25),key(26)],[key(25)]])
  assert.equal(fs.readFileSync(draft,'utf8'),before+key(25)+'：'+value(key(25))+'\n'+key(26)+'：'+value(key(26))+'\n')
  assert.deepEqual(f.approvals,['Write','Edit','Write','CreateOffice'])
})

test('short close paraphrases across chapters are review candidates, not a reason to discard prose',()=>{
  const samples=[
    '第151段：观察水鸟时请保持安静，避免惊扰它们自然栖息的状态。',
    '第153段：若发现受伤水鸟，应立即联系专业救助机构进行干预。',
    '第216段：若发现受伤水鸟应立即联系专业救助机构。',
    '第223段：观察水鸟需保持安静，避免惊扰它们自然栖息状态。',
    '第532段：利用社交媒体平台提前发布展览预告以吸引公众关注。',
    '第540段：利用社交媒体平台发布展览预告吸引公众关注。'
  ]
  const original=samples.join('\n')
  assert.deepEqual(similarParagraphs(samples).sort((a,b)=>a[0]-b[0]),[[151,223],[153,216],[532,540]])
  assert.equal(samples.join('\n'),original)
  assert.deepEqual(similarParagraphs(['第2段：记录水鸟数量。','第4段：记录水鸟种类。']),[])
})
