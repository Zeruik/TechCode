import {knownCity} from './city-cues.mjs'
import {periodKey,periodName} from './weather-period.mjs'
import {publicTopic} from './lookup-topics.mjs'
import {omitNotes} from './turn-privacy.mjs'
// Pure chat makes a per-message routing decision on the computer. Never
// extrapolate a public query from history, a file, a draft or model output.
const privateData=/[\p{Cc}\p{Cf}\p{Cs}\\/@=<>#%:：]|\w+\.\w{2,}|\d(?:[(). -]*\d){6,}|密码|密钥|口令|验证码|配对码|身份证|手机号|银行卡|住址|家庭地址|我家|小区|门牌|用户名|账号|我叫|我的|我们|附近|这里|所在位置|当前位置|姓名|电话|邮件|邮箱|地址|项目|附件|文件|聊天|私密|隐私|个人|内部|保密|草稿|令牌|token|secret|api[ _-]?key|password|passwd|cookie|bearer|authorization|private[ _-]?key|localhost|\b(?:my|our|me|private|file|attachment|nearby|internal|confidential)\b/iu
const refusal=/(?:不要|不想|不需(?:要)?|别|不必|不能|禁止|拒绝|无需|勿|不准|不许)[^。!?！？\n]{0,18}(?:网|搜|检索|外发|往外发|访问|查|浏览|谷歌|百度|必应|bing|google)/iu
const optOut=/(?:不(?:要|用|能|许|可|需(?:要)?)?|别|禁止|拒绝|关闭|关掉|无需|不能|跳过|不要再|不可|不允许|勿|不准|先别)\s*(?:(?:使用|调用|用|依赖|再|进行|到|去|外部|公开|实时|自动|帮我|给我)\s*){0,4}(?:网|联\s*网|搜|检索|外发|访问|上网|查|浏览)|离线|只用本地|不出本机|\b(?:offline|don['’]t|do\s+not|without|never|no)\b/iu
const question=/^(?:请问|你好|小红|hi|hello|请|告诉我|那么|那|介绍一下|说说)*[，, ]*(?:你|您|小红|techcode|这个软件|这个助手|本软件)(?:到底|现在|都|还|可以|能|会|有|是|叫|支持|擅长|究竟|的|怎么|能不能|可不可以|什么)|^(?:what can you do|who are you|how can you help|can you (?:browse|search|check|access) (?:the )?(?:web|internet|weather))\b/iu
const normalized=s=>typeof s==='string'?s.normalize('NFKC').trim():''
const askForHelp=/^(?:小红[, ]*)?(?:您|你)(?:能不能|能|可以|可不可以|方便)?(?:(?:帮我|帮忙|给我)(?=查|搜|看|上网|联网)|告诉我)/iu
// Do not let a model mistake older evidence for a question about its identity.
export function aboutAssistant(text){
  const q=normalized(text)
  return /^(?:(?:嗨|你好|小红|请问|我想问|那么|那)[, ]*)?(?:(?:你|您|小红|TechCode|这个助手)(?:现在|都|到底|还)?(?:是谁|叫什么(?:名字)?|能做(?:什么|啥)|会做(?:什么|啥)|有什么(?:功能|本领|能力)|能帮我(?:做|干)?(?:什么|啥)|能干(?:什么|啥)|(?:会|能|可以)(?:做|干)(?:点|些|点儿)?(?:嘛|啥|什么)|有哪些(?:功能|本领|能力)|(?:能|可以|支持)(?:联网|上网|查询?天气))|你会什么|介绍一下你自己|自我介绍一下|what can you do(?: for me)?|who are you|what(?:'s| is) your name)[呀啊吗呢嘛啦吧哦!！。?？~ ]*$/iu.test(q)
}
export const lookupDeclined=text=>refusal.test(normalized(text))||optOut.test(normalized(text))
export function localConversation(text){
  const q=normalized(text)
  return question.test(q)&&!askForHelp.test(q)||lookupDeclined(q)||/^(?:你好|您好|在吗|嗨|早上好|谢谢|hello|hi|hey)[!！。?？呀吗啊啦~ ]*$/iu.test(q)
}

// These match the whole request. A city is the only user-specified value
// passed to geocoding, never a coordinate, address or free-form paragraph.
const weatherIntro=/^(?:小红,?)?(?:(?:请问|请|我想知道|想知道|问一下|想问下|麻烦你|麻烦|能不能|能否|可以|能)?(?:帮忙|帮我|给我)?(?:查询一下|查一下|查一查|查下|查查|查询|查|看一下|看一眼|看下|看看|告诉我)?)(?:我(?=(?:今天|明天|后天)?(?:出门在|要去|在|到|去)))?/u
// Accept complete requests only. Reduce them to the same city/day/period
// contract as Chinese. Never forward a raw sentence or infer a location.
const weatherEn=/^(?:(?:what(?:['’]s| is) |how(?:['’]s| is) )?(?:the )?(?:weather|temperature|forecast)(?: (?:in |for )?([a-z][a-z -]{1,34}))?|(?:will it (?:rain|snow)|is it (?:going to (?:rain|snow)|raining|snowing)|do i need an umbrella)(?: in ([a-z][a-z -]{1,34}))?)$/iu
const timeEn=/ (?:(today|tomorrow)(?: (late morning|morning|noon|afternoon|evening|night))?|this (late morning|morning|afternoon|evening)|tonight)$/iu
function englishWeather(raw){
  // Both “rain tomorrow in London” and “rain in London tomorrow” have
  // one time slot. A second day, person, address or extra clause won't fit.
  const q=raw.replace(/ +/gu,' ').replace(/ (today|tomorrow|tonight|this (?:morning|afternoon|evening)) (in [a-z][a-z -]{1,34})$/iu,' $2 $1')
  const time=timeEn.exec(q)
  const parts=weatherEn.exec(time?q.slice(0,time.index):q)
  if(!parts)return
  const named=parts[1]||parts[2]
  const city=knownCity(named)
  if(named?(!city||citiesOnly.test(city)):!time)return
  const slot=time?.[2]||time?.[3]||(time?.[0].toLowerCase()===' tonight'?'night':'')
  return {city,day:time?.[1]?.toLowerCase()==='tomorrow'?1:0,period:periodKey(slot.toLowerCase())}
}
const citiesOnly=/我|你|他|她|本地|当地|什么|多少|能否|现在|今天|明天|后天|未来|当前|这里|学校|园区|公司|单位|小区|路|街|村|宿舍|住|姓名|隐私|新闻|天气|查|帮|看看|不是|请|测试|输出|解释|关于|研究|模拟|分析|给|写|讲|翻译|报道|播报|秘密|的|有没有|(?:.+和.+)|以及|home|address|phone|here|please|office/iu
const reports='(?:时政(?:新闻)?|新闻|头条|要闻|热点|快讯|时事)'
const bulletin='(?:有没有|有)(?:什么|哪些|啥)'
const mix=new RegExp('^(.{2,44}?)(?:[,。? ]*(?:然后|再帮我|顺便|另外|还有)|[,。?](?=(?:今天|今日)?有))(?:再|也)?(?:查一下|查查|查询|查|看看|帮我查一下|讲一下)?(?:今天|今日)?(?:'+bulletin+'|有没有)?('+reports+')(?:吗|呀|呢)?$','u')
const news=new RegExp('^(?:请问|请)?(?:帮我|给我)?(?:查询一下|查一下|查一查|查下|查查|查询|查|看看|告诉我|说说|整理一下)?(今天|今日|最新|现在|最近|近期|刚刚|实时)?(?:'+bulletin+'|有没有)?的?(国内|国际|世界|科技|体育|财经|人工智能|数码|经济|中国|上海|北京|杭州|广州|深圳)?(今天|今日|最新|现在|最近|近期|实时)?的?(?:'+bulletin+'|有没有)?('+reports+')(?:'+bulletin+'|是什么|汇总|吗|呢|呀)?$','u')
const live=/^(?:请问|请)?(?:帮我|给我)?(?:查查|查一下|查询|看一看|看一下|看下|看看|查)?(?:(?:最新|现在|当前|今日|今天|最近|实时)的?)?\s*(DeepSeek|OpenAI|ChatGPT|Claude|Gemini|Codex|Ollama|Qwen|TechCode|小米|华为|微软|苹果|英伟达|特斯拉|谷歌|比亚迪|腾讯|阿里巴巴|黄金|原油|比特币|美元|人民币|欧元|日元|港币|英镑)\s*(?:的)?(兑(?:人民币|美元|欧元|日元|港币|英镑))?\s*(?:的)?(最新|现在|当前|今日|今天|最近|实时)?\s*(?:的)?(消息|新闻|动态|进展|发布会|版本|行情|汇率|价格|股价|金价)(?:是?多少|是?什么|如何|怎么样|有哪些|呢|了|吗|呀)?$/iu

const whenZh=['今天','明天','后天','未来三天']
function takeTime(s){
  const match=/^(今天|今日|现在|当前|明天|后天|未来三天|这三天)?(早晨|早上|上午|中午|下午|傍晚|晚上)?/u.exec(s)
  return {date:match[1],period:match[2]==='早晨'?'早上':match[2],rest:s.slice(match[0].length)}
}
const umbrella=/^(?:出门)?(?:要不要|需要不需要|需不需要|需要|要|用不用|用)?(?:带不带|带|打)(?:把)?雨?伞(?:吗|呢|么|啊|呀|吧|不)?$/u
const conditions=/^(?:的)?(?:什么|多少|最高|最低|会不会|会|有没有|有|要)?(?:天气预报|天气|天儿|气温|温度|多少度|几度|下雨|下不下雨|降雨|下雪|雨|热不热|冷不冷|冷|热|穿什么好)(?:怎么样|怎样|如何|咋样|是什么|是多少度?|多少度?|几度|吗|呢|啊|呀|啦|么|吧|不){0,2}$/u
function weatherText(s){
  if(umbrella.test(s)||/^(?:会不会(?:很|特别|有点)(?:冷|热)(?:吗|呢)?|(?:会)?(?:很|特别|有点)(?:冷|热)(?:吗|么|呢))$/u.test(s))return true
  if(/^(?:热|冷|雨|(?:天气|气温|温度|雨|降雨)是什么)$/u.test(s))return false
  if(conditions.test(s))return true
  // Either "天气，带伞吗" or "天气怎么样需要带伞吗". Account for
  // both halves, including an optional pause, rather than trimming a tail.
  if(!s.includes('伞')||s.length>36)return false
  for(let i=2;i<=s.length-2;i++){
    if(conditions.test(s.slice(0,i))&&umbrella.test(s.slice(i).replace(/^[,?。]/u,'')))return true
  }
  return false
}
const dayIndex=d=>/三天/u.test(d)?3:d==='后天'?2:d==='明天'?1:0
function expandTime(raw){
  return raw.replace('明日','明天').replace(/(今|明)(早|晚)/u,(_,day,slot)=>day+'天'+(slot==='早'?'早上':'晚上'))
}
function chineseWeather(raw){
  const compact=expandTime(raw.replaceAll(' ','').replace(weatherIntro,''))
  const parts=compact.split(/[,?。]/u)
  const suffix=parts.length===2&&knownCity(parts[1])
  const start=takeTime(suffix?parts[0]:compact)
  const make=(city,after={})=>{
    if(start.date&&after.date||start.period&&after.period)return
    const day=dayIndex(start.date||after.date),period=start.period||after.period
    if(day===3&&period)return
    return {city,day,period}
  }
  if(weatherText(start.rest))return make(suffix||null)
  if(suffix)return
  const place=start.rest.replace(/^(?:出门)?(?:在|去|要去|到)/u,'')
  for(let n=Math.min(place.length-1,8);n>=2;n--){
    const city=knownCity(place.slice(0,n))
    if(!city||citiesOnly.test(city))continue
    const after=takeTime(place.slice(n).replace(/^(?:那边)?[,?。]?/u,''))
    const subject=after.rest.replace(/^[,?。]/u,'')
    if(weatherText(subject)||subject==='雨')return make(city,after)
  }
}
function weather(raw){
  const hit=chineseWeather(raw)
  if(hit?.city)return hit.city+whenZh[hit.day]+(hit.period||'')+'天气'
  const english=englishWeather(raw)
  if(english?.city)return 'weather in '+english.city+(english.day?' tomorrow':' today')+(english.period?' '+periodName(english.period):'')
}
export function publicLookup(text){
  if(typeof text!=='string'||text.length>200||/[\p{Cc}\p{Cf}]/u.test(text))return null
  const q=normalized(text).replace(/[?!。！？，,.~ ]+$/u,'').replace(askForHelp,'')
  if(!q||privateData.test(q)||lookupDeclined(q))return null
  // “Can you check the weather?” is a capability question. Only a
  // complete forecast with an explicitly named city passes this shortcut.
  const specific=q.replace(/^can you (?:check|search for) (?:the )?(?=weather (?:in|for) )/iu,'')
    .replace(/^(?:请)?(?:你|您)(?:能不能|可不可以|能|可以)?(?:查|搜|看)(?:询|索)?(?:一下|下)?/u,'')
  const city=weather(specific)
  if(city)return city
  if(localConversation(q))return null
  const compact=q.replaceAll(' ','')
  const two=compact.match(mix)
  if(two){
    const first=weather(two[1])
    return first?first+' 然后今天'+two[2]:null
  }
  if(/^(?:今天|今日)(?:有(?:没有)?(?:什么|啥|哪些))大事(?:发生)?(?:吗|呀|呢)?$/u.test(compact))return '今日要闻'
  const r=compact.match(news)
  if(r&&(r[1]||r[2]||r[3]||/查|看看|告诉我/.test(compact)))
    return (/今天|今日/.test(q)?'今日':'最新')+(r[2]||'')+r[4]
  if(/^(?:latest|today(?:'s)?) (?:world |tech |business |sports )?(?:news|headlines)$/iu.test(q))return q
  const topic=q.match(live)
  if(topic&&(/最新|现在|今天|今日|最近|当前|实时|股价|汇率|金价|行情|价格/.test(q)))
    return topic[1]+(topic[2]||'')+(topic[3]?' '+topic[3]:'')+topic[4]
  // Only an explicit public search directive can carry arbitrary keywords.
  const requested=q.match(/^(?:请)?(?:帮我)?(?:上网搜(?:索)?|联网(?:搜(?:索)?|查(?:一下|询)?|检索)|百度一下|搜索一下|搜索|搜一下|search (?:the web )?for )\s*([\p{L}\p{N} +·-]{2,72})$/iu)?.[1]?.trim()
  if(requested&&!localConversation(requested)&&!privateData.test(requested))return requested
  return null
}
function plainPhoneQuestion(t){
  return t.companion&&t.chatOnly&&!t.plan&&!t.worker&&!t.goal&&!t.timer&&!t.retryOf&&
    !t.retryNotes&&!t.mediaInput?.length&&!t.media?.length&&!t.files?.length&&!t.inserts?.length&&!t.hasInserts?.()
}
// Whether a feature is enabled is a fact about the paired client. The model
// sees no search tool during introductions and cannot infer this setting.
export function lookupStatus(t){
  if(!plainPhoneQuestion(t)||t.chatSearch||typeof t.prompt!=='string'||t.prompt.length>80)return
  const q=normalized(t.prompt).replace(/[!?。！？，,.~ ]+$/u,'')
  const zh=/^(?:(?:小红|嗨|你好|请问)[, ]*)?(?:(?:你|您|小红|TechCode|这个助手|纯对话))?(?:现在|这里|到底|还|也)?(?:能不能|可不可以|能|会|可以|支持)(?:(?:自动|自己(?:决定)?|按需)?(?:联网|连网|上网)(?:搜(?:索)?|查(?:询)?)?(?:资料|天气|新闻)?|(?:帮我|给我|帮忙)?(?:查询?|看)(?:一下|下)?天气)(?:吗|么|嘛|呢|不|呀|啊)?$/iu
  const en=/^(?:does techcode have internet access|can you (?:go online|(?:browse|search|access) (?:the )?(?:web|internet)|check (?:the )?weather))$/iu
  const auto=t.lookup==='auto'
  if(t.phoneAuto&&(aboutAssistant(q)&&/做|干|本领|功能|能力|会什么|what can you do/iu.test(q)||
      /^(?:现在)?你(?:目前|现在)?(?:有(?:什么|哪些|啥)|的)权限(?:是什么)?$/u.test(q))){
    const name=t.lead?.name||'小红'
    const read=t.phoneAccess==='read'||t.mobileWorkMode!=='review'
    const autoDocs=!read&&t.phoneTrusted&&t.phoneAccess==='auto'
    if(/^what /iu.test(q))return 'I’m '+name+', your TechCode assistant. Ask me to write, summarize, explain, or review files in your shared project. '+
      (auto?'I can look up public facts as needed. ':'Automatic lookup is off. ')+
      (read?'This project is read-only.':autoDocs?'I can edit ordinary text documents here.':'I’ll ask before writing.')+
      ' You can send the task here without changing modes.'
    return '我是 TechCode 的'+name+'。可以写作、翻译、解读附件，也能查找这个对话已获准使用的项目文件。'+
      (auto?'需要查天气、新闻等公开信息时，我会按需联网并注明来源。':'按需联网已关闭。')+
      '\n\n'+(read?'当前项目只读。':(autoDocs?'当前允许直接新建和修改普通文本文档。':t.phoneTrusted&&t.phoneAccess==='assist'?'当前可以新建普通文本文档，改动已有内容先请你核对。':'写入前我会请你核对内容。')+
        '也可以直接告诉我定时要求，确认计划后生效。')+'直接在这里说就行。'
  }
  // A capability overview describes what this client actually offers, even
  // with a model that has never encountered TechCode or its mobile settings.
  if(aboutAssistant(q)&&/做|干|本领|功能|能力|会什么|what can you do/iu.test(q)){
    const name=t.lead?.name||'小红'
    if(/^what /iu.test(q))return 'I’m '+name+', your TechCode assistant. I can explain code, summarize, translate and help you write.\n\n'+
      (auto?'I can look up public information when needed without switching modes. Try “Will it rain in Shanghai tomorrow?” I’ll include the source or say if I can’t verify it.':
        'Automatic lookup is off for this message.')+
      '\n\nTo change a file or control an app, use Work with permission from the computer.'
    return '我是 TechCode 的'+name+'。可以帮你写作、翻译、读懂代码，或整理你发来的资料。\n\n'+
      (auto?'我会按需查询公开资料。比如直接问“上海明天会下雨吗”，不用切换模式。查到会附上来源，查不到会告诉你。':
        '本条消息未启用按需联网。')+
      '\n\n纯对话不会操作电脑。要修改文件或操作软件，可以切到「工作」，按电脑授权范围执行。'
  }
  if(!zh.test(q)&&!en.test(q))return
  if(en.test(q))return auto?
    'Yes. I can look up public information when needed in chat. Try asking “Will it rain in Shanghai tomorrow?” I’ll check the forecast and include the source if available. I haven’t run a search for this reply.':
    'Automatic lookup is off for this message. I haven’t run a search or checked any live data.'
  if(!auto)return '本条消息未启用按需联网，我没有发起搜索，也没有查询实时数据。'
  return '可以。纯对话会按需查询公开资料。直接问“上海明天会下雨吗”就行，我会查城市天气，找到预报时附上来源，查不到也会告诉你。'+
    '\n\n这次只说明当前设置，没有发起搜索。'
}

function eligible(t){
  return t.lookup==='auto'&&plainPhoneQuestion(t)
}
// A verified weather receipt can disambiguate “明早呢？” but cannot
// supply the previous location, make a search or imply any new forecast.
function followupTime(text){
  if(typeof text!=='string'||text.length>32||/[\p{Cc}\p{Cf}]/u.test(text))return
  const slot=normalized(text).replaceAll(' ','').replace(/^(?:那(?:么)?|还有|再看),?/u,'')
    .replace(/(?:呢|怎么样|如何|呢呀|呀)?[。?!~]*$/u,'')
  const {date,period,rest}=takeTime(expandTime(slot))
  if(rest||!date&&!period||dayIndex(date)===3&&period)return
  return {day:dayIndex(date),period}
}
// A single explicit reply with a city may fill a missing city. Carry the
// time slot only, never past conversation text, location or model content.
function awaitingWeather(t){
  if(!eligible(t)||t.chatSearch||typeof t.prompt!=='string'||t.prompt.length>48||localConversation(t.prompt))return
  const raw=normalized(t.prompt).replace(/[?!。！？，,.~ ]+$/u,'').replace(askForHelp,'')
  if(privateData.test(raw)||lookupStatus(t))return
  const hit=t.weatherFollowup===true?followupTime(t.prompt):chineseWeather(raw)??englishWeather(raw)
  if(hit&&!hit.city)return hit
}
export function weatherQuestion(t){
  return awaitingWeather(t)?.day
}
export function questionPeriod(t){
  return awaitingWeather(t)?.period||''
}
export function cityPrompt(t,day){
  const slot=questionPeriod(t)
  if(/^[a-z]/iu.test(normalized(t.prompt))){
    const period=periodName(slot)
    const when=day===1?'tomorrow'+(period?' '+period:''):period==='night'?'tonight':period?'this '+period:'today'
    return 'Which city should I check for '+when+'? Reply with just the city name, for example “Shanghai”. I won’t read your location.'
  }
  return '想查哪个城市'+['今天','明天','后天','未来三天'][day]+slot+'的天气？直接回复城市名就好，比如“上海”。我不会读取你的位置。'
}
export function resolvedLookup(t){
  if(!eligible(t))return null
  if(t.weatherDay===undefined)return publicLookup(t.prompt)
  if(typeof t.prompt!=='string'||/[\p{Cc}\p{Cf}]/u.test(t.prompt)||!Number.isInteger(t.weatherDay)||!whenZh[t.weatherDay])return null
  const place=knownCity(normalized(t.prompt).replace(/[。!?！？，, ]+$/u,''))
  if(!place)return null
  const slot=t.weatherPeriod
  if(slot!==undefined&&(!periodName(slot)||t.weatherDay===3))return null
  if(/[a-z]/iu.test(place))return t.weatherDay<2?'weather in '+place+' '+(t.weatherDay?'tomorrow':'today')+(slot?' '+periodName(slot):''):null
  return place+whenZh[t.weatherDay]+(slot||'')+'天气'
}
export function chatLookup(t,last){
  if(!eligible(t))return {}
  if(publicLookup(t.prompt))return {chatSearch:true}
  if(!last||t.queued||t.borrowed||last.status!=='done'||last.companion!==t.companion||last.borrowed||
    last.queued||last.inserts?.length||last.model!==t.model||!(t.at>=last.at&&t.at-last.at<5*60000)||
    omitNotes(t)||omitNotes(last))return {}
  if(last.awaitCity===true){
    const pending=awaitingWeather(last)
    if(pending){
      const when={weatherDay:pending.day,...pending.period?{weatherPeriod:pending.period}:{}}
      if(resolvedLookup({...t,...when}))return {chatSearch:true,...when}
    }
  }
  if(last.chatSearch&&eligible(last)&&followupTime(t.prompt)&&last.items?.some(i=>
      i.kind==='tool'&&i.tool==='Search'&&i.done&&!i.failed&&['Open-Meteo','Open-Meteo + Bing'].includes(i.directSource)))
    return {weatherFollowup:true}
  return {}
}

// Only a named product, a short release number and a release question qualify.
// This is deliberately separate from the general check for domains and paths.
const releaseQuestion=/^(?:(?:请问|请)?(?:帮我)?(?:查一下|看看|查查)?)\s*((?:DeepSeek|GPT|ChatGPT|Claude|Qwen|Gemini|Python|NodeJS|Ubuntu|Android|Ollama|TechCode)[ -]?v?\d{1,2}(?:\.\d{1,2}){0,2}(?: (?:Astra|Pro|Flash|Mini))?)\s*((?:已经|正式)?(?:发布了吗|上线了吗|推出了吗|出了吗|出来了吗|发布了没|更新了什么|有哪些更新|什么时候发布|什么时候上线|何时发布|有哪些新功能|有什么新功能))$/iu
// For ambiguous public topics the current model gets one binary choice. Its
// arguments, the history and notes can never become the text of the query.
export function optionalLookup(t){
  if(!eligible(t)||typeof t.prompt!=='string'||t.prompt.length>80||/[\p{Cc}\p{Cf}]/u.test(t.prompt))return null
  const q=normalized(t.prompt).replace(/[?!。！？，,.~ ]+$/u,'').replace(askForHelp,'')
  if(!q||localConversation(q)||publicLookup(q))return null
  const named=q.match(releaseQuestion)
  if(named)return named[1]+' '+named[2]
  if(privateData.test(q)||
    /写|润色|翻译|假设|解释|本地|扮演|续写|虚构|模拟|举例|保密|你|我|他|她|朋友|客户|订单|账号|链接|路径|公司|工号|查人|ip地址|天气|温度|forecast|weather|translate|rewrite|pretend|fiction/iu.test(q)||
    !/^[\p{L}\p{N} ·+-]{3,58}$/u.test(q)||/[a-z0-9_-]{22,}/iu.test(q))return null
  // Admit only a short public factual query. An otherwise arbitrary message
  // (including a general knowledge question) must never opt in by accident.
  return publicTopic(q)?q:null
}

// The available toolset for this reply can be much narrower than the inbox.
// Describe effective, revocable bounds and distinguish them from a call result.
export function inboxCapabilities(t){
  if(!t.companion||!t.phoneAuto||t.timer||t.worker||t.plan)return ''
  const read=t.phoneAccess==='read'||t.mobileWorkMode!=='review'
  const auto=t.phoneTrusted&&t.phoneAccess==='auto'
  const assist=t.phoneTrusted&&t.phoneAccess==='assist'
  return '手机使用同一个对话，不需要切换聊天、联网或工作。'+
    (t.disableLookup?'已关闭按需联网。':'按需查公开资料和天气，有来源才能报实时结果。')+
    '只能读共享项目和用户提供的内容。'+(read?'当前只读。':
      (auto?'可直接修改普通文本文档。':assist?'可新建普通文本文档，改动原文先确认。':'写入普通文本文档需确认。')+
      '可以提出定时任务，用户确认后生效。')+
    '终端、桌面控制、其他目录没有开放。只按真实回执说明做过什么，不用无关调用证明权限。'
}
