import {checkedUrl} from './web-actions.mjs'

export const engines=[
  {id:'bing',name:'必应',url:'https://www.bing.com/search',param:'q'},
  {id:'baidu',name:'百度',url:'https://www.baidu.com/s',param:'wd'},
  {id:'google',name:'Google',url:'https://www.google.com/search',param:'q'},
  {id:'duck',name:'DuckDuckGo',url:'https://duckduckgo.com/',param:'q'}
]
export const engineFor=id=>engines.find(e=>e.id===id)||engines[0]

// Detect known verification redirects without inspecting a user's search or
// page contents. Never repeat a query or switch providers automatically.
export function searchChallenge(url){
  return /^https:\/\/(?:www\.google\.(?:com|com\.hk)\/sorry\/|(?:cn|www)\.bing\.com\/(?:turing|challenge)\/|wappass\.baidu\.com\/(?:static\/)?(?:captcha|verify)|bioc-static\.cdn\.bcebos\.com\/)/i.test(url||'')
}

// Inspect escaped text too, without rewriting the user's URL or search terms.
function inspect(value){
  if(typeof value!=='string'||!value.trim()||value.length>4096)throw Error('请输入有效的网址或关键词。')
  let text=value.normalize('NFKC')
  for(let i=0;i<4&&text.includes('%');i++){
    try{text=text.replace(/(?:%[0-9a-f]{2})+/gi,decodeURIComponent).normalize('NFKC')}
    catch{throw Error('请检查网址编码。')}
  }
  if(/%[0-9a-f]{2}|[\x00-\x1f\x7f\\\u200b-\u200f\u202a-\u202e]/i.test(text)||
    /(?:^|[^\w])[a-z]:\/|file:\/|(?:^|[\s=])(?:~|\.{1,2})\/|\/(?:Users|home)\/[^/]+\//i.test(text)||
    /sk-[\w-]{12,}|gh[pousr]_|github_pat_|\b(?:key_|AIza|AKIA|ASIA|xox[baprs]-)[\w-]{12,}|\beyJ[\w-]+\.[\w-]+\.|\bbearer[+\s]+[\w.-]{6,}|-----BEGIN [^-]*PRIVATE KEY/i.test(text)||
    /(?:password|passwd|secret|token|authorization|api[-_ ]?key|[?&]key|密码|密钥)["'\s]*[:=]/i.test(text))
    throw Error('内容可能包含本机路径或凭据，已阻止发送。')
  return text.trim()
}
// Recover a missing tool argument only from one complete address in this user request.
export function requestedBrowserUrl(value,prompt){
  if(value!==undefined&&value!==null&&value!=='')return value
  const matches=String(prompt||'').match(/https?:\/\/[^\s<>"`，。；、！？（）【】]+/giu)||[]
  if(matches.length!==1)throw Error('打开网页需要 url 参数。请从用户当前请求中选择完整网址，再调用 Browser。')
  return matches[0]
}
// Only collapse retries for a single, unambiguous user-supplied source.
// Distinct roles, explicit duplicates and ordinary programmatic tab creation
// still get independent tab identities even when URLs coincide.
export function singleBrowserSource(prompt,url){
  const multiple=/(?:[2-9两二三四五六七八九十多]|1\d|另|再|不同|分别)[个一的独立临时浏览器新开\s]{0,12}(?:标签|页签|浏览页|页面|窗口)|(?:two|three|four|multiple|another|separate|[2-9]|1\d)\s+(?:(?:temporary|browser|separate)\s+){0,3}(?:tabs?|windows?|pages?)\b/iu
  if(!prompt||multiple.test(prompt))return false
  try{return browserUrl(requestedBrowserUrl(undefined,prompt))===url}catch{return false}
}
export function browserUrl(value){
  if(typeof value==='string'&&/^\s*(?:file:|[a-z]:[\\/]|\\\\|\/(?!\/))/i.test(value))
    throw Error('浏览器不能读取本地文件。请使用本轮附件已提取的文字或授权的本地文件工具，不要重复打开网页。')
  inspect(value)
  if(!/^https?:\/\/[^/]/i.test(value))throw Error('请输入完整的 HTTPS 网址或本机开发地址。')
  return checkedUrl(value)
}

export function addressUrl(input,engine){
  const decoded=inspect(input),text=input.trim()
  if(/^https?:\/\//i.test(text))return browserUrl(text)
  if(/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(text))return browserUrl('http://'+text)
  if(/(?:^|\s)[^\s/]+\.(?:env|pem|key|txt|log|json|docx?|xlsx?|pptx?|pdf|exe|zip|sqlite|db)(?:[\s/?#]|$)/i.test(decoded))
    throw Error('请在项目中打开本机文件，或输入完整网址。')
  if(/^[\p{L}\d-]+(?:\.[\p{L}\d-]+)+(?::\d+)?(?:[/?#]|$)/u.test(text))return browserUrl('https://'+text)
  // Never send invalid URLs, paths, credentials or opaque IDs as fallback searches.
  if(/^(?!(?:site|intitle|inurl|filetype):)[a-z][\w+.-]*:|\S+@\S+|(?:^|[\s"'])\/|^\.|^\S+\/|\S+\/\S+\.\w+|[a-z\d_-]{32,}/i.test(decoded))
    throw Error('请检查网址，或只输入要搜索的关键词。')
  const e=engineFor(engine),u=new URL(e.url)
  u.searchParams.set(e.param,text)
  return checkedUrl(u.href)
}
