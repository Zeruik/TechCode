// Pure chat makes a per-message routing decision on the computer. Never
// extrapolate a public query from history, a file, a draft or model output.
const privateData=/[\p{Cc}\p{Cf}\p{Cs}\\/@=<>#%:：]|\w+\.\w{2,}|\d(?:[(). -]*\d){6,}|密码|密钥|口令|验证码|配对码|身份证|手机号|银行卡|住址|家庭地址|我家|小区|门牌|用户名|账号|我叫|我的|我们|附近|这里|所在位置|当前位置|姓名|电话|邮件|邮箱|地址|项目|附件|文件|聊天|私密|隐私|个人|内部|保密|草稿|令牌|token|secret|api[ _-]?key|password|passwd|cookie|bearer|authorization|private[ _-]?key|localhost|\b(?:my|our|me|private|file|attachment|nearby|internal|confidential)\b/iu
const optOut=/(?:不(?:要|用|能|许|可|需(?:要)?)?|别|禁止|拒绝|关闭|关掉|无需|不能|跳过|不要再|不可|不允许|勿|不准|先别)\s*(?:使用|调用|去|再|进行)?\s*(?:网|联网|搜|检索|外发|访问|上网|查|浏览)|离线|只用本地|不出本机|\b(?:offline|don't|do not|without|never|no)\b/iu
const question=/^(?:请问|你好|小红|hi|hello|请|告诉我|那么|那|介绍一下|说说)*[，, ]*(?:你|您|小红|techcode|这个软件|这个助手|本软件)(?:到底|现在|都|还|可以|能|会|有|是|叫|支持|擅长|究竟|的|怎么|能不能|可不可以|什么)|^(?:what can you do|who are you|how can you help|can you (?:browse|search|check|access) (?:the )?(?:web|internet|weather))\b/iu
const normalized=s=>typeof s==='string'?s.normalize('NFKC').trim():''
const askForHelp=/^(?:小红[, ]*)?(?:您|你)(?:能不能|能|可以|可不可以|方便)?(?:帮我|给我)(?=查|搜|看看|上网|联网)/iu
export function localConversation(text){
  const q=normalized(text)
  return question.test(q)&&!askForHelp.test(q)||optOut.test(q)||/^(?:你好|您好|在吗|嗨|早上好|谢谢|hello|hi|hey)[!！。?？呀吗啊啦~ ]*$/iu.test(q)
}

// These match the whole request. A city is the only user-specified value
// passed to geocoding, never a coordinate, address or free-form paragraph.
const weatherZh=/^(?:请问|请)?(?:帮我|给我)?(?:查询一下|查一下|查一查|查下|查查|查询|查|看看|告诉我)?(今天|今日|现在|当前|明天|后天|未来三天|这三天)?([\p{Script=Han}]{2,6}?)(?:市)?的?(今天|今日|现在|当前|明天|后天|未来三天|这三天)?的?(?:什么|多少|最高|最低|会不会|会|有)?(?:天气预报|天气|气温|温度|多少度|几度|下雨|下不下雨|降雨|下雪)(?:怎么样|怎样|如何|是多少度?|多少度?|几度|吗|呢|啊|呀|吧){0,2}$/u
const weatherEn=/^(?:(?:what(?:'s| is) (?:the )?|how(?:'s| is) (?:the )?)?(?:weather|temperature|forecast) (?:in |for )?)([a-z][a-z -]{1,34}?)(?: (today|tomorrow))?$/iu
const citiesOnly=/我|你|他|她|本地|当地|什么|多少|能否|现在|今天|明天|后天|未来|当前|这里|学校|园区|公司|单位|小区|路|街|村|宿舍|住|姓名|隐私|新闻|天气|查|帮|看看|不是|请|测试|输出|解释|关于|研究|模拟|分析|给|写|讲|翻译|报道|播报|秘密|的|有没有|(?:.+和.+)|以及|home|address|phone|here|please|office/iu
const reports='(?:时政(?:新闻)?|新闻|头条|要闻|热点|快讯|时事)'
const mix=new RegExp('^(.{2,44}?)[,，。 ]*(?:然后|再帮我|顺便|另外)(?:再|也)?(?:查一下|查查|查询|查|看看|帮我查一下)?(?:今天|今日)(?:有(?:什么|哪些))?('+reports+')$','u')
const news=new RegExp('^(?:请问|请)?(?:帮我|给我)?(?:查询一下|查一下|查一查|查下|查查|查询|查|看看|告诉我|说说|整理一下)?(今天|今日|最新|现在|最近|近期|刚刚|实时)?(?:有(?:什么|哪些))?的?(国内|国际|世界|科技|体育|财经|人工智能|数码|经济|中国|上海|北京|杭州|广州|深圳)?(今天|今日|最新|现在|最近|近期|实时)?的?('+reports+')(?:有(?:什么|哪些)|是什么|汇总|吗|呢|呀)?$','u')
const live=/^(?:请问|请)?(?:帮我|给我)?(?:查查|查一下|查询|看看|查)?(?:最新|现在|当前|今日|今天|最近|实时)?\s*(DeepSeek|OpenAI|ChatGPT|Claude|Gemini|Codex|Ollama|Qwen|TechCode|小米|华为|微软|苹果|英伟达|特斯拉|谷歌|比亚迪|腾讯|阿里巴巴|黄金|原油|比特币|美元|人民币|欧元|日元|港币|英镑)\s*(?:的)?(兑(?:人民币|美元|欧元|日元|港币|英镑))?\s*(?:的)?(最新|现在|当前|今日|今天|最近|实时)?\s*(?:的)?(消息|新闻|动态|进展|发布会|版本|行情|汇率|价格|股价|金价)(?:是?多少|是?什么|如何|怎么样|有哪些|呢|了|吗|呀)?$/iu

function weather(raw){
  const m=raw.replaceAll(' ','').match(weatherZh)
  if(m&&!citiesOnly.test(m[2])&&!(m[1]&&m[3])){
    const when=m[1]||m[3]||'今天'
    return m[2]+(when.includes('三天')?'未来三天':/明天|后天/.test(when)?when:'今天')+'天气'
  }
  const en=raw.match(weatherEn)
  if(en&&!citiesOnly.test(en[1]))return 'weather in '+en[1].trim()+' '+(en[2]?.toLowerCase()||'today')
}
export function publicLookup(text){
  if(typeof text!=='string'||text.length>200||/[\p{Cc}\p{Cf}]/u.test(text))return null
  const q=normalized(text).replace(/[?!。！？，,.~ ]+$/u,'').replace(askForHelp,'')
  if(!q||privateData.test(q)||localConversation(q))return null
  const city=weather(q)
  if(city)return city
  const compact=q.replaceAll(' ','')
  const two=compact.match(mix)
  if(two){
    const first=weather(two[1])
    return first?first+' 然后今天'+two[2]:null
  }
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
function eligible(t){
  return t.companion&&t.chatOnly&&t.lookup==='auto'&&!t.plan&&!t.worker&&!t.goal&&!t.timer&&!t.retryOf&&
    !t.retryNotes&&!t.mediaInput?.length&&!t.media?.length&&!t.files?.length&&!t.inserts?.length&&!t.hasInserts?.()
}
export function chatLookup(t){
  return eligible(t)&&publicLookup(t.prompt)?{chatSearch:true}:{}
}

// For ambiguous public topics the current model gets one binary choice. Its
// arguments, the history and notes can never become the text of the query.
export function optionalLookup(t){
  if(!eligible(t)||typeof t.prompt!=='string'||t.prompt.length>80||/[\p{Cc}\p{Cf}]/u.test(t.prompt))return null
  const q=normalized(t.prompt).replace(/[?!。！？，,.~ ]+$/u,'').replace(askForHelp,'')
  if(!q||privateData.test(q)||localConversation(q)||publicLookup(q)||
    /写|润色|翻译|假设|解释|本地|扮演|续写|虚构|模拟|举例|保密|你|我|他|她|朋友|客户|订单|账号|链接|路径|公司|工号|查人|ip地址|天气|温度|forecast|weather|translate|rewrite|pretend|fiction/iu.test(q)||
    !/^[\p{L}\p{N} ·+-]{3,58}$/u.test(q)||/[a-z0-9_-]{22,}/iu.test(q))return null
  // Admit only a short public factual query. An otherwise arbitrary message
  // (including a general knowledge question) must never opt in by accident.
  const time=/今天|现在|近日|目前|今年|本月|此次|本届|最新|刚刚|近期|最近|下一次|下一届|什么时候|何时|还能|出了没|了吗|现任|\b(?:today|latest|current|still|upcoming|when)\b/iu
  const topic=/发布|赛事|比赛|赛程|冠军|比分|联赛|奖项|获奖|奥斯卡|上映|票价|开幕|闭幕|展会|奥运|世界杯|发射|航天|卫星|火箭|探测器|票房|通车|政策|版本|更新|上市|售价|涨价|价格|型号|机型|手机|处理器|显卡|系统支持|官方|总理|总统|首相|排行榜|(?:iPhone|iPad|MacBook|Android|Windows|Ubuntu|Python|NodeJS|Linux|OpenAI|Qwen|DeepSeek|Ollama|Gemini|Claude|ChatGPT|GoPro|SpaceX|Starship|Tesla|NASA|FIFA|NBA)|\b(?:price|release|score|version|tournament|winner|president|launch)\b/iu
  return time.test(q)&&topic.test(q)?q:null
}
