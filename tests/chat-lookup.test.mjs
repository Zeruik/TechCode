import test from 'node:test'
import assert from 'node:assert/strict'
import {lookupStatus,publicLookup,chatLookup,optionalLookup,weatherQuestion,questionPeriod,resolvedLookup} from '../src/chat-lookup.mjs'

test('small talk, questions about TechCode and transformations stay in chat',()=>{
  for(const q of ['你能做啥呀','你能做什么？','你是谁','你能查天气吗？','你能联网吗','新闻是什么','教我怎么查询天气',
    '上海天气这四个字怎么读','模拟天气预报','天气真好','写一篇今天的新闻','天气数据如何获取','今天有点冷',
    'Tell me about your capabilities','Can you check the weather?','帮我翻译：What is the weather in Shanghai today?',
    '编辑这份新闻稿','每天早上八点查上海天气','今天 1+1 等于几','请分析天气对上海企业的影响','我家附近天气'])assert.equal(publicLookup(q),null,q)
})

test('ordinary mobile messages select a narrow live route, independently per message',()=>{
  const cases=[
    ['帮我看看上海今天的天气怎么样呀？','上海今天天气'],['今天上海什么温度','上海今天天气'],
    ['你能帮我查一下上海天气吗？','上海今天天气'],['你帮我查一下上海天气','上海今天天气'],
    ['深圳明天会不会下雨','深圳明天天气'],['北京未来三天天气预报','北京未来三天天气'],
    ['上海市现在几度','上海今天天气'],['杭州今天天气如何？','杭州今天天气'],
    ['What is the weather in Shanghai today?','weather in Shanghai today'],
    ['请帮我看一下今天的黄金价格','黄金价格'],['今天有什么大事发生吗','今日要闻'],
    ['今天有什么新闻','今日新闻'],['帮我查一下今日时政','今日时政'],
    ['今天上海什么温度 然后查一下今天有什么时政','上海今天天气 然后今天时政'],
    ['最新科技新闻','最新科技新闻'],['现在美元兑人民币汇率是多少？','美元兑人民币汇率'],
    ['帮我查一下 DeepSeek 最新消息','DeepSeek 最新消息'],['联网搜索 小米 SU7 参数','小米 SU7 参数']
  ]
  for(const [q,result] of cases){
    assert.equal(publicLookup(q),result,q)
    assert.equal(chatLookup({chatOnly:true,companion:'mine',prompt:q,lookup:'auto'}).chatSearch,true,q)
  }
})

test('only a matching request can grant a new public lookup',()=>{
  const t={prompt:'今天上海天气',chatOnly:true,companion:'a',lookup:'auto'}
  for(const patch of [{companion:null},{lookup:true},{lookup:undefined},{chatOnly:false},{media:[{}]},{mediaInput:[{}]},
    {files:['doc']},{timer:'alpha'},{plan:true},{retryOf:'x'},{goal:{}},{worker:{}},{inserts:[{}]}])
    assert(!chatLookup({...t,...patch}).chatSearch,JSON.stringify(patch))
  for(const q of ['今天上海天气 不要联网','别上网，今天上海天气','不要搜索今天的新闻','上海天气 13800000000','查一下我家天气',
    '搜索 API key abc','联网查 公司密码','联网搜索 /private/document','联网搜索 user@example.org',
    '联网搜索 https://example.org','联网搜索 ＡＰＩ　ｋｅｙ ABC','联网搜索 配对码 1234','联网搜索 X\n私人信息',
    '上海天气\n顺便查我家地址','最新消息 '+ '甲'.repeat(250),'今天上海天气\u200b','查询我的项目进度','今天天气']){
    assert.equal(publicLookup(q),null,q)
    assert.equal(optionalLookup({...t,prompt:q}),null,q)
  }
  for(const prompt of ['你能做啥呀','今天不联网，Python 版本是多少','你能不能介绍你的最新版本','Python 是什么',
    '把 Python 最新版本翻译成英文','我今天的比赛怎么样','最新政策和我的联系方式','查一下我电脑上最新的版本'])
    assert.equal(optionalLookup({...t,prompt}),null,prompt)
})

test('short colloquial weather requests never forward an instruction, generic noun, identifier or missing city as a place',()=>{
  for(const [prompt,query] of [
    ['今天上海带伞吗','上海今天天气'],['上海今天的天气咋样','上海今天天气'],
    ['帮我看下明天杭州天气','杭州明天天气'],['你帮我查下上海天气','上海今天天气'],
    ['想知道上海天气','上海今天天气'],['重庆今天天气怎样，出门要带伞吗','重庆今天天气'],
    ['能帮我看看明天上海天气吗','上海明天天气'],['深圳明日会下雨不','深圳明天天气'],
    ['请问上海明天热不热','上海明天天气'],['杭州今天有雨吗','杭州今天天气'],
    ['weather in San Francisco tomorrow','weather in San Francisco tomorrow']
  ])assert.equal(publicLookup(prompt),query,prompt)
  for(const prompt of ['电脑温度','手机温度','室温几度','最新天气','最高气温','外面几度','上海同事张三天气',
    '会不会下雨','下不下雨','这几天会不会下雨','昨天上海天气','我的公司天气','weather in lab unit',
    'weather in someone','weather in the house','weather in the office','今天体感温度','不要查上海天气',
    '今天上海台风出门开车安全吗','想知道我同事的名字','帮我看看天气','华东项目温度']){
    assert.equal(publicLookup(prompt),null,prompt)
  }
})

test('a bare city completes one just-asked question on this phone and thread only, never an old or edited instruction',()=>{
  const t={at:1000,prompt:'明天会不会下雨',lookup:'auto',chatOnly:true,model:'small',companion:'mine',status:'done',awaitCity:true}
  assert.equal(weatherQuestion(t),1)
  const next={at:1300,chatOnly:true,lookup:'auto',companion:'mine',prompt:'上海',model:'small'}
  assert.deepEqual(chatLookup(next),{})
  assert.equal(resolvedLookup({...next,...chatLookup(next,t)}),'上海明天天气')
  for(const patch of [{companion:'else'},{borrowed:true},{awaitCity:undefined},{inserts:[{}]},{status:'error'},{at:-600000},{model:'different'},{lookup:undefined}])
    assert.deepEqual(chatLookup(next,{...t,...patch}),{})
  for(const patch of [{prompt:'上海 公司'},{prompt:'李某某'},{prompt:'北京和上海'},{prompt:'上海别联网'},{media:[{}]},{files:['a']},{plan:true},{prompt:'上海\n'}])
    assert.deepEqual(chatLookup({...next,...patch},t),{})
  for(const prompt of ['电脑温度','你能做啥呀','你能查天气吗','天气这两个字用英语怎么说','别联网 明天天气','测试会下雨吗'])
    assert.equal(weatherQuestion({...t,prompt}),undefined)
  assert.equal(resolvedLookup({...next,weatherDay:99}),null)
  assert.equal(resolvedLookup({...next,weatherDay:1,prompt:'上海之外的资料'}),null)
})

test('natural refusals, including curly apostrophes and spaces, never grant a public query',()=>{
  for(const prompt of ['Don’t search the latest Python version','Python 最新版本别联网','Python 最新版本先不要再去搜','Python 最新版别 联 网','Python 最近更新不用外部检索',
    '不使用网络查今天的新闻','离线分析一下今年科技展会','Python 最新版 别用网页','Python 最新发布 不能到网上找']){
    assert.equal(publicLookup(prompt),null,prompt)
    assert.equal(optionalLookup({prompt,chatOnly:true,companion:'A',lookup:'auto'}),null,prompt)
  }
})

test('spoken phone requests keep the two sources separate and avoid location guessing',()=>{
  const msg={at:123,chatOnly:true,lookup:'auto',companion:'p'}
  for(const [prompt,query] of [
    ['今天上海什么温度 然后查一下今天有没有什么时政','上海今天天气 然后今天时政'],
    ['上海今天气温怎么样？还有今天有啥新闻','上海今天天气 然后今天新闻'],
    ['小红，今天上海会下雨吗','上海今天天气'],
    ['麻烦帮我查一下今天上海有没有雨','上海今天天气'],
    ['你能告诉我今天上海天气吗','上海今天天气'],
    ['上海今天下雨吗？出门要带伞吗','上海今天天气'],
    ['今天上海天气顺便讲一下新闻','上海今天天气 然后今天新闻'],
    ['今天上海有没有什么新闻呀','今日上海新闻'],
    ['最近有没有什么科技新闻','最新科技新闻']
  ]){
    assert.equal(publicLookup(prompt),query,prompt)
    assert.deepEqual(chatLookup({...msg,prompt}),{chatSearch:true},prompt)
  }
  for(const prompt of ['你能做啥呀','小红，你能告诉我你能做什么吗','你能告诉我天气怎么查吗','小红，今天我家有没有雨',
    '今天天气然后查一下今天有没有什么时政','帮我翻译上海今天气温怎么样？还有今天有啥新闻',
    '告诉我今天上海有没有雨，再查一下工号','上海天气还有昨天的新闻','上海天气，顺便说一下我收到的消息',
    '今天上海什么温度 然后查一下今天有没有什么时政，别上网','上海天气顺便查一下同事的邮箱',
    '上海气温还有今天新闻，不要查天气','小红把今天上海天气发给客户']){
    assert.equal(publicLookup(prompt),null,prompt)
    assert.equal(optionalLookup({...msg,prompt}),null,prompt)
  }
  assert.equal(weatherQuestion({...msg,prompt:'小红，明天有没有雨呀？'}),1)
})

test('an explicit product version is a model decision, never a general dotted identifier',()=>{
  const t={chatOnly:true,lookup:'auto',companion:'phone'}
  for(const [prompt,query] of [
    ['帮我查一下 DeepSeek V4.1 发布了吗？','DeepSeek V4.1 发布了吗'],
    ['GPT-6.3 Astra 出了吗','GPT-6.3 Astra 出了吗'],
    ['Android 16 什么时候发布？','Android 16 什么时候发布'],
    ['Python 3.14.1 更新了什么','Python 3.14.1 更新了什么']
  ]){
    assert.equal(publicLookup(prompt),null,prompt)
    assert.equal(optionalLookup({...t,prompt}),query,prompt)
    assert.equal(optionalLookup({...t,prompt,files:['local']}),null,prompt)
    assert.equal(optionalLookup({...t,prompt,lookup:'off'}),null,prompt)
  }
  for(const prompt of ['Python 3.14.1','Python 192.168.0.1 发布了吗','DeepSeek V4.12345678 发布了吗',
    'Python 3.14.private 有更新吗','Python 3.14.1.1 更新了什么','GPT-6.3 Astra 出了吗，别查',
    '帮我查一下 DeepSeek V4.1 发布了吗？我有内部文档','写一篇 Python 3.14 发布了吗',
    '新版本从 a.co 发布了吗','文件里 Python 3.14 发布了吗','你是 GPT-6.3 吗']){
      assert.equal(optionalLookup({...t,prompt}),null,prompt)
  }
})

test('umbrella and travel questions extract a city and day without forwarding a sentence',()=>{
  const common={chatOnly:true,companion:'phone',lookup:'auto'}
  for(const [prompt,result] of [
    ['小红帮我看看上海今天多少度','上海今天天气'],
    ['你能帮忙看一眼上海明天需不需要带伞呀','上海明天天气'],
    ['明天在上海出门用带雨伞么？','上海明天天气'],
    ['明天去上海，要下雨不？','上海明天天气'],
    ['帮我看看今天上海温度多少度，出门需要带伞吗','上海今天天气'],
    ['小红，今天上海冷吗','上海今天天气'],
    ['上海今天下雨吗？带不带伞？','上海今天天气'],
    ['上海今天天气怎么样需要带把伞吗','上海今天天气'],
    ['上海今天天气怎么样，有什么时政新闻','上海今天天气 然后今天时政新闻'],
    ['出门要带伞吗，南京？','南京今天天气'],
    ['现在上海多少度啦？','上海今天天气'],
    ['帮我看下今天上海的天气，要不要带把伞？','上海今天天气'],
    ['我明天要去上海，穿什么好？','上海明天天气'],
    ['今天在北京，要下雨吗','北京今天天气'],
    ['查一下今天几度，上海','上海今天天气']
  ]){
    assert.equal(publicLookup(prompt),result,prompt)
    assert.deepEqual(chatLookup({...common,prompt}),{chatSearch:true})
  }
  for(const [prompt,day] of [['明天用带伞吗',1],['需要带伞吗',0],['后天冷不冷',2]]){
    assert.equal(publicLookup(prompt),null,prompt)
    assert.equal(weatherQuestion({...common,prompt}),day,prompt)
  }
  for(const prompt of ['别查天气，明天去上海','上海今天冷吗，是一句问话吗','出门要带伞吗，我家','今天上海，明天北京天气',
    '我要去上班，要带伞吗','我明天要去上海参会，穿什么好','明天去上海办事，查下雨','今天有点冷','上海明早和今天温度多少','天气是什么？','温度是什么',
    '上海有几个带伞的人','明天去上海的机票多少钱','翻译上海今天冷吗','我家今天冷吗']){
    assert.equal(publicLookup(prompt),null,prompt)
    assert.equal(weatherQuestion({...common,prompt}),undefined,prompt)
  }
})

test('a timely word alone does not grant automatic lookup for names, local events, instructions or order numbers',()=>{
  const t={chatOnly:true,companion:'phone',lookup:'auto'}
  for(const prompt of ['不要去谷歌搜索 NASA 最新发射','请别帮忙查新闻 最新版本是什么',
    '请只根据上下文解释 NASA 现在的任务','别用 Bing 查询 Python 当前版本','不用上网 Python 今天更新了吗',
    '帮忙看下这个单号 A6489今天涨价了吗','小明今天的比赛怎么样','校队今天比赛结果',
    '小雨最近手机价格','现在小林拿冠军了吗','明光小区今天最新政策','公司下周发布什么型号',
    'FooLab prototype latest release','Project Rivet launch today','Cedar latest price','今天要发布版本了，真开心！']){
    assert.equal(publicLookup(prompt),null,prompt)
    assert.equal(optionalLookup({...t,prompt}),null,prompt)
  }
  for(const prompt of ['下届世界杯什么时候开幕','现在的英国首相是谁','英伟达最近发布了哪些显卡',
    '苹果今年最新的手机是哪款','Python 当前最新版本是多少','NASA 最新发射','今天美股开市吗',
    '下一次奥运会在哪里举办','人民币汇率现在多少','iPhone现在多少钱','Claude Code 最近有什么新功能',
    'What is the latest Python version','Who is the current US president']){
    assert.equal(optionalLookup({...t,prompt}),prompt,prompt)
  }
})

const autoChat={lookup:'auto',companion:'paired',model:'local-model',chatOnly:true,at:10000}

test('parts of the day are never silently reduced to all-day temperatures',()=>{
  for(const [prompt,want] of [
    ['上海明早温度多少','上海明天早上天气'],
    ['上海明早气温多少度？','上海明天早上天气'],
    ['明天早晨在上海出门要带伞吗？','上海明天早上天气'],
    ['告诉我今天杭州下午会下雨吗','杭州今天下午天气'],
    ['明天上海上午天气','上海明天上午天气'],
    ['广州后天中午会不会下雨啊','广州后天中午天气'],
    ['明晚天气怎么样，成都','成都明天晚上天气'],
    ['上海傍晚天气','上海今天傍晚天气'],
    ['weather in London tomorrow morning','weather in London tomorrow morning']
  ]){
    assert.equal(publicLookup(prompt),want,prompt)
    assert.deepEqual(chatLookup({...autoChat,prompt}),{chatSearch:true})
  }
  for(const prompt of ['上海明早八点和晚上几点','上海明早杭州天气','明天上海后天早上天气','下午去上海上午天气',
    '我的航班今晚几点','明早帮我润色上海天气预报','上海的地址，明早天气','不要搜索，明早天气',
    '今天和明天早上上海温度','上海未来三天早上天气','上海明天早上天气提醒我','上海明早天气\n附件',
    '假设上海明早天气','上海明天早上天气，别联网','明天早上家附近会下雨吗','上海今晚给李总发天气']){
    assert.equal(publicLookup(prompt),null,prompt)
    assert(!chatLookup({...autoChat,prompt}).chatSearch,prompt)
    assert.equal(optionalLookup({...autoChat,prompt}),null,prompt)
  }
})

test('missing city preserves only a validated period and refuses stale or unshared turns',()=>{
  const prev={...autoChat,prompt:'明早会下雨吗',awaitCity:true,status:'done'}
  const next={...autoChat,prompt:'上海',at:11000}
  assert.equal(weatherQuestion(prev),1)
  const choice=chatLookup(next,prev)
  assert.deepEqual(choice,{chatSearch:true,weatherDay:1,weatherPeriod:'早上'})
  assert.equal(resolvedLookup({...next,...choice}),'上海明天早上天气')
  assert.equal(resolvedLookup({...next,...choice,prompt:'London'}),'weather in London tomorrow morning')
  for(const patch of [{weatherPeriod:'project'},{weatherPeriod:'constructor'},{weatherDay:3},{weatherDay:8},{weatherPeriod:0},{weatherPeriod:['早上']}]){
    assert.equal(resolvedLookup({...next,...choice,...patch}),null)
  }
  for(const patch of [{lookup:'off'},{model:'another'},{at:1e6},{files:[{}]},{companion:'other'},{queued:true}]){
    assert.deepEqual(chatLookup({...next,...patch},prev),{})
  }
})

test('questions about ability precede location prompts, public vocabulary never opens a task',()=>{
  for(const prompt of ['你可以帮我查天气吗','你能不能帮我查一下天气呀','你能帮忙看天气吗','Can you check the weather?']){
    const q={...autoChat,prompt}
    assert.match(lookupStatus(q),/查询|look up/)
    assert.equal(weatherQuestion(q),undefined)
    assert.equal(optionalLookup(q),null)
    assert.deepEqual(chatLookup(q),{})
  }
  for(const prompt of ['今天的浦东机场航班有延误吗','梅西昨晚进了几个球','今天首都机场航班有取消吗']){
    assert.equal(optionalLookup({...autoChat,prompt}),prompt)
    assert.equal(optionalLookup({...autoChat,prompt,lookup:'off'}),null)
    assert.equal(optionalLookup({...autoChat,prompt,files:[{}]}),null)
  }
  for(const prompt of ['今天的浦东机场航班 MU0123 有延误吗','杭州小明昨晚进了几个球','小李机场航班最新动态',
    '帮我查今天梅西发了什么','浦东机场今天有小李的航班吗','我的机票今天有延误吗','不要查梅西昨晚进了几个球']){
    assert.equal(optionalLookup({...autoChat,prompt}),null)
  }
})

test('a time-only follow-up asks for the missing city and never reuses the old location',()=>{
  const observation={kind:'tool',tool:'Search',done:true,directSource:'Open-Meteo'}
  const first={...autoChat,prompt:'上海今天气温多少度？',chatSearch:true,status:'done',items:[observation]}
  const second={...autoChat,at:first.at+1000,prompt:'明早呢？'}
  for(const [prompt,day,slot,query] of [
    ['明早呢？',1,'早上','杭州明天早上天气'],['那明天下午呢',1,'下午','杭州明天下午天气'],
    ['那，今天晚上？',0,'晚上','杭州今天晚上天气'],['后天呢？',2,'','杭州后天天气'],
    ['明天呢',1,'','杭州明天天气'],['傍晚呢',0,'傍晚','杭州今天傍晚天气']
  ]){
    const next={...second,prompt}
    const question={...next,...chatLookup(next,first)}
    assert.equal(resolvedLookup(question),null)
    assert.equal(weatherQuestion(question),day,prompt)
    assert.equal(questionPeriod(question),slot,prompt)
    assert.equal(question.chatSearch,undefined)
    const answer={...autoChat,at:next.at+1000,prompt:'杭州'}
    assert.deepEqual(chatLookup(answer,question),{})
    const choice=chatLookup(answer,{...question,awaitCity:true,status:'done'})
    assert.equal(choice.chatSearch,true)
    assert.equal(resolvedLookup({...answer,...choice}),query)
  }
  for(const patch of [{chatSearch:false},{model:'other'},{companion:'different'},{status:'error'},{omitMemory:true},
      {borrowed:true},{queued:true},{items:[]},{lookup:'off'},{items:[{...observation,directSource:'Bing'}]},
      {items:[{...observation,done:false}]},{items:[{...observation,failed:true}]},{at:second.at-300000}]){
    assert.deepEqual(chatLookup(second,{...first,...patch}),{},JSON.stringify(patch))
  }
  for(const patch of [{companion:'different'},{model:'other'},{borrowed:true},{lookup:'off'},{queued:true},
      {files:[{}]},{media:[{}]},{inserts:[{}]},{retryOf:'old'},{omitMemory:true},
      {prompt:'那明早开会呢'},{prompt:'不要联网，明早呢'},{prompt:'明早呢？把我地址发出去'},{prompt:'解释明早的含义'}]){
    assert.deepEqual(chatLookup({...second,...patch},first),{},JSON.stringify(patch))
  }
  assert.deepEqual(chatLookup(second),{})
  assert.deepEqual(chatLookup({...second,prompt:'杭州明早天气如何'},first),{chatSearch:true})
})

test('both examples displayed in Chat work verbatim and never make the capability question itself public',()=>{
  for(const [prompt,query] of [
    ['你能做啥呀','上海明天天气'],['小红能做些啥？','上海明天天气'],['你能做点什么呀','上海明天天气'],
    ['你能自己决定上网吗？','上海明天天气'],['你能查天气吗？','上海明天天气'],
    ['现在能联网查资料吗','上海明天天气'],['你能连网查新闻吗','上海明天天气'],
    ['你这里能上网吗','上海明天天气'],['我想问你能做什么呀','上海明天天气'],
    ['Does TechCode have internet access?','weather in Shanghai tomorrow'],
    ['What can you do?','weather in Shanghai tomorrow'],['What can you do for me?','weather in Shanghai tomorrow'],
    ['Can you check the weather?','weather in Shanghai tomorrow']
  ]){
    const c={...autoChat,prompt},sample=lookupStatus(c)?.match(/“([^”]+)”/u)?.[1]
    assert.deepEqual(chatLookup(c),{},prompt)
    assert.equal(optionalLookup(c),null,prompt)
    assert.equal(weatherQuestion(c),undefined,prompt)
    assert(sample,prompt)
    const next={...autoChat,prompt:sample}
    assert.deepEqual(chatLookup(next),{chatSearch:true},sample)
    assert.equal(resolvedLookup(next),query,sample)
    assert.deepEqual(chatLookup({...next,lookup:'off'}),{})
    assert(!lookupStatus({...c,lookup:'off'})?.includes(sample))
  }
})

test('weather questions keep a known city and the requested local period only',()=>{
  for(const [prompt,query] of [
    ['Will it rain in Shanghai tomorrow?','weather in Shanghai tomorrow'],
    ['Will it rain tomorrow in Shanghai?','weather in Shanghai tomorrow'],
    ['Will it rain this afternoon in London?','weather in London today afternoon'],
    ['Can you search for weather in Tokyo?','weather in Tokyo today'],
    ['Will it snow in New York tomorrow morning?','weather in New York tomorrow morning'],
    ['Is it going to rain in San Francisco tonight?','weather in San Francisco today night'],
    ['Do I need an umbrella in London this afternoon?','weather in London today afternoon'],
    ['What is the weather in Tokyo this evening?','weather in Tokyo today evening'],
    ['Can you check the weather in London tomorrow?','weather in London tomorrow'],
    ['上海明天要不要打伞','上海明天天气'],['上海今天会不会很热','上海今天天气'],
    ['你能查一下上海天气吗','上海今天天气'],['你能查今天上海的天气吗','上海今天天气'],
    ['请你查一下上海天气','上海今天天气'],['你能搜一下今天上海的天气吗','上海今天天气'],
    ['明天上海那边要不要带伞？','上海明天天气'],['香港今天会很热吗','香港今天天气']
  ]){
    assert.equal(publicLookup(prompt),query,prompt)
    assert.equal(optionalLookup({...autoChat,prompt}),null)
    for(const override of [{companion:null},{chatOnly:false},{lookup:'off'},{files:['draft']},{media:[{}]},{inserts:[{}]}])
      assert.deepEqual(chatLookup({...autoChat,prompt,...override}),{})
  }
  const last={...autoChat,prompt:'Will it rain tomorrow morning?',status:'done',awaitCity:true}
  assert.equal(weatherQuestion(last),1)
  assert.equal(questionPeriod(last),'早上')
  const now={...autoChat,prompt:'London',at:last.at+1}
  assert.deepEqual(chatLookup(now,last),{chatSearch:true,weatherDay:1,weatherPeriod:'早上'})
  assert.deepEqual(chatLookup({...now,companion:'different'},last),{})
})

test('a weather example quoted for editing, a private location or an opt-out never leaves chat',()=>{
  for(const prompt of ['Translate “Will it rain in Shanghai tomorrow?”','Do not search, will it rain in Shanghai tomorrow?',
    'Can you check the weather in my office?', 'Will it rain in confidential park tomorrow?', 'Will it rain in London tomorrow? No internet.',
    'Will it rain in London and Paris tomorrow?', 'Will it rain in London tomorrow morning tonight?',
    'Will it rain tomorrow in London tonight?', 'Do not look up the weather in Shanghai tomorrow',
    'Can you search for weather in Tokyo office?', '上海今天有点冷', '你能帮我把上海天气四个字翻译成英文吗',
    '你能查一下我住的小区天气吗', '请你搜一下上海天气，别联网', '你能编一段北京天气预报吗',
    'Will it rain in London tomorrow? Add my notes', 'Will it rain in Shanghai tomorrow?\nTokyo',
    'Will it rain in 100 New York Lane tomorrow?', '天气通知，上海那边要不要带伞？', '不要查，香港今天会很热吗',
    'Can you check the weather in London for my file?', 'How do I ask “Will it rain in Shanghai tomorrow?”']){
    const q={...autoChat,prompt}
    assert.equal(publicLookup(prompt),null,prompt)
    assert.equal(optionalLookup(q),null,prompt)
    assert.equal(weatherQuestion(q),undefined,prompt)
    assert.deepEqual(chatLookup(q),{},prompt)
  }
})


test('automatic phone describes actual permissions without requesting a switch or inheriting other grants',async()=>{
  const {inboxCapabilities}=await import('../src/chat-lookup.mjs')
  const c={phoneAuto:1,chatOnly:true,companion:'phone',lookup:'auto',mobileWorkMode:'review',phoneTrusted:true,phoneAccess:'auto'}
  assert.match(lookupStatus({...c,prompt:'你能做啥呀'}),/直接新建和修改/)
  assert.match(inboxCapabilities(c),/可直接修改普通文本文档/)
  for(const patch of [{phoneAccess:'ask'},{phoneTrusted:false}]){
    assert.match(inboxCapabilities({...c,...patch}),/需确认/)
    assert.doesNotMatch(inboxCapabilities({...c,...patch}),/直接修改/)
  }
  assert.match(inboxCapabilities({...c,mobileWorkMode:'read'}),/当前只读/)
  assert.match(inboxCapabilities({...c,disableLookup:true}),/关闭按需联网/)
  assert.equal(inboxCapabilities({...c,timer:'now'}),'')
  assert.equal(inboxCapabilities({...c,companion:null}),'')
})
