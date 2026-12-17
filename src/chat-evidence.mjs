import {lookupDeclined,publicLookup,resolvedLookup} from './chat-lookup.mjs'
import {omitNotes} from './turn-privacy.mjs'

// A prior observation is useful evidence, never authority to refresh a query.
// Check a narrow question and a completed, first-party receipt. No model text
// or headline can supply a location, a time or a new search term.
export function earlierWeather(c){
  if(!c.companion||!c.chatOnly||c.lookup!=='auto'||c.chatSearch||c.mediaInput?.length||c.files?.length||
    c.media?.length||c.plan||c.worker||c.timer||c.goal||c.retryOf||c.retryNotes||c.hasInserts?.()||
    typeof c.prompt!=='string'||c.prompt.length>64||!lookupDeclined(c.prompt)||omitNotes(c))return
  const match=c.prompt.normalize('NFKC').trim().match(/^(?:请)?(?:不要|别|不用|不|禁止)(?:联网|上网|搜索|查网)[,。 ]*(.{2,23}?)(?:能直接知道吗|可以直接知道吗|能知道吗|知道吗|能告诉我吗)?[?。! ]*$/u)
  if(!match)return
  const city=publicLookup(match[1])?.match(/^([\p{Script=Han}]{2,9})今天天气$/u)?.[1]
  if(!city)return
  for(const t of (c.turns||[]).slice(-12).reverse()){
    if(t.companion!==c.companion||t.model!==c.model||t.status!=='done'||t.borrowed||omitNotes(t)||
      !t.chatSearch||!t.chatOnly||!resolvedLookup(t)?.startsWith(city+'今天天气'))continue
    const receipt=t.items?.find(i=>i.kind==='tool'&&i.tool==='Search'&&i.done&&!i.failed&&
      ['Open-Meteo','Open-Meteo + Bing'].includes(i.directSource))
    if(!receipt?.text?.startsWith('天气模型数据 [Open-Meteo](https://open-meteo.com/)'))continue
    const first=receipt.text.split('\n',2)[1]||''
    const stamp=first.match(/^(.+) 当地时间 (\d{4}-\d{2}-\d{2} \d{2}:\d{2})，当前/u)
    if(!stamp||stamp[1].split(' ').at(-1).replace(/市$/u,'')!==city.replace(/市$/u,''))continue
    return '本次没有联网，无法确认'+city+'此刻的天气。前面通过 Open-Meteo 查到的数据对应'+city+'当地时间 '+stamp[2]+'，可以回看当时的气温和预报日期。'
  }
}

const releaseSites={python:'python.org',nodejs:'nodejs.org',ubuntu:'ubuntu.com',android:'developer.android.com',
  windows:'learn.microsoft.com',linux:'kernel.org',ollama:'ollama.com',techcode:'zeruik.top'}
export function releaseDomain(q){
  const hit=q.match(/^(?:请问|请|帮我)?\s*(?:查询|查一下|查查|看看)?\s*([a-z]+)\s*的?(?:当前|现在|目前)?(?:最新|当前|目前|现在)\s*的?(?:稳定|正式|发布)?版(?:本)?(?:号)?(?:是?多少|是?什么|是哪(?:一个|个)|是几|呢|了)?$/iu)||
    q.match(/^(?:what(?:'s| is) (?:the )?)?(?:latest|current) (?:stable )?([a-z]+) (?:version|release)$/iu)
  const product=hit?.[1].toLowerCase()
  return product&&Object.hasOwn(releaseSites,product)?releaseSites[product]:null
}

// Read only the already permitted Bing response, never follow a search link.
// A version anywhere in a snippet (e.g. an old tutorial) is insufficient.
export function releaseSummary(domain,rows,now){
  const links=[],versions=new Set()
  for(const {title,snippet,url} of rows){
    const u=new URL(url)
    if(![domain,'www.'+domain].includes(u.hostname)||u.search||u.hash||/[()[\]\\]/u.test(url))continue
    links.push(url)
    for(const line of [title,snippet]){
      const marker=/(?:latest (?:stable )?(?:[a-z]+ )?(?:release|version)|最新(?:稳定|正式)?版(?:本)?)[ :\-–]*(?:[a-z]+ )?v?(\d{1,3}\.\d{1,3}(?:\.\d{1,3})?)(?![.\w+-]|\s*(?:preview|rc|alpha|beta|预览|测试))/giu
      for(const m of line.matchAll(marker))versions.add(m[1])
    }
  }
  const msg=versions.size===1?'Bing 返回的官方页面摘要标注的版本为 '+[...versions][0]+'。搜索索引可能有延迟，安装前请核对官网。':
    '未能核实当前的稳定版本。搜索结果中没有明确、一致的官方版本信息。'
  return {summary:msg,source:'Bing 网页检索 · '+new Date(now).toLocaleString('sv-SE')+
    links.slice(0,3).map((url,i)=>'\n['+(i+1)+'] '+url).join('')}
}

// A previous reply's numeric footnotes address that reply's source list.
// Preserve the original transcript. Keep the list in follow-up context only
// when the user explicitly asks about the sources.
export function priorChatText(t,prompt){
  const items=(t.items||[]).filter(i=>i.kind==='text')
  if(!t.chatOnly||!t.chatSearch||/来源|引用|链接|网址|出处|参考资料|第.{1,3}(?:个|条)(?:网页|新闻|结果)|\[\d{1,2}\]|\b(?:links?|sources?|citations?|references?)\b/iu.test(prompt))return items
  return items.map(i=>{
    if(typeof i.content!=='string')return i
    const start=i.content.lastIndexOf('\n\nBing ')
    if(start<0||!/^Bing (?:网页|新闻)检索 · \d{4}-\d\d-\d\d[^\n]*\n\[1\] /u.test(i.content.slice(start+2)))return i
    const content=i.content.slice(0,start).replace(/ ?(?:\[[1-4]\])+(?!\()/gu,'')
    return {...i,content:'上次查询的摘要，来源和编号仅对应原消息。\n'+content}
  })
}
