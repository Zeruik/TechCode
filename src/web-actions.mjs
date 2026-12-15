import {hasSecret} from './providers.mjs'
// Preserve an explicitly quoted literal when a model changes only its spacing.
export function quotedFill(prompt,text){
  const compact=value=>value.replace(/\s/g,'')
  const matches=[...new Set([...String(prompt||'').matchAll(/[“"]([^”"\r\n]{1,1200})[”"]/gu)].map(m=>m[1]).filter(value=>compact(value)===compact(text)))]
  return matches.length===1?matches[0]:text
}
export function checkedUrl(text){
  let u
  try{u=new URL(text)}catch{throw Error('请输入完整网址。')}
  if(u.username||u.password||hasSecret(u.href)||u.href.length>4096||
    !(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('仅支持 HTTPS 网站和本机开发服务器。请勿在地址里填写凭据。')
  return u.href
}
// Serialized into a Chromium isolated world. No user- or model-supplied code.
// The visible pointer is built with DOM calls only (no innerHTML or <style>), so
// strict Trusted Types or CSP policies on the visited page cannot block it.
export async function webPage({op,ref,text,mark,at,keyboard,prepare}){
  if(location.href!==at)throw Error('位置已变更')
  const visible=e=>e?.isConnected&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})
  if([...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code],#challenge-running,#cf-challenge-running,iframe[src*="captcha"],iframe[src*="challenges.cloudflare.com"],[id*="captcha"],[class*="captcha"]')].some(visible)){
    globalThis.tcRefs=null
    return {manual:true}
  }
  const safe=e=>!e.disabled&&!e.matches(':disabled')&&!e.closest('[inert],[aria-disabled=true]')&&!e.isContentEditable&&e.type!=='password'&&e.type!=='file'&&
    !/captcha|verify|验证|password|passwd|auth|otp|secret|token|one-time|cc-|信用卡|密码|口令|密钥/i.test([e.autocomplete,e.name,e.id,e.placeholder,e.getAttribute('aria-label')].join(' '))
  const label=e=>{
    const canRead=!e.matches('input,textarea')&&!e.querySelector('input,textarea,[contenteditable]')
    return (e.tagName+' '+(canRead&&e.innerText?.trim()||e.getAttribute('aria-label')||e.placeholder||e.name||e.type||'控件')).slice(0,100)
  }
  const sig=e=>[label(e),e.id,e.type,e.name,e.href,e.autocomplete,e.readOnly,e.formAction,e.form?.action,e.form?.method,e.form?.target].join(' ')
  // A visible pointer makes browser automation legible: show the target, move the
  // cursor there, and play a click ripple. Purely cosmetic; never blocks errors.
  const overlay=async(e,ripple)=>{
    try{
      const root=document.documentElement,calm=matchMedia('(prefers-reduced-motion:reduce)').matches
      let cur=globalThis.tcPointer
      if(!cur||!cur.isConnected){
        cur=document.createElement('span')
        cur.style.cssText='position:fixed!important;left:0!important;top:0!important;width:22px!important;height:22px!important;margin:0!important;padding:0!important;border:0!important;background:none!important;z-index:2147483647!important;pointer-events:none!important;will-change:transform;transition:transform 180ms cubic-bezier(.2,.75,.3,1);filter:drop-shadow(0 0 1px #fff) drop-shadow(0 1px 2px rgba(0,0,0,.45))'
        const arrow=document.createElement('i')
        arrow.style.cssText='display:block!important;width:22px!important;height:22px!important;background:#dc143c!important;clip-path:polygon(0 0,19px 9px,9px 12px,7px 21px)'
        const badge=document.createElement('b')
        badge.textContent='T'
        badge.style.cssText='display:block!important;position:absolute!important;left:10px!important;top:12px!important;width:13px!important;height:13px!important;border-radius:50%!important;background:#dc143c!important;border:1px solid #fff!important;color:#fff!important;font:700 9px/13px system-ui!important;text-align:center!important'
        cur.appendChild(arrow);cur.appendChild(badge);root.appendChild(cur)
        globalThis.tcPointer=cur
      }
      const r=e?.getBoundingClientRect?e.getBoundingClientRect():null
      const x=r?r.left+r.width/2:innerWidth/2,y=r?r.top+r.height/2:innerHeight/2
      cur.style.transitionDuration=calm?'0ms':'180ms'
      cur.style.transform='translate('+(x-2)+'px,'+(y-2)+'px)'
      if(r){
        const frame=document.createElement('span')
        frame.style.cssText='position:fixed!important;pointer-events:none!important;z-index:2147483646!important;border:2px solid #dc143c!important;border-radius:6px!important;background:rgba(220,20,60,.08)!important;opacity:1;transition:opacity .3s;left:'+r.left+'px!important;top:'+r.top+'px!important;width:'+r.width+'px!important;height:'+r.height+'px!important'
        root.appendChild(frame)
        setTimeout(()=>{frame.style.opacity='0';setTimeout(()=>frame.remove(),320)},520)
      }
      if(!calm)await new Promise(done=>setTimeout(done,180))
      if(ripple){
        const ring=document.createElement('span')
        ring.style.cssText='position:fixed!important;pointer-events:none!important;z-index:2147483646!important;left:'+(x-16)+'px!important;top:'+(y-16)+'px!important;width:32px!important;height:32px!important;border-radius:50%!important;border:2px solid #dc143c!important;background:rgba(220,20,60,.12)!important'
        root.appendChild(ring)
        if(ring.animate)ring.animate([{transform:'scale(.35)',opacity:.95},{transform:'scale(1.7)',opacity:0}],{duration:430,easing:'ease-out'})
        setTimeout(()=>ring.remove(),470)
      }
    }catch{}
  }
  const controlsNow=()=>[...document.querySelectorAll('a[href],button,[role=button],textarea,input')].filter(e=>visible(e)&&safe(e)).slice(0,120)
  if(op==='read'){
    const list=controlsNow()
    // Only keep an interaction counter. Never snapshot a field's value or
    // any keystrokes. Real page input invalidates older element references.
    if(globalThis.tcInteraction===undefined){
      globalThis.tcInteraction=0
      const changed=event=>{if(event.isTrusted)globalThis.tcInteraction++}
      for(const name of ['pointerdown','keydown','beforeinput','input','change','compositionstart'])
        window.addEventListener(name,changed,{capture:true,passive:true})
    }
    globalThis.tcRefs={list,hash:list.map(sig),mark,interaction:globalThis.tcInteraction}
    const link=e=>e.href||(e.hasAttribute('formaction')?e.formAction:e.form?.action)
    const controls=list.map((e,i)=>({ref:i+1,label:label(e),link:link(e)?.slice(0,400),navigation:e.tagName==='A'&&!!e.href}))
    // Only visible text nodes. Exclude editable text, form contents, script and styles.
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
    let body='',node,remaining=18000
    while(body.length<9400&&(node=walker.nextNode())&&remaining--){
      const parent=node.parentElement,v=node.textContent?.trim()
      if(v&&visible(parent)&&!parent.closest('script,style,input,textarea,[contenteditable],select'))body+=v.slice(0,1800)+'\n'
    }
    return {title:document.title.slice(0,160),controls,body}
  }
  if(op==='scroll'){
    if(prepare){await overlay(null,false);return {ready:true}}
    window.scrollBy(0,text==='up'?-innerHeight:innerHeight);return true
  }
  const state=globalThis.tcRefs,e=state?.list[ref-1]
  if(!state||state.interaction!==globalThis.tcInteraction||state.mark!==mark||!visible(e)||!safe(e)||sig(e)!==state.hash[ref-1])throw Error('控件已改变')
  const fillable=()=>!e.readOnly&&(e.tagName==='TEXTAREA'||e.tagName==='INPUT'&&['search','text','url'].includes(e.type))
  if(prepare){
    if(op==='fill'&&!fillable())throw Error('不可填写')
    e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
    await overlay(e,op==='click')
    return {ready:true}
  }
  globalThis.tcRefs=null
  function point(){
    if(location.href!==at||!visible(e)||!safe(e)||sig(e)!==state.hash[ref-1])throw Error('控件已改变')
    const r=e.getBoundingClientRect()
    const x=Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2)
    const y=Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2)
    if(!e.contains(document.elementFromPoint(x,y)))throw Error('控件被遮挡')
    return {x,y}
  }
  if(op==='click'){
    const {x,y}=point()
    globalThis.tcClickReceipt=new Promise(resolve=>{
      const finish=ok=>{clearTimeout(timer);window.removeEventListener('click',received,true);resolve(ok)}
      const received=event=>{if(event.isTrusted)finish(e.contains(event.target))}
      const timer=setTimeout(()=>finish(false),1500)
      window.addEventListener('click',received,true)
    })
    const keyTarget=keyboard&&(e.tagName==='BUTTON'||e.tagName==='A'&&e.hasAttribute('href')||e.tagName==='INPUT'&&['button','submit'].includes(e.type))
    if(keyTarget){
      e.focus({preventScroll:true})
      if(document.activeElement!==e)throw Error('输入焦点已改变')
      point()
    }
    return {point:{x,y},keyboard:!!keyTarget}
  }
  if(op==='fill'&&fillable()){
    point()
    e.focus({preventScroll:true})
    if(document.activeElement!==e||!fillable())throw Error('输入焦点已改变')
    point()
    const proto=e.tagName==='INPUT'?HTMLInputElement.prototype:HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(proto,'value').set.call(e,text)
    e.dispatchEvent(new Event('input',{bubbles:true}))
    e.dispatchEvent(new Event('change',{bubbles:true}))
    await new Promise(resolve=>setTimeout(resolve,32))
    if(location.href!==at||!visible(e)||!safe(e)||e.value!==text)throw Error('填写结果与请求不一致')
    const updated=controlsNow()
    const same=state.interaction===globalThis.tcInteraction&&updated.length===state.list.length&&updated.every((node,i)=>node===state.list[i]&&sig(node)===state.hash[i])
    if(same)globalThis.tcRefs=state
    return {verified:true,sameControls:same}
  }
  throw Error('操作不支持')
}
