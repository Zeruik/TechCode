import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import {generateKeyPairSync,sign} from 'node:crypto'
import {Timeline,findIn,presets} from '../src/workbench.mjs'
import {explicitStart,propose,config,shareRows,accept,newProject,saveWorkflow} from '../src/workflows.mjs'
import {Store} from '../src/store.mjs'
import {finishFixture} from './fixture-finished.mjs'
import {Timers} from '../src/timers.mjs'
import {due} from '../src/catalog.mjs'
import {newer,release,verifyRelease,payload,checkedAssets,filename} from '../src/update.mjs'
import {identity,expectedFileTool} from '../src/framework.mjs'
const fixture=t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-suite-'))
  t.after(()=>fs.rmSync(base,{force:true,recursive:true}))
  const p=newProject(base,'示例')
  const store=new Store(base,p)
  store.select('local','test-model')
  return {p,base,store}
}
test('Weekly catalog, retry cooldown and clock rollback',()=>{
  const now=Date.now(),time=now-7*86400000
  assert(due(null,now));assert(due({time},now))
  assert(!due({time:time+100},now))
  assert(!due({time,error:'retry',failedAt:now-300},now))
  assert(due({time:now+1000},now))
})
test('History is scoped and snapshots and searches exclude protected material',async t=>{
  const {p,base}=fixture(t),db=new Timeline(base,()=>{}),name="a'b.py"
  fs.writeFileSync(path.join(p,name),'ok')
  fs.writeFileSync(path.join(p,'.env'),'ok')
  assert.deepEqual(await findIn(p,{q:'ok',content:true}),[{name,line:1,text:'ok'}])
  assert(presets(p,name).build[0].includes(process.platform==='win32'?"a''b":"a'\\''b"))
  db.add(p,name,null,'ok','Agent')
  db.add(p,name,'ok','sk-'+'b'.repeat(45),'Editor')
  const list=db.rows(p)
  assert.equal(list.length,1);assert.equal(db.get(p,list[0].id).after,'ok')
  assert.throws(()=>db.get(base,list[0].id))
  assert.throws(()=>newProject(base,'../escape'))
})
test('Only stable releases with valid signatures may be installed',async()=>{
  const hash='f'.repeat(64),v='1.4.0',name=filename(v)
  const r={tag_name:'v'+v,assets:[{name,id:1,size:8*1024*1024,digest:'sha256:'+hash},{name:name+'.sig',size:89,id:2}]}
  assert.equal(release(r).v,v)
  assert.throws(()=>release({...r,assets:r.assets.slice(0,1)}))
  assert.throws(()=>release({...r,prerelease:true}))
  const k=generateKeyPairSync('ed25519'),pub=k.publicKey.export({type:'spki',format:'der'}).toString('base64')
  const sig=sign(null,payload(v,hash),k.privateKey).toString('base64')
  assert(verifyRelease(v,hash,sig,pub))
  assert(!verifyRelease('1.4.1',hash,sig,pub));assert(!verifyRelease(v,hash,sig))
  assert(newer('1.10.0','1.9.0'));assert(!newer(v,v));assert(!newer('1.5/0',v))
  let calls=0
  await assert.rejects(()=>checkedAssets(async()=>{calls++;return sig},release(r)),/签名/)
  assert.equal(calls,1)
})
test('Only selected text is shared. Plans, forks and skill copies respect task boundaries',t=>{
  const {p,store}=fixture(t),c=store.begin('/plan demo',[])
  assert.equal(c.turns[0].mode,'read');assert.throws(()=>accept(c,c.turns[0].id))
  finishFixture(c.turns[0])
  c.turns[0].items=[{kind:'text',content:p},{kind:'tool',text:'never'}]
  c.memory='private note';c.options.access='full'
  accept(c,c.turns[0].id);store.save(c);store.branch(c.id,c.turns[0].id)
  const fork=store.get(store.prefs.chat)
  assert.equal(fork.memory,c.memory);assert.equal(fork.options.access,'ask')
  fork.memory='new';store.save(fork)
  assert.equal(store.get(c.id).memory,'private note')
  assert.notEqual(store.prefs.chat,c.id)
  assert(!shareRows(c)[0].text.includes(p));assert(!shareRows(c)[0].text.includes('never'))
  const skill={name:'sample',description:'demo',body:'test'}
  saveWorkflow(p,skill)
  assert.throws(()=>saveWorkflow(p,skill));assert.throws(()=>saveWorkflow(p,{...skill,name:'../escape'}))
  assert.match(identity({worker:{name:'子'},provider:'local',palette:'gold'}),/金白/)
})
test('Schedules require valid target and thinking. Agent proposals cannot raise privileges',async t=>{
  const {base,store}=fixture(t),timers=new Timers(base,()=>{},()=>{})
  store.select('openai','gpt-6.2-astra')
  const c=store.begin('plan',[]),s={...store.prefs,saved:{openai:true,deepseek:true},catalog:{}}
  assert.throws(()=>config(s,{chat:c.id,provider:'deepseek'},store))
  assert.throws(()=>config(s,{chat:c.id,effort:'none'},store))
  const args={title:'title',prompt:'inspect',rule:'day',target:'current',time:new Date(Date.now()+86400000).toLocaleString('sv-SE').slice(0,16).replace(' ','T')}
  const call=fn=>propose({...c,chatId:c.id,...c.turns[0],signal:new AbortController().signal},args,fn,store,timers,()=>s)
  await assert.rejects(()=>call(()=>{throw Error('denied')}))
  assert.equal(timers.rows.length,0)
  await call(()=>{})
  const cfg=timers.rows[0].config
  assert.equal(cfg.chat,c.id);assert(!cfg.team.enabled);assert(!cfg.policy.writes);assert.equal(cfg.effort,'medium')
})

test('A local model must issue the explicitly requested file operation',()=>{
  const c={provider:'local',mode:'review',prompt:'请调用 Write 工具写入文件'}
  assert.equal(expectedFileTool(c),'Write')
  for(const change of [{mode:'read'},{provider:'openai'},{worker:{}},{prompt:'请用 Write 工具，如果文件存在就跳过'}])assert.equal(expectedFileTool({...c,...change}),null)
})
test('Open application names reach the main prompt but not the workers',()=>{
  const main=identity({provider:'local',mode:'review',lead:{name:'小红'},openApps:['Code','WeChat','notepad']})
  assert.match(main,/Code、WeChat、notepad/)
  assert.match(main,/仅进程名/)
  // Workers keep a short prompt; they do not need this list.
  assert.doesNotMatch(identity({worker:{name:'测试核对'},provider:'local',lead:{name:'小红'},openApps:['Code','WeChat']}),/WeChat/)
  assert.doesNotMatch(identity({provider:'local',lead:{name:'小红'}}),/本机此刻有窗口的应用/)
})
test('Office document requests force CreateOffice on cloud models too',()=>{
  const c={provider:'openai',mode:'review',prompt:'帮我做个PPT，介绍项目'}
  assert.equal(expectedFileTool(c),'CreateOffice')
  assert.equal(expectedFileTool({...c,prompt:'生成季度销售报告.docx'}),'CreateOffice')
  assert.equal(expectedFileTool({...c,prompt:'把这些数据导出成 xlsx 文件'}),'CreateOffice')
  assert.equal(expectedFileTool({...c,prompt:'请调用 CreateOffice 工具'}),'CreateOffice')
  for(const prompt of ['打开 report.pptx 看看','怎么做PPT？','如何制作 PPT 模板','闲聊一下'])assert.equal(expectedFileTool({...c,prompt}),null)
})
test('Explicit Office creation keeps cosmetic omissions without overriding write restrictions',()=>{
  const c={provider:'local',mode:'review'}
  for(const prompt of ['帮我生成周报.docx，不要封面。','请制作 PPT，不要动画，不必加上图片。','把这些数据导出成 xlsx 文件，无需插入图表'])
    assert.equal(expectedFileTool({...c,prompt}),'CreateOffice',prompt)
  for(const prompt of ['不要生成周报.docx，不要封面','如果下午确认就制作 PPT，不要动画','生成周报.docx，但不要写入磁盘','生成周报.docx，不要封面。先别保存','写方案讨论如何生成 PPT，不要动画','生成 Word 之前只给提纲，不要插图','请用 Write 工具写入文件，不要封面'])
    assert.equal(expectedFileTool({...c,prompt}),null,prompt)
  for(const change of [{mode:'read'},{worker:{}}])
    assert.equal(expectedFileTool({...c,prompt:'请生成 report.docx，不要封面',...change}),null)
})

test('background and cloud turns do not automatically disclose Windows process names',async()=>{
  const {cleanApps}=await import('../src/research.mjs')
  const list=cleanApps(['NoteWindow','notewindow','PassWordManager','x\u202ey','WindowsTerminal','a'.repeat(41)])
  assert.deepEqual(list,['NoteWindow','WindowsTerminal'])
  const main={provider:'local',mode:'review',lead:{name:'小红'},openApps:list}
  assert.match(identity(main),/NoteWindow/)
  assert.doesNotMatch(identity({...main,timer:true}),/NoteWindow/)
  for(const provider of ['openai','deepseek','relay'])assert.doesNotMatch(identity({...main,provider}),/NoteWindow/)
})
test('scheduled ordinary writes inherit only live chat consent, including after reload',async t=>{
  const {timerMayWrite,fullConsent}=await import('../src/full-consent.mjs')
  const {base,store}=fixture(t)
  store.select('openai','gpt-6.2-astra')
  store.change({access:'auto',mode:'review'})
  const c=store.begin('plan',[]),s={...store.prefs,saved:{openai:true},catalog:{}}
  const timers=new Timers(base,()=>{},()=>{})
  const args={title:'daily',prompt:'生成报告',rule:'day',target:'current',time:new Date(Date.now()+86400000).toLocaleString('sv-SE').slice(0,16).replace(' ','T')}
  await propose({...c,chatId:c.id,...c.turns[0],signal:new AbortController().signal},args,
    text=>assert.match(text,/自动写入本项目普通文档/),store,timers,()=>s)
  const row=new Timers(base,()=>{},()=>{}).rows[0]
  const turn={...row.config,timer:row.id}
  assert.equal(turn.timerGrant,'auto')
  assert.equal(turn.access,undefined)
  assert.equal(timerMayWrite(s,turn,c),true)
  for(const patch of [{weatherCity:'上海'},{companion:'phone'},{mode:'read'},{chat:'other'},{project:'other'},{timerGrant:undefined}]){
    assert.equal(timerMayWrite(s,{...turn,...patch},c),false)
  }
  c.options.access='ask'
  assert.equal(timerMayWrite(s,turn,c),false)
  c.options.access='full'
  c.options.fullGrant=fullConsent(s,c.project,c.provider)
  assert.equal(timerMayWrite(s,turn,c),false)
  const full={...turn,timerGrant:'full'}
  assert.equal(timerMayWrite(s,full,c),true)
  assert.equal(timerMayWrite({...s,folders:{[c.project]:['other']}},full,c),false)
})

test('revocation between automatic timer approval and commit prevents the write',async t=>{
  const {execute}=await import('../src/actions.mjs')
  const {p}=fixture(t)
  let grant=true,approvals=0
  const c={timer:'schedule',mode:'review',project:p,signal:new AbortController().signal,
    allowWrite:()=>grant,announce(){},auto:()=>{approvals++;grant=false},confirm:()=>assert.fail('unexpected interactive prompt')}
  await assert.rejects(execute(c,{name:'Write',input:{file_path:'daily.md',content:'sample'}}),/授权已撤销/)
  assert.equal(approvals,1)
  assert.equal(fs.existsSync(path.join(p,'daily.md')),false)
})

test('model-proposed scheduled report keeps creator on edit, checks consent again and records the launch permission',async t=>{
  const {timerRights}=await import('../src/full-consent.mjs')
  const {store,base}=fixture(t)
  store.select('openai','gpt-6.2-astra')
  store.change({mode:'review',access:'auto'})
  const c=store.begin('daily report',[])
  const load=()=>store.get(c.id)
  const when=new Date(Date.now()+3600000).toLocaleString('sv-SE').slice(0,16).replace(' ','T')
  const args={title:'日报',target:'current',rule:'day',prompt:'整理项目更新，写入日报.md',time:when}
  const view=()=>({...store.prefs,saved:{openai:true},catalog:{}})
  const source={...c,...c.turns[0],chatId:c.id,signal:new AbortController().signal}
  const timers=new Timers(base,()=>assert.fail(),()=>{})
  const change=access=>{store.change({mode:access==='ask'?'read':'review',access});store.rememberOptions()}
  for(const [prompt,target] of [['在本对话整理日报','new'],['每天把周报发到当前聊天','new'],['每次新建对话整理日报','current']]){
    await assert.rejects(propose({...source,prompt},{...args,target},()=>assert.fail(),store,timers,view),/重新提议/)
    assert.equal(timers.rows.length,0)
  }
  await assert.rejects(propose(source,args,async()=>change('ask'),store,timers,view),/权限已变化/)
  assert.equal(timers.rows.length,0)
  change('auto')
  await propose({...source,prompt:'不要每次新建对话，整理日报'},args,async summary=>assert.match(summary,/部分源码/),store,timers,view)
  const r=timers.rows[0],author=r.createdBy
  assert.equal(author.origin,'model')
  assert.equal(author.model,source.model)
  timers.change(r.id,'toggle')
  timers.create({...args,id:r.id,time:Date.parse(when),title:'日报改名'},r.config)
  const restarted=new Timers(base,async()=>({chat:c.id,turn:'test',permission:'read'}),()=>{})
  const row=restarted.rows[0]
  assert.equal(row.enabled,false)
  assert.deepEqual(row.createdBy,author)
  assert.equal(timerRights(store.prefs,row.config,load()).writes,true)
  change('ask')
  const rights=timerRights(store.prefs,row.config,load())
  assert.equal(rights.read,true)
  assert.equal(rights.writes,false)
  await restarted.tick(Date.now(),false,row.id)
  assert.equal(row.history[0].permission,'read')
  assert.equal(row.enabled,false)
})

test('a project policy cannot override target chat read-only, revoked writes, or an approval-only plan',async()=>{
  const {timerRights}=await import('../src/full-consent.mjs')
  const prefs={policies:{p:{writes:true}}}
  const cfg={project:'p',provider:'local',mode:'review',chat:'a',policy:{writes:true},timerGrant:'project'}
  const target={id:'a',project:'p',provider:'local',options:{mode:'review',access:'default'}}
  assert(timerRights(prefs,cfg,target).writes)
  assert(!timerRights({},cfg,target).writes)
  assert(!timerRights(prefs,{...cfg,policy:{writes:false}},target).writes)
  assert(!timerRights(prefs,cfg,{...target,options:{mode:'read',access:'default'}}).writes)
  assert(!timerRights(prefs,cfg,{...target,options:{mode:'review',access:'auto'}}).writes)
  assert(timerRights(prefs,cfg,{...target,id:'b'}).unavailable)
  assert(timerRights(prefs,cfg,{...target,archived:true}).unavailable)
  assert(timerRights(prefs,cfg,null).unavailable)
})

test('daily plan binds the stated first local time before approval, never task content',()=>{
  const now=+new Date(2026,11,31,12,30)
  const start=text=>explicitStart('请创建一个每天定时任务，'+text,now)
  assert.equal(start('今天12:34开始，在本对话执行'),+new Date(2026,11,31,12,34))
  assert.equal(start('明天早上8点开始'),+new Date(2027,0,1,8))
  assert.equal(start('明天下午3点半开始'),+new Date(2027,0,1,15,30))
  assert.throws(()=>start('今天08:00开始'),/已过/)
  assert.throws(()=>start('今天25:00开始'),/无效/)
  assert.equal(start('整理“明天早上8点开始”的记录'),undefined)
})
