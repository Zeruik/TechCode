import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {dailyWeather,forecastCity,zoneName,scheduleLevels} from '../src/weather-plan.mjs'
import {weatherAction} from '../src/scheduled-weather.mjs'
import {Timers} from '../src/timers.mjs'
import {runAgent} from '../src/framework.mjs'
import {Store} from '../src/store.mjs'
import {newProject,propose,config} from '../src/workflows.mjs'

const sample='每天 07:30 把上海当天的天气发到本对话'
const now=+new Date(2026,11,14,16,30)
const temp=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-weather-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('clear requests alone bind the city, next local day and chat, independent of model dates',()=>{
  for(const text of [sample,'每天07:30把上海今天的天气发到本对话','请每天7点半查询上海天气','每天早上 7:30 给我推送上海今日天气']){
    const draft=dailyWeather(text,now)
    assert.deepEqual(draft,{title:'上海天气',time:'2026-12-15T07:30',target:'current',rule:'day',prompt:'查询上海今天的天气'})
    assert.equal(dailyWeather(text,+new Date(2026,11,14,7,29)).time,'2026-12-14T07:30')
  }
  assert.equal(dailyWeather('每天下午2点查天津天气',now).time,'2026-12-15T14:00')
  for(const text of ['上海天气','查看上海今日天气','请查询上海市的天气预报'])assert.equal(forecastCity(text),'上海')
  for(const text of ['上海天气','如果'+sample,'取消'+sample,sample+' 并写文件','每天 25:31 查上海天气','每天8点我家天气',
    '每天 7:30 把公司地址的天气发到本对话','每天8点查询上海和北京天气','每天8点取消上海天气','每天8点查询上海明天天气'])assert.equal(dailyWeather(text,now),undefined,text)
  const base={prompt:sample,mode:'review',schedule:()=>{}}
  for(const flag of [{timer:'existing'},{companion:'device'},{worker:'role'},{mode:'read'},{plan:true},{goal:{}},{chatOnly:true},{files:['sample']},{retryOf:'turn'}])
    assert.equal(weatherAction({...base,...flag}),undefined)
})

function fixture(t,{allow=true,alter,answer,networkIssue,insert,abort}={}){
  const dir=temp(t),store=new Store(dir,newProject(dir,'对话测试'))
  store.select('openai','gpt-6.2-astra')
  const chat=store.begin(sample,[]),events=[],requests=[],cities=[],questions=[]
  const view=()=>({...store.prefs,saved:{openai:true},catalog:{}})
  const timers=new Timers(dir,async()=>{throw Error('unexpected launch')},()=>{})
  const controller=new AbortController()
  const launch=cfg=>runAgent({
    ...chat,...chat.turns[0],provider:'openai',model:'gpt-6.2-astra',mode:'review',prompt:sample,
    chatId:chat.id,controller,key:'sk-'+('A'.repeat(40)),memory:'PRIVATE-CONTEXT',...cfg,
    emit:e=>events.push(e),schedule:(c,args,ask)=>propose(c,args,ask,store,timers,view),
    ask:async q=>{
      assert.equal(timers.rows.length,0)
      questions.push(q)
      if(abort)controller.abort()
      return allow
    },
    hasInserts:()=>insert&&questions.length>0,
    request:async(url,opts)=>{
      if(opts.method==='POST'){
        const body=JSON.parse(opts.body)
        requests.push(body)
        const name=body.tools[0].name
        const output=[{type:'message',role:'assistant',content:[{type:'output_text',text:'伪造的温度 512°C'}]}]
        if(!answer)output.push({type:'function_call',name,call_id:'test',arguments:JSON.stringify(alter||{})})
        return new Response('data: '+JSON.stringify({type:'response.completed',response:{output}})+'\n\n')
      }
      const u=new URL(url)
      cities.push(u)
      assert.equal(opts.credentials,'omit')
      assert.equal(opts.redirect,'error')
      assert.equal(opts.headers,undefined)
      if(networkIssue==='offline')throw Error('offline')
      if(cities.length===1)return Response.json({results:[{name:'上海',feature_code:'PPLA',latitude:31.2,longitude:121.5,country:'中国'}]})
      const time=new Date(Date.now()-(networkIssue==='stale'?7200000:networkIssue==='future'?-1200000:0)).toISOString().slice(0,16)
      return Response.json({
        utc_offset_seconds:0,current:{time,temperature_2m:19.5,weather_code:51},current_units:{temperature_2m:'°C'},
        latitude:31.21,longitude:networkIssue==='wrongCity'?112:121.49,
        daily_units:{temperature_2m_max:'°C',temperature_2m_min:'°C'},
        daily:{time:[time.slice(0,10)],temperature_2m_min:[16],temperature_2m_max:[networkIssue==='badRange'?11:networkIssue==='conflict'?17:25],weather_code:[3]}
      })
    }})
  return {timers,chat,events,requests,questions,cities,launch}
}
const assigned={timer:'one',mode:'read',prompt:'查询上海今天的天气',weatherCity:'上海'}

test('confirmation binds only the current conversation, one zero-input Schedule and a sourced Search, without a second generation',async t=>{
  const f=fixture(t)
  await f.launch()
  const row=f.timers.rows[0]
  assert.equal(f.timers.rows.length,1)
  assert.equal(row.config.chat,f.chat.id)
  assert.equal(row.config.mode,'read')
  assert.equal(row.config.weatherCity,'上海')
  assert(!row.config.team.enabled&&!row.config.policy.writes)
  assert.equal(row.zone,zoneName())
  assert.equal(f.questions.length,1)
  assert.equal(f.questions[0].tool,'Schedule')
  assert.match(f.questions[0].summary,/继续本对话[\s\S]*Open-Meteo/)
  assert.equal(f.cities.length,0)
  assert.match(f.events.at(-1).delta,new RegExp(row.id))
  await f.launch({...row.config,prompt:row.prompt,timer:row.id})
  assert.equal(f.requests.length,2)
  assert.deepEqual(f.requests.map(r=>r.tools.map(t=>t.name)),[['Schedule'],['Search']])
  assert(!JSON.stringify(f.requests).includes('PRIVATE-CONTEXT'))
  assert.equal(f.questions.length,1)
  assert.equal(f.cities.length,2)
  assert.equal(f.cities[0].searchParams.get('name'),'上海')
  assert.equal(f.cities[1].hostname,'api.open-meteo.com')
  assert.match(f.events.at(-1).delta,/Open-Meteo[\s\S]*上海 当地更新时间 \d{4}-\d\d-\d\d \d\d:\d\d，当前毛毛雨，19.5°C[\s\S]*全天预报 阴 16 至 25°C/)
  assert.doesNotMatch(JSON.stringify(f.events),/512°C/)
})
test('rejection, abort, steering, model-only prose and substituted inputs cannot create a task or search',async t=>{
  for(const opt of [{allow:false},{abort:true},{insert:true},{alter:{city:'杭州'}},{answer:true}]){
    const f=fixture(t,opt)
    await assert.rejects(f.launch())
    assert.equal(f.timers.rows.length,0)
    assert.equal(f.cities.length,0)
    assert(!f.events.some(e=>e.type==='text'))
  }
})
test('missing data, old readings, tampering and transport failures never return plausible results',async t=>{
  for(const networkIssue of ['offline','stale','future','badRange','wrongCity']){
    const f=fixture(t,{networkIssue})
    await assert.rejects(f.launch(assigned),/Open-Meteo/)
    assert(!f.events.some(e=>e.type==='text'))
    assert(f.events.some(e=>e.type==='toolResult'&&e.failed))
  }
  for(const opts of [{weatherCity:'杭州'},{companion:'device'},{worker:{}}]){
    const f=fixture(t)
    await assert.rejects(f.launch({...assigned,...opts}),/重新确认/)
    assert.equal(f.cities.length+f.requests.length,0)
  }
  const f=fixture(t,{networkIssue:'conflict'})
  await f.launch(assigned)
  assert.match(f.events.at(-1).delta,/19.5°C[\s\S]*16 至 17°C[\s\S]*超出了全天预报范围/)
})

const cfg={chat:'target',weatherCity:'上海'}
const plan={title:'上海天气',rule:'day',time:now+30000,prompt:'查询上海今天的天气'}
const day=86400000

test('repeated edits keep the same ID and pause, manual runs do not resume, old due times and stale turn events do nothing',async t=>{
  const dir=temp(t),calls=[]
  const open=()=>new Timers(dir,row=>{
    calls.push([row.id,row.config.chat,row.prompt])
    return {chat:row.config.chat,turn:'turn-'+calls.length}
  },()=>{})
  const first=open()
  const id=first.create(plan,cfg,now)
  first.change(id,'toggle',now)
  const next=now+120000
  const updated={...plan,id,time:next,prompt:'查看上海今日天气'}
  assert.equal(first.create(updated,cfg,now),id)
  const timers=open(),row=timers.rows[0]
  assert.equal(row.enabled,false)
  await timers.tick(plan.time)
  assert.equal(calls.length,0)
  await timers.tick(plan.time,false,id)
  assert(!row.enabled)
  assert.deepEqual(calls,[[id,'target',updated.prompt]])
  await assert.rejects(timers.tick(plan.time,false,id),/仍在运行/)
  assert.throws(()=>timers.create(updated,cfg,now),/正在运行/)
  assert.throws(()=>timers.change(id,'remove'),/正在运行/)
  timers.done('target','done',{id:'other'})
  assert.equal(row.history[0].status,'running')
  timers.done('target','done',{id:'turn-1'})
  assert.equal(row.history[0].status,'done')
  await timers.tick(next)
  assert.equal(calls.length,1)
  timers.change(id,'toggle',next+1)
  assert.equal(row.next,next+day)
  await Promise.all([timers.tick(row.next),timers.tick(row.next)])
  assert.equal(calls.length,2)
  timers.done('target','error',{id:'turn-2',error:'本机模型不可用。'})
  assert.equal(row.history[0].error,'本机模型不可用。')
  await timers.tick(next+2*day,false,id)
  timers.done('target','done',{id:'turn-3'})
  await timers.tick(next+2*day)
  assert.equal(calls.length,3)
  assert.equal(row.next,next+3*day)
  timers.detach('target')
  assert(!row.enabled)
  assert.match(row.note,/已移除/)
  timers.change(id,'remove')
  await assert.rejects(timers.tick(next,false,id),/已移除/)
  assert.equal(open().rows.length,0)
})

test('downtime, changed zone, busy chat and missing local model are visible and never silently retried',async t=>{
  const dir=temp(t)
  const issues=['对话有待发消息','模型不可用']
  let attempts=0
  const timers=new Timers(dir,()=>{throw Error(issues[attempts++])},()=>{})
  const id=timers.create(plan,cfg,now),row=timers.rows[0]
  await timers.tick(plan.time,true)
  await timers.tick(plan.time+day+61000)
  assert.match(row.note,/休眠/)
  assert.equal(attempts,0)
  for(let i=0;i<2;i++){
    const due=row.next
    await timers.tick(due)
    await timers.tick(due+300)
    assert.equal(attempts,i+1)
    assert.equal(row.history[0].status,'error')
    assert.equal(row.history[0].error,issues[i])
  }
  row.zone='different-zone'
  await timers.tick(row.next)
  assert(!row.enabled)
  assert.throws(()=>timers.change(id,'toggle',now),/时区/)
  await assert.rejects(timers.tick(now,false,id),/时区/)
  assert.equal(attempts,2)
})

test('2.11.1 plans stay usable without an implicit network grant, recovered attempts do not execute on startup',async t=>{
  const dir=temp(t),file=path.join(dir,'schedules.json'),old={...plan,id:'before',next:plan.time,enabled:true,config:{chat:'target'}}
  fs.writeFileSync(file,JSON.stringify([{...old,history:[{time:now,status:'running'}]},{...old,id:'other',enabled:false}]))
  let calls=0
  const timers=new Timers(dir,()=>{calls++},()=>{})
  assert.equal(timers.rows[0].history[0].status,'stopped')
  assert.deepEqual(timers.rows[1].history,[])
  assert.equal(timers.rows[0].config.weatherCity,undefined)
  await timers.tick(plan.time,true)
  assert.equal(calls,0)
  timers.change('other','toggle',now)
  await timers.tick(plan.time)
  assert.equal(calls,1)
})

test('phone weather is a local work request bound to one chat, never a generic phone schedule grant',()=>{
  const prompt='每天早上 8 点，在本对话发当天上海天气'
  const c={prompt,mode:'review',schedule:()=>{},provider:'local',chatId:'synthetic',companion:'test'}
  const {draft}=weatherAction(c)
  assert.equal(draft.target,'current')
  assert.equal(draft.rule,'day')
  assert.equal(draft.prompt,'查询上海今天的天气')
  assert.match(draft.time,/T08:00$/)
  for(const diff of [{provider:'openai'},{chatId:null},{mode:'read'},{readOnly:()=>true},{chatOnly:true},
    {chatSearch:true},{worker:true},{timer:'x'},{mediaInput:[{}]},{prompt:prompt+'并上传文件'},
    {prompt:'每天早上8点，在其他对话发当天上海天气'}])
    assert.equal(weatherAction({...c,...diff}),undefined)
})

test('local tools-only weather confirms without fabricating a thinking level and stays read-only after edit',async t=>{
  const dir=temp(t),store=new Store(dir,newProject(dir,'天气测试'))
  const model='fixture:tool',provider='local'
  store.select(provider,model,{kind:'compatible',chatOnly:false,url:'http://127.0.0.1:8089/v1',model,context:4096})
  const {localService,project}=store.prefs
  const chat=store.begin(sample,[],{localService,effort:'none'})
  const view=()=>({...store.prefs,catalog:{local:{items:[{id:model,levels:['none']}]}}})
  const timer=new Timers(dir,async()=>assert.fail('unexpected run'),()=>{})
  const prompt='查询上海今日天气',time=new Date(Date.now()+86400000)
  const args={target:'current',prompt,time:new Date(+time-time.getTimezoneOffset()*60000).toISOString().slice(0,16),rule:'day',title:'早间天气'}
  const source={localService,model,project,provider,chatId:chat.id,mode:'review',effort:'none',signal:new AbortController().signal}
  let confirmations=0
  await propose(source,args,async text=>{
    confirmations++
    assert.match(text,/思考 关闭/)
    assert.match(text,/Open-Meteo/)
    assert.equal(timer.rows.length,0)
  },store,timer,view)
  assert.equal(confirmations,1)
  const first=timer.rows[0].config
  const edit={chat:chat.id,model,provider,prompt:'查看上海今日天气',weatherCity:'上海',effort:'none',mode:'review',writes:true,collab:true}
  for(const cfg of [first,config(view(),edit,store)]){
    assert.equal(cfg.weatherCity,'上海')
    assert.equal(cfg.effort,'none')
    assert.equal(cfg.mode,'read')
    assert.equal(cfg.team.enabled,false)
    assert.equal(cfg.policy.writes,false)
    assert.equal(cfg.chat,chat.id)
  }
  for(const patch of [{prompt:'查看北京天气'},{prompt:'查看上海今日天气并写文件'},{weatherCity:null},{effort:'medium'}]){
    assert.throws(()=>config(view(),{...edit,...patch},store))
  }
  await assert.rejects(propose(source,{...args,prompt:'查看项目'},()=>assert.fail('generic timer'),store,timer,view),/思考/)
  assert.equal(timer.rows.length,1)
  const compatible={...view(),catalog:{local:{items:[{id:model,levels:['auto']}]}}}
  assert.equal(config(compatible,{...edit,effort:'auto'},store).effort,'auto')
  assert.throws(()=>config(compatible,{...edit,effort:'auto',weatherCity:null},store))
  const textOnly={...view(),catalog:{local:{items:[{id:model,levels:['auto'],textOnly:true}]}}}
  assert.throws(()=>config(textOnly,{...edit,effort:'auto'},store),/不支持工具调用/)
  const report={list:['auto','none','low','medium']}
  assert.deepEqual(scheduleLevels(report,'local',localService,null),['medium'])
  assert.deepEqual(scheduleLevels(report,'openai',localService,'上海'),['medium'])
  assert.deepEqual(scheduleLevels(report,'local',{chatOnly:true},'上海'),[])
  assert.deepEqual(scheduleLevels({...report,meta:{textOnly:true}},'local',localService,'上海'),[])
  assert.deepEqual(scheduleLevels(report,'local',null,'上海'),[])
})

test('everyday wording binds only the forecast city, not verbs or extra instructions',()=>{
  for(const prompt of ['查下上海天气','查一下今天上海的天气怎么样？','查询上海天气并发到本对话','上海今日天气，发给我','联网查询上海天气','看看上海天气如何']){
    assert.equal(forecastCity(prompt),'上海',prompt)
  }
  for(const prompt of ['不要查询上海天气','上海天气并把文件发给我','上海和北京天气','查下明天上海天气','查下我家天气','查询上海天气并打开网页']){
    assert.equal(forecastCity(prompt),undefined,prompt)
  }
})

test('approved daily forecast never asks again or opens a browser, including network failure',async t=>{
  for(const offline of [false,true]){
    const f=fixture(t,offline?{networkIssue:'offline'}:{})
    let opens=0
    const web={control:()=>{opens++}}
    await f.launch({prompt:'每天早上8点查下上海天气怎么样？',web})
    const row=f.timers.rows[0]
    assert.equal(row.config.weatherCity,'上海')
    const run=f.launch({...row.config,timer:row.id,prompt:row.prompt,web})
    if(offline)await assert.rejects(run)
    else await run
    assert.equal(opens,0)
    assert.equal(f.questions.length,1)
    assert.deepEqual(f.requests.map(r=>r.tools.map(t=>t.name)),[['Schedule'],['Search']])
    assert.equal(f.cities[0].searchParams.get('name'),'上海')
  }
})

test('unbound scheduled weather cannot reach the browser even with a stale tool call',async()=>{
  const {execute}=await import('../src/actions.mjs')
  let opens=0
  const c={timer:'legacy',prompt:'查上海天气，提醒我带伞',mode:'review',web:{control:()=>++opens}}
  const call={name:'Browser',input:{op:'read'}}
  await assert.rejects(execute(c,call),/Open-Meteo/)
  assert.equal(opens,0)
  assert.equal(await execute({...c,timer:null},call),1)
})

test('forecast with clothing and travel tips remains bound to one scheduled query',async t=>{
  const f=fixture(t)
  await f.launch({prompt:'每天早上8点查询上海天气，附上穿衣和出行建议'})
  const row=f.timers.rows[0]
  assert.match(row.prompt,/穿衣和出行建议/)
  await f.launch({...row.config,timer:row.id,prompt:row.prompt})
  assert.match(f.events.at(-1).delta,/穿衣建议.*薄外套[\s\S]*出行建议.*雨具/)
  assert.equal(f.questions.length,1)
  assert.equal(f.cities.length,2)
})

test('Daily phone shorthand locks the weather city and current thread, including a live authorized cloud selection',()=>{
  const c={prompt:'每天早上8点查上海天气',mode:'review',schedule:()=>{},provider:'deepseek',chatId:'synthetic',companion:'test',phoneLive:()=>true}
  const {draft}=weatherAction(c)
  assert.equal(draft.target,'current')
  assert.equal(draft.prompt,'查询上海今天的天气')
  assert.match(draft.time,/T08:00$/)
  assert.equal(weatherAction({...c,phoneLive:()=>false}),undefined)
  assert.equal(weatherAction({...c,workPermit:'once'}),undefined)
})


test('paired weather follows the approved model in one mobile inbox and cannot rebind to an unrelated turn',async t=>{
  const dir=temp(t),store=new Store(dir,newProject(dir,'跨模型天气'))
  const model='fixture:tool',provider='local'
  store.select(provider,model,{kind:'compatible',chatOnly:false,url:'http://127.0.0.1:8089/v1',model,context:4096})
  const {localService,project}=store.prefs
  const view=()=>({...store.prefs,catalog:{local:{items:[{id:model,levels:['none']}]}}})
  const timer=new Timers(dir,async()=>assert.fail('unexpected dispatch'),()=>{})
  const base='openai'
  const c=store.begin('你好',[],{effort:'none',companion:'device'},
    {phoneHome:true,project,provider:base,mode:'review',models:{[base]:'gpt-6.2-astra'}})
  c.turns[0].status='done';store.save(c)
  const chat=store.begin(sample,[],{localService,effort:'none',companion:'device',phoneAuto:1,phoneRoute:1,sourceProvider:provider},
    {chat:c.id,project,provider,mode:'review',models:{[provider]:model}})
  store.save(chat)
  const turn=chat.turns.at(-1)
  const prompt='查询上海今日天气',time=new Date(Date.now()+86400000)
  const args={target:'current',prompt,time:new Date(+time-time.getTimezoneOffset()*60000).toISOString().slice(0,16),rule:'day',title:'早间天气'}
  const source={...turn,prompt:sample,project,provider,model,localService,chatId:chat.id,mode:'review',effort:'none',signal:new AbortController().signal,phoneLive:()=>true}
  const {destinationMatches,routeOf}=await import('../src/phone-route.mjs')
  const {timerRights}=await import('../src/full-consent.mjs')
  assert.notEqual(chat.provider,provider)
  for(const corrupt of [{companion:'other'},{id:'stale'},{chatId:'missing'},{companion:null}]){
    await assert.rejects(propose({...source,...corrupt},args,()=>assert.fail('cross-device proposal'),store,timer,view))
    assert.equal(timer.rows.length,0)
  }
  let asked=0
  await propose(source,args,async()=>{assert.equal(timer.rows.length,0);asked++},store,timer,view)
  assert.equal(asked,1)
  const row=timer.rows[0],cfg=row.config
  assert.equal(row.createdBy.origin,'phone')
  assert.equal(cfg.phoneOrigin,turn.id)
  assert.equal(cfg.weatherCity,'上海')
  assert(destinationMatches(chat,cfg))
  assert.equal(timerRights(store.prefs,cfg,chat).effective,'weather')
  for(const corrupted of [{phoneOrigin:null},{phoneOrigin:chat.turns[0].id},{model:'replaced'},{remoteOwner:null},{weatherCity:null},{chat:'other'}]){
    assert.equal(destinationMatches(chat,{...cfg,...corrupted}),false)
  }
  const bad={...chat,turns:chat.turns.map(t=>({...t,transferred:true}))}
  assert.equal(destinationMatches(bad,cfg),false)
  const copy=new Timers(dir,async()=>assert.fail('unexpected replay'),()=>{}).rows[0]
  const continuation=store.begin(row.prompt,[],{...copy.config,timer:copy.id},
    {project,provider,mode:'read',models:{[provider]:model},chat:cfg.chat})
  assert.equal(continuation.id,chat.id)
  assert.equal(continuation.provider,base)
  assert.equal(routeOf(continuation),provider)
  assert.equal(continuation.turns.at(-1).mode,'read')
  assert.equal(continuation.turns.at(-1).policy.writes,false)
  assert.equal(store.history.size,1)
})
