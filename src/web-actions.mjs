import {hasSecret} from './providers.mjs'
export function checkedUrl(text){
  let u
  try{u=new URL(text)}catch{throw Error('请输入完整网址。')}
  if(u.username||u.password||hasSecret(u.href)||u.href.length>4096||
    !(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('仅支持 HTTPS 网站和本机开发服务器。请勿在地址里填写凭据。')
  return u.href
}
// Serialized into a Chromium isolated world. No user- or model-supplied code.
export function webPage({op,ref,text,mark,at}){
  if(location.href!==at)throw Error('位置已变更')
  const visible=e=>e?.isConnected&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})
  if([...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code],#challenge-running,#cf-challenge-running,iframe[src*="captcha"],iframe[src*="challenges.cloudflare.com"],[id*="captcha"],[class*="captcha"]')].some(visible)){
    globalThis.tcRefs=null
    return {manual:true}
  }
  const safe=e=>!e.disabled&&!e.isContentEditable&&e.type!=='password'&&e.type!=='file'&&
    !/captcha|verify|验证|password|passwd|auth|otp|secret|token|one-time|cc-|信用卡|密码|口令|密钥/i.test([e.autocomplete,e.name,e.id,e.placeholder,e.getAttribute('aria-label')].join(' '))
  const label=e=>{
    const canRead=!e.matches('input,textarea')&&!e.querySelector('input,textarea,[contenteditable]')
    return (e.tagName+' '+(canRead&&e.innerText?.trim()||e.getAttribute('aria-label')||e.placeholder||e.name||e.type||'控件')).slice(0,100)
  }
  const sig=e=>[label(e),e.type,e.name,e.href,e.formAction,e.form?.action].join(' ')
  if(op==='read'){
    const list=[...document.querySelectorAll('a[href],button,[role=button],textarea,input')].filter(e=>visible(e)&&safe(e)).slice(0,120)
    globalThis.tcRefs={list,hash:list.map(sig),mark}
    const link=e=>e.href||(e.hasAttribute('formaction')?e.formAction:e.form?.action)
    const controls=list.map((e,i)=>({ref:i+1,label:label(e),link:link(e)?.slice(0,400)}))
    // Only visible text nodes. Exclude editable text, form contents, script and styles.
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
    let body='',node,remaining=18000
    while(body.length<9400&&(node=walker.nextNode())&&remaining--){
      const parent=node.parentElement,v=node.textContent?.trim()
      if(v&&visible(parent)&&!parent.closest('script,style,input,textarea,[contenteditable],select'))body+=v.slice(0,1800)+'\n'
    }
    return {title:document.title.slice(0,160),controls,body}
  }
  if(op==='scroll'){window.scrollBy(0,text==='up'?-innerHeight:innerHeight);return true}
  const state=globalThis.tcRefs,e=state?.list[ref-1]
  if(!state||state.mark!==mark||!visible(e)||!safe(e)||sig(e)!==state.hash[ref-1])throw Error('控件已改变')
  globalThis.tcRefs=null
  if(op==='click'){e.scrollIntoView({block:'center'});e.click();return true}
  if(op==='fill'&&!e.readOnly&&(e.tagName==='TEXTAREA'||e.tagName==='INPUT'&&['search','text','url'].includes(e.type))){
    e.scrollIntoView({block:'center'});e.focus()
    const proto=e.tagName==='INPUT'?HTMLInputElement.prototype:HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(proto,'value').set.call(e,text)
    e.dispatchEvent(new Event('input',{bubbles:true}))
    e.dispatchEvent(new Event('change',{bubbles:true}))
    return true
  }
  throw Error('操作不支持')
}
