import test from 'node:test'
import assert from 'node:assert/strict'
import {publicLookup,chatLookup,optionalLookup} from '../src/chat-lookup.mjs'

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
