import {browserUrl,searchChallenge} from './browser.search.mjs'

export function webOrigin(url){
  try{return new URL(browserUrl(new URL(url).origin+'/')).origin}catch{return ''}
}
export function googleAuth(url){
  try{
    const u=new URL(url)
    return u.protocol==='https:'&&(/^(accounts|signin)\.google\.(com|cn|com\.hk)\.?$/i.test(u.hostname)||
      u.hostname==='oauth2.googleapis.com'||u.hostname==='www.google.com'&&/^\/accounts\b/i.test(u.pathname))
  }catch{return false}
}
export const googleChoice=text=>/(?:sign\s?in|log\s?in|continue|使用|登录|登入|繼續|继续|注册|連携).{0,24}(?:google|谷歌)|(?:google|谷歌).{0,24}(?:sign\s?in|log\s?in|登录|登入|繼續|继续|注册|連携)/i.test(text)
const identityHost=/^(?:accounts?|login|signin|oauth2?|auth|sso|identity|passport)\./i
const route=/(?:^|[/#.?!&])(?:auth(?:enticate|orize|entication)?|oauth2?|oidc|saml2?|sso|consent|login|log[-_]?in|sign[-_]?(?:in|up|out)|logout|callback|verify|verification|captcha|challenge|password|reset-password|two-factor|2fa|mfa|otp|magic[-_]?link)(?:\b|_)/i
const params=/(?:[?&#;])(?:[\w-]*(?:token|secret|credential|password|signature|session|api[-_]?key|nonce|auth|saml)[\w-]*|code|ticket|state|key|sig|sid|client_id|redirect_uri|response_type|login_hint|email|relaystate|jwt|pwd|passwd|x-amz-[\w-]+)(?:=|:)/i
function decode(s){
  for(let n=0;n<5&&/%[a-f0-9]{2}/i.test(s);n++)s=decodeURIComponent(s)
  return s.normalize('NFKC')
}
// This predicate protects agent reads, resume, history and bookmarks. A website
// can still receive its own callback. It is never offered to an external app.
export function privatePage(url){
  if(!url||url==='about:blank')return false
  try{
    const u=new URL(browserUrl(url)),text=decode(u.pathname+u.search+u.hash)
    return googleAuth(url)||identityHost.test(u.hostname)||searchChallenge(url)||route.test(text)||params.test(text)
  }catch{return true}
}
const secretText=/[\w.+-]+@[\w-]+\.|(?:sk-|key_|xai-|github_pat_|gh[pousr]_|eyJ)[\w-]{12,}|\b[a-z\d_-]{48,}\b/i
export function libraryUrl(url){
  if(!url||url==='about:blank'||url.length>2048||privatePage(url))return ''
  try{
    const u=new URL(browserUrl(url))
    for(const k of Array.from(u.searchParams.keys()))if(/^(utm_.+|fbclid|gclid|msclkid)$/i.test(k))u.searchParams.delete(k)
    if(secretText.test(decode(u.href)))return ''
    return u.href
  }catch{return ''}
}
export function libraryTitle(title,url){
  const t=String(title||'').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim()
  return t&&!secretText.test(t)&&!params.test(t)?t.slice(0,160):new URL(url).host
}
// Only the displayed relying-party origin is handed off. No Google auth
// query, redirect_uri, state or login token crosses between browsers.
export const canvaRegion=site=>site==='https://www.canva.cn'||site==='https://canva.cn'?'cn':
  site==='https://www.canva.com'||site==='https://canva.com'?'global':''
export function externalLogin(site){
  if(!site||site!==webOrigin(site)||!site.startsWith('https://')||googleAuth(site))return ''
  return site+(/^https:\/\/(?:www\.)?canva\.(com|cn)$/.test(site)?'/login/':'/')
}
// Some HTTPS portals still publish plain-HTTP links. Only upgrade ordinary
// navigation: no credentials, custom ports, authentication paths or form POST.
export function secureLink(url){
  try{
    const u=new URL(url)
    if(u.protocol!=='http:'||u.username||u.password||u.port||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname))return url
    u.protocol='https:'
    return !privatePage(u.href)&&browserUrl(u.href)?u.href:url
  }catch{return url}
}
export function popupRoute({url,frameName,features,postBody,disposition},source){
  if(!webOrigin(source))return 'deny'
  if(googleAuth(url))return 'google'
  if(!url||url==='about:blank')return 'popup'
  try{
    const u=new URL(url)
    if(!['http:','https:'].includes(u.protocol)||!webOrigin(url)||u.username||u.password||
      u.protocol!=='https:'&&u.origin!==webOrigin(source))return 'deny'
    if(privatePage(url)||postBody||features||frameName&&frameName!=='_blank'||disposition==='new-window')return 'popup'
    return 'tab'
  }catch{return 'deny'}
}
