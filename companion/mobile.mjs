import {endpoint} from './channel.mjs'
import jsQR from 'jsqr'

const el=q=>document.querySelector(q)
const main=el('main'),status=el('#status'),error=el('#error'),footer=el('footer'),draft=el('textarea')
const nav=el('nav'),actions=el('#actions'),approval=el('#approval')
const node=(tag,text,cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
function btn(text,fn,cls=''){const x=node('button',text,cls);x.onclick=fn;return x}
// Small text-only subset for assistant replies. File previews, approval diffs
// and user messages stay literal. Never interpret HTML, fetch images or follow URLs.
function replyText(value){
  const out=node('pre','','answer')
  let fence=false
  for(const [i,line] of value.split('\n').entries()){
    if(i)out.append('\n')
    if(/^\s*```/.test(line)){fence=!fence;out.append(line);continue}
    if(fence){out.append(line);continue}
    const header=/^#{1,6}\s+(.+)$/.exec(line)
    const text=header?header[1]:line
    const target=header?node('b','','heading'):out
    let start=0
    for(const m of text.matchAll(/`([^`]+)`|\*\*([^*]+)\*\*/g)){
      target.append(text.slice(start,m.index),node(m[1]?'code':'b',m[1]||m[2]))
      start=m.index+m[0].length
    }
    target.append(text.slice(start))
    if(header)out.append(target)
  }
  return out
}
const effortName=value=>({auto:'默认',none:'关闭',enabled:'开启',minimal:'最小',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最高',ultra:'超高'})[value]||value
function available(data){
  if(!Array.isArray(data.providers))return []
  return data.providers.filter(p=>p?.id&&Array.isArray(p.models)).map(p=>({
    ...p,models:p.models.filter(m=>m?.id&&Array.isArray(m.levels)&&m.levels.length)
  })).filter(p=>p.models.length)
}
function describe(providers,selection){
  if(!selection)return null
  const provider=providers.find(p=>p.id===selection.provider)
  const model=provider?.models.find(m=>m.id===selection.model)
  if(!model?.levels.includes(selection.effort))return null
  return {provider:provider.name||provider.id,model:model.name||model.id,level:'思考 · '+effortName(selection.effort),cloud:provider.id!=='local'}
}
function setStatus(text,tone=''){status.textContent=text;status.dataset.tone=tone}
const uuid=()=>{
  if(crypto.randomUUID)return crypto.randomUUID()
  const b=crypto.getRandomValues(new Uint8Array(16))
  b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128
  return Array.from(b,(n,i)=>([4,6,8,10].includes(i)?'-':'')+n.toString(16).padStart(2,'0')).join('')
}
function adaptViewport(){
  // Safari can pan the layout viewport independently of the software keyboard.
  const v=window.visualViewport
  if(!v||v.scale!==1)return
  const wasBottom=atBottom()
  document.body.style.height=v.height+'px'
  document.body.style.top=v.offsetTop+'px'
  if(wasBottom)main.scrollTop=main.scrollHeight
}
const atBottom=()=>main.scrollHeight-main.scrollTop-main.clientHeight<88
window.visualViewport?.addEventListener('resize',adaptViewport)
window.visualViewport?.addEventListener('scroll',adaptViewport)
adaptViewport()
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close()
let installPrompt
const install=el('#install')
install.hidden=!!navigator.standalone||matchMedia('(display-mode: standalone)').matches
if(/Android/i.test(navigator.userAgent))el('#platforms').prepend(el('#android'))
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e})
window.addEventListener('appinstalled',()=>{installPrompt=null;install.hidden=true;el('#installGuide').close()})
install.onclick=async()=>{
  if(installPrompt){
    const prompt=installPrompt;installPrompt=null
    try{await prompt.prompt();return}catch{}
  }
  el('#installGuide').showModal()
}

let started=false
const photo=el('#photo'),choose=el('#choose'),pairLink=el('#pairLink'),pairDialog=el('#pairDialog')
function pair(url){
  if(started)return
  error.textContent=''
  // Don't navigate, redirect or persist the QR ticket. It must be from the
  // current relay and contain exactly the fields minted by CompanionHost.
  const prefix=location.origin+'/#'
  const match=url.startsWith(prefix)&&/^phone\.([a-f0-9]{64})\.(\d{13})\.([\w-]{86})\.([a-f0-9]{64})$/.exec(url.slice(prefix.length))
  if(!match){error.textContent='请使用这台电脑为当前站点生成的完整配对码。';return}
  const [,room,end,sig,pub]=match
  if(Number(end)<Date.now()||Number(end)>Date.now()+9*3600000){
    error.textContent='配对码无效或已过期。请核对手机时间并重新扫码。';return
  }
  let channel
  try{channel=endpoint().connect(pub,room,'phone')}catch{
    error.textContent='无法验证配对码，请在电脑上重新生成。';return
  }
  started=true
  start({channel,room,end,sig})
}
el('#paste').onclick=()=>{pairDialog.showModal();pairLink.focus()}
pairDialog.onclose=()=>{pairLink.value=''}
el('#pairConfirm').onclick=()=>{
  const url=pairLink.value.trim()
  pairLink.value='';pairDialog.close();pair(url)
}
pairLink.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)el('#pairConfirm').click()}
choose.onclick=()=>photo.click()
photo.onchange=async()=>{
  const file=photo.files[0]
  photo.value=''
  if(!file||started)return
  if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>12*1024*1024){
    error.textContent='请选取 12 MB 内的 PNG、JPEG 或 WebP 图片。';return
  }
  error.textContent=''
  choose.disabled=el('#paste').disabled=true
  const label=el('#choose span'),original=label.textContent
  label.textContent='正在手机上识别…'
  let image
  try{
    image=await createImageBitmap(file)
    const canvas=document.createElement('canvas')
    const factor=Math.min(1,1600/Math.max(image.width,image.height))
    const w=canvas.width=Math.round(image.width*factor),h=canvas.height=Math.round(image.height*factor)
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h)
    const result=jsQR(ctx.getImageData(0,0,w,h).data,w,h)
    canvas.width=canvas.height=0
    if(result)pair(result.data)
    else error.textContent='未识别到二维码，请让配对码占满画面并保持清晰。'
  }catch{error.textContent='无法读取图片，请改用系统相机扫码或粘贴链接。'}
  finally{image?.close();choose.disabled=el('#paste').disabled=false;label.textContent=original}
}
function fromLocation(){
  if(!location.hash)return
  const url=location.href
  history.replaceState(history.state,'','/')
  if(started){
    error.textContent='已有一个临时连接。请先断开当前接力后再扫码。'
    return
  }
  pairDialog.close();el('#installGuide').close()
  pair(url)
}
window.addEventListener('hashchange',fromLocation)
fromLocation()

function start({channel,room,end,sig}){
  let ws,project,thread,page=0,listPage=0,paired=false,ended=false,last=0,busy=null,poll=null,prev='',cursor=0
  let retry,deadline,pulse,seen=false,projectData,row,subscription,unknown=false,listScroll=0
  const callbacks=new Map(),drafts=new Map()
  const picker=el('#modelDialog'),cloud=el('#cloudDialog'),taskModel=el('#taskModel')
  const providerSelect=el('#providerSelect'),modelSelect=el('#modelSelect'),effortOptions=el('#effortOptions')
  let modelScope='',override=null
  function clearModels(){
    modelScope='';override=null
    picker.close();cloud.close()
    for(const target of [providerSelect,modelSelect,effortOptions,taskModel,el('#cloudTarget'),el('#desktopDefault'),el('#modelNote')])target.replaceChildren()
    el('#cloudConfirm').onclick=el('#modelApply').onclick=el('#modelReset').onclick=providerSelect.onchange=modelSelect.onchange=null
    taskModel.hidden=true
  }
  function openPicker(providers,selection,chosen,origin,apply){
    const desktop=describe(providers,selection)
    const initial=describe(providers,chosen)?chosen:null
    const reset=el('#modelReset')
    reset.disabled=!desktop
    el('#desktopDefault').textContent=desktop?'电脑当前 · '+desktop.model+' / '+desktop.level:'电脑当前模型不可用，请手动选择。'
    const options=rows=>rows.map(item=>new Option(item.name||item.id,item.id))
    providerSelect.replaceChildren(...options(providers))
    let effort
    const selectedProvider=()=>providers.find(p=>p.id===providerSelect.value)
    const selectedModel=()=>selectedProvider()?.models.find(m=>m.id===modelSelect.value)
    function showLevels(preferred){
      const model=selectedModel()
      const levels=[...new Set(model.levels)]
      function setEffort(level){
        effort=level
        for(const b of effortOptions.children)b.setAttribute('aria-pressed',String(b.dataset.level===effort))
      }
      effortOptions.replaceChildren(...levels.map(level=>{
        const b=btn(effortName(level),()=>setEffort(level))
        b.dataset.level=level
        return b
      }))
      setEffort(levels.includes(preferred)?preferred:levels.includes(model.effort)?model.effort:levels[0])
      const privacy=providerSelect.value!==origin?'将新建同项目对话，不带原对话历史。':'沿用本对话的历史。'
      el('#modelNote').textContent=privacy+(providerSelect.value==='local'?'由电脑的本机模型处理。':'云端模型可能按量计费，发送前会请你确认。')
    }
    function setProvider(value){
      if(value)providerSelect.value=value.provider
      modelSelect.replaceChildren(...options(selectedProvider().models))
      if(value)modelSelect.value=value.model
      showLevels(value?.effort)
    }
    providerSelect.onchange=()=>setProvider()
    modelSelect.onchange=()=>showLevels()
    reset.onclick=()=>{if(desktop)setProvider(selection)}
    el('#modelApply').onclick=()=>{
      const next={provider:providerSelect.value,model:modelSelect.value,effort}
      if(!picker.open||!describe(providers,next))return
      picker.close()
      apply(next)
    }
    setProvider(initial)
    draft.blur();picker.showModal();picker.querySelector('.sheetBody').scrollTop=0
  }
  // Only the active thread can hold a choice. A change on the computer
  // invalidates the confirmation even when the picker is already open.
  function syncModels(data){
    const scope=JSON.stringify([thread,project,data.turn,data.revision,data.canStart,data.active,data.provider,data.selection,data.providers])
    if(scope===modelScope)return
    if(modelScope&&(picker.open||cloud.open))error.textContent='电脑上的任务或模型已变动，请重新核对后发送。'
    clearModels()
    modelScope=scope
  }
  function confirmCloud(info,fresh,submit,queue=false){
    const text=draft.value,scope=modelScope
    el('#cloudTitle').textContent=queue?'确认在云端排队？':'确认发送到云端？'
    el('#cloudTarget').replaceChildren(node('span',info.provider+' · '+info.level),node('b',info.model))
    el('#cloudNotice').textContent=fresh?
      '将新建同项目对话，不发送原对话历史。电脑会将这条消息和任务所需的项目资料发送给所选服务商，可能按用量计费。':
      '电脑会将这条消息、必要的对话历史和任务所需的项目资料发送给所选服务商，可能按用量计费。'
    el('#cloudConfirm').onclick=()=>{
      if(!cloud.open)return
      cloud.close()
      if(scope!==modelScope||!paired||text!==draft.value)return
      submit(text)
    }
    draft.blur();cloud.showModal();cloud.querySelector('.sheetBody').scrollTop=0
  }
  function compose(data,run){
    if(!('providers' in data)){
      actions.append(btn('发送',()=>run('turn.start',{text:draft.value}),'primary'))
      return
    }
    const providers=available(data),scope=modelScope,origin=data.provider||row.provider
    const open=btn('',()=>{
      if(!busy&&paired&&providers.length&&scope===modelScope)openPicker(providers,'desktopSelection'in data?data.desktopSelection:data.selection,override||data.selection,origin,next=>{
        if(scope!==modelScope||!paired)return
        override=next
        paint()
      })
    })
    open.id='modelPicker'
    open.setAttribute('aria-haspopup','dialog')
    const sendButton=btn('发送',()=>{
      if(scope!==modelScope||!paired||busy)return
      if(!draft.value.trim()){draft.focus();return}
      const current=override||data.selection
      const info=describe(providers,current)
      if(!info)return
      const text=draft.value
      const selection={provider:current.provider,model:current.model,effort:current.effort}
      if(!info.cloud)return run('turn.start',{text,selection})
      confirmCloud(info,current.provider!==origin,text=>run('turn.start',{text,selection,cloudConfirmed:true}))
    },'primary')
    function paint(){
      const chosen=override||data.selection
      const info=describe(providers,chosen)
      const fresh=info&&chosen.provider!==origin
      taskModel.hidden=!fresh
      taskModel.textContent=fresh?'更换服务商会新建同项目对话，不带原对话历史。':''
      const text=node('span','')
      if(info)text.append(node('small',(info.cloud?'云端 · ':'')+info.provider+' · '+info.level),node('b',info.model))
      else text.append(node('b',providers.length?'请选择模型':'无可用模型'))
      open.setAttribute('aria-label',info?'选择模型，'+info.provider+'，'+info.model+'，'+info.level:'选择模型')
      open.replaceChildren(text)
      open.disabled=!providers.length
      sendButton.disabled=!info
    }
    sendButton.id='turnSend'
    paint();actions.append(open,sendButton)
  }
  const code=el('#code')
  code.textContent=channel.code
  el('#guide').hidden=el('#pair').hidden=install.hidden=true
  el('#headline').textContent='确认是你的电脑'
  el('#hint').textContent='请在两分钟内核对以下数字，并在电脑上确认。'
  el('#exit').hidden=false
  el('#exit').onclick=()=>el('#endDialog').showModal()
  el('#confirmEnd').onclick=()=>{
    ended=true
    try{if(ws?.readyState===1)send({op:'disconnect'})}catch{}
    ws?.close()
    drafts.clear();draft.value='';main.replaceChildren()
    location.replace('/')
  }
  function send(a){ws.send(channel.seal(a))}
  function request(op,params,callback){
    if(!paired||ws?.readyState!==1)return
    const id=uuid()
    const packet=channel.seal({v:1,op,request:id,...params})
    if(packet.length>20000){
      error.textContent='消息编码后过长，请缩短后再发送。草稿已保留。'
      return
    }
    callbacks.set(id,{callback,at:Date.now()})
    try{ws.send(packet)}
    catch{offline();return}
    return id
  }
  function resetView(){
    nav.hidden=footer.hidden=true
    nav.replaceChildren();approval.replaceChildren();actions.replaceChildren()
    main.replaceChildren()
  }
  function notice(title,hint,action){
    resetView()
    const card=node('section','','empty'),icon=node('img','')
    icon.src='/icon.png';icon.alt=''
    card.append(icon,node('h2',title),node('p',hint,'caption'),action)
    main.append(card)
  }
  function disconnect(){
    clearModels()
    clearTimeout(retry)
    const old=ws;ws=null
    if(old){
      old.onopen=old.onmessage=old.onclose=null
      old.close()
    }
    paired=false;prev='';callbacks.clear();poll=subscription=null
    if(busy){
      unknown=true
      error.textContent='未收到操作回执。请先核对电脑上的任务，避免重复发送。'
    }
    busy=null;footer.hidden=true
    approval.replaceChildren();actions.replaceChildren()
  }
  function expire(){
    ended=true
    disconnect();clearInterval(pulse);clearTimeout(deadline)
    drafts.clear();draft.value=''
    setStatus('已结束','warn')
    el('#exit').hidden=true
    notice(seen?'接力时间已结束':'配对未完成','请回到电脑，生成新的配对码后重新连接。',btn('重新配对',()=>location.replace('/'),'primary'))
  }
  function offline(){
    if(ended)return
    disconnect()
    setStatus('离线','warn')
    if(seen){
      notice('暂时无法连接电脑','正在自动重连。请保持电脑在线，若已撤销或过期，请在电脑上重新生成配对码。',btn('立即重试',connect,'primary'))
      main.append(btn('返回配对首页',()=>el('#endDialog').showModal(),'quiet'))
    }else{
      el('#hint').textContent='暂时无法连接。请检查网络和电脑上的配对状态，过期后重新扫码。'
    }
    if(navigator.onLine!==false)retry=setTimeout(connect,2500)
  }
  function connect(){
    if(ended||ws||navigator.onLine===false)return
    clearTimeout(retry)
    if(Number(end)<=Date.now())return expire()
    if(!seen)setStatus('连接中…')
    last=Date.now()
    try{ws=new WebSocket(location.origin.replace(/^http/,'ws')+'/link',['phone',room,end,sig].join('.'))}
    catch{return offline()}
    ws.binaryType='arraybuffer'
    ws.onopen=()=>{last=Date.now();send({op:'hello'})}
    ws.onmessage=event=>{
      let reply
      try{reply=channel.open(new Uint8Array(event.data))}catch{return}
      last=Date.now()
      if('paired'in reply){
        if(!reply.paired){
          setStatus('等待电脑确认')
          el('#hint').textContent='请核对以下数字，并在电脑上确认连接。'
          return
        }
        if(!paired){
          if(!seen){
            seen=true
            clearTimeout(deadline)
            deadline=setTimeout(expire,Math.min(Number(end)-Date.now(),8*3600000))
            code.textContent=''
          }
          paired=true;setStatus('已连接','ok')
          main.replaceChildren(node('p','读取中…','caption'));refresh()
        }
        return
      }
      const entry=callbacks.get(reply.request)
      if(!entry)return
      callbacks.delete(reply.request)
      if(reply.error)error.textContent=reply.error
      entry.callback?.(reply.data)
    }
    ws.onclose=offline
  }
  function select(target){
    clearModels()
    if(thread)drafts.set(thread,draft.value)
    else listScroll=main.scrollTop
    row=target;thread=target?.id;page=0
    draft.value=drafts.get(thread)||''
    prev='';nav.hidden=footer.hidden=true
    if(!unknown)error.textContent=''
    main.replaceChildren(node('p','读取中…','caption'));refresh()
  }
  function back(){
    if(history.state?.thread)history.back()
    else select(null)
  }
  window.addEventListener('popstate',()=>{if(thread&&paired&&!ended)select(null)})
  const route=()=>[thread,page,listPage].join('/')
  function refresh(){
    if(!paired||poll||busy||ws?.readyState!==1)return
    const path=route()
    poll=request(thread?'thread.history':'thread.list',{project,thread,page:thread?page:listPage},data=>{
      poll=null
      if(path!==route())return refresh()
      if(!data){
        if(thread){select(null);error.textContent='这条对话已无法访问。请重新选择。'}
        return
      }
      const str=JSON.stringify(data)
      if(str===prev)return
      const first=!prev,oldTop=main.scrollTop,bottom=atBottom()
      prev=str
      main.replaceChildren()
      if(!thread){
        if(listPage&&listPage*30>=data.total){listPage=0;listScroll=0;return refresh()}
        projectData=data;project=data.project.id
        const head=node('div','','projectHead')
        head.append(node('h1',data.project.name),node('span',(data.control?'可接续任务':'只读')+' · '+data.total+' 条对话','caption'))
        main.append(head)
        for(const item of data.rows){
          const card=btn('',()=>{
            if(!history.state?.thread)history.pushState({thread:true},'','/')
            select(item)
          },'row')
          const label=node('div','')
          label.append(node('b',item.title||'未命名对话'),node('small',item.provider==='local'?'本机模型':item.provider))
          card.append(label)
          if(item.waiting||item.active||item.archived)card.append(node('span',item.waiting?'待确认':item.active?'执行中':'已归档',item.active&&!item.waiting?'ok':''))
          const chevron=document.createElementNS('http://www.w3.org/2000/svg','svg')
          chevron.setAttribute('viewBox','0 0 24 24');chevron.setAttribute('aria-hidden','true')
          const arrow=document.createElementNS(chevron.namespaceURI,'path')
          arrow.setAttribute('d','M9 5l7 7-7 7');chevron.append(arrow)
          card.append(chevron)
          main.append(card)
        }
        const pager=node('div','','pager')
        function move(next){listPage=next;listScroll=0;prev='';refresh()}
        if(listPage)pager.append(btn('上一页',()=>move(listPage-1)))
        if((listPage+1)*30<data.total)pager.append(btn('下一页',()=>move(listPage+1)))
        if(pager.childElementCount)main.append(pager)
        if(!data.total)main.append(node('p','请先在电脑上的此项目中打开一条对话。','box'))
        main.scrollTop=first?listScroll:oldTop
        return
      }
      syncModels(data)
      nav.hidden=false
      nav.replaceChildren(btn('‹ 项目',back,'quiet'),node('b',row.title||'未命名对话'),node('small',data.active?(data.waiting?'等待确认':'任务进行中'):data.canStart?('providers'in data?'可接续':'本机模型'):'只读',data.active?'accent':''))
      const pager=node('div','','pager')
      if(data.more)pager.append(btn('更早的消息',()=>{page++;prev='';refresh()}))
      if(page)pager.append(btn('返回最新',()=>{page=0;prev='';refresh()}))
      if(pager.childElementCount)main.append(pager)
      if(!page&&!data.active&&!data.canStart&&!data.reason)main.append(node('p',!projectData.control?'仅能查看历史。发起任务前请在电脑上授权。':row.archived?'已归档的对话仅可查看。':!('providers'in data)&&row.provider!=='local'?'仅本机模型对话可以接续任务。':'当前对话暂时无法接续，请在电脑上检查模型和任务状态。','caption'))
      for(const item of data.items){
        const card=node('article','')
        const state={running:'执行中',queued:'排队中',stopped:'已停止',error:'未完成',done:'已结束'}
        card.append(node('small',[item.model,item.effort&&'思考 · '+effortName(item.effort),state[item.state]||item.state].filter(Boolean).join(' · ')))
        if(item.answer)card.append(replyText(item.answer))
        if(item.error)card.append(node('strong',item.error))
        for(const [label,s] of [...item.tools,...item.workers])card.append(node('small',label+' · '+(state[s]||s)+'　'))
        for(const file of item.files){
          const preview=btn((file.verified?'查看 · ':'未核实 · ')+file.name,()=>{
            if(!file.verified||!card.isConnected)return
            const visible=preview.nextElementSibling
            if(visible?.className==='preview'){visible.remove();preview.setAttribute('aria-expanded','false');return}
            preview.disabled=true
            request('artifact.preview',{thread,project,turn:item.id,index:file.i},d=>{
              preview.disabled=false
              if(!d||!card.isConnected||route()!==path)return
              const before=atBottom()
              preview.after(node('pre',d.text,'preview'));preview.setAttribute('aria-expanded','true')
              if(before)main.scrollTop=main.scrollHeight
            })
          })
          preview.disabled=!file.verified
          preview.setAttribute('aria-expanded','false')
          card.append(preview)
        }
        main.append(node('div',item.prompt,'user'),card)
      }
      const run=(op,extra={})=>{
        if(busy||!paired||route()!==path||page)return
        const text=draft.value,selected=thread
        if('text'in extra&&!extra.text.trim()){draft.focus();return}
        unknown=false;error.textContent=''
        busy=request(op,{project,thread,turn:data.turn,id:uuid(),revision:data.revision,...extra},ok=>{
          busy=null
          if(ok?.accepted&&extra.text){
            if(thread===selected&&draft.value===text)draft.value=''
            if(drafts.get(selected)===text)drafts.delete(selected)
          }
          if(ok?.accepted&&op==='turn.start'&&thread===selected&&typeof ok.thread==='string'&&ok.thread&&ok.thread!==selected){
            select({id:ok.thread,title:ok.title||text.trim().slice(0,40),provider:extra.selection?.provider})
            return
          }
          prev='';refresh()
        })
        if(busy){
          for(const b of footer.querySelectorAll('button'))b.disabled=true
          if(extra.text)draft.blur()
        }
      }
      actions.replaceChildren();approval.replaceChildren()
      footer.hidden=!!page||!(data.canStart||data.active&&data.mine)
      if(data.reason&&!page)main.append(node('p',data.reason,'caption'))
      if(data.resume&&!page){
        const block=node('article','')
        block.append(node('strong','已暂停的目标'),node('p',data.resume.text),node('p',data.resume.step),
          btn('从上次进度继续核对 · 本机只读',()=>run('goal.resume',{goal:data.resume.id})))
        main.append(block)
      }
      if(data.approval&&!page){
        const a=data.approval
        draft.blur()
        approval.append(node('b',a.before==null?'新建文件':'修改文件'),node('pre',a.file+'\n\n'+(a.before==null?'内容\n':'原文\n'+a.before+'\n\n修改后\n')+a.after))
        const choices=node('div','','buttons')
        for(const yes of [false,true])choices.append(btn(yes?'允许一次':'拒绝',()=>run('approval.respond',{token:a.token,call:a.call,yes}),yes?'primary':''))
        approval.append(choices)
      }else if(data.waiting)main.append(node('p','需要在电脑上确认。','caption'))
      for(const t of data.queue)main.append(node('p','排队中 · '+t,'box'))
      taskModel.hidden=true
      if(data.active){
        if(!page&&!data.approval&&data.mine){
          const current=data.selection
          const info=describe(available(data),current)
          const lastItem=data.items.at(-1)
          const provider=info?.provider||current?.provider||data.provider||row.provider
          const model=info?.model||current?.model||lastItem?.model
          const level=info?.level||effortName(current?.effort||lastItem?.effort)
          taskModel.textContent=['沿用',provider==='local'?'本机':provider,level,model].filter(Boolean).join(' · ')
          taskModel.hidden=false
        }
        const current=data.selection
        const remote=(current?.provider||data.provider||row.provider)!=='local'
        const queue=btn('排队发送',()=>{
          if(!draft.value.trim()){draft.focus();return}
          if(!remote)return run('turn.queue',{text:draft.value})
          if(current){
            const info=describe(available(data),current)||{provider:current.provider,model:current.model,level:'思考 · '+effortName(current.effort)}
            confirmCloud(info,false,text=>run('turn.queue',{text,cloudConfirmed:true}),true)
          }
        },'primary')
        const steer=btn('插入',()=>{
          if(!draft.value.trim()){draft.focus();return}
          if(!remote)return run('turn.steer',{text:draft.value})
          if(current){
            const info=describe(available(data),current)||{provider:current.provider,model:current.model,level:effortName(current.effort)}
            confirmCloud(info,false,text=>run('turn.steer',{text,cloudConfirmed:true}))
          }
        })
        if(!current&&(remote||'providers'in data)){
          steer.disabled=queue.disabled=true
          taskModel.textContent='当前模型状态不明，请先在电脑核对。'
        }
        actions.append(btn('停止',()=>run('turn.interrupt')),steer,queue)
      }else if(data.canStart&&!page)compose(data,run)
      main.scrollTop=(first?!page:bottom)?main.scrollHeight:oldTop
    })
  }
  // Heartbeats alone don't acknowledge an individual mutation. If its reply
  // goes missing, reconnect and read the computer's state; never auto-resend.
  pulse=setInterval(()=>{
    if(!ws||ended)return
    if(Date.now()-last>12000||[...callbacks.values()].some(c=>Date.now()-c.at>12000))return offline()
    if(ws.readyState!==1)return
    if(!paired||busy)send({op:'hello'})
    else if(!poll&&!subscription)subscription=request('events.subscribe',{cursor},r=>{
      subscription=null
      if(r)cursor=r.cursor
      refresh()
    })
  },2000)
  addEventListener('offline',offline)
  addEventListener('online',connect)
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden||ended)return
    if(ws&&Date.now()-last>12000)offline()
    if(!ws)connect()
  })
  // The desktop signs a relay ticket for eight hours plus a two-minute
  // confirmation window. Leave a grace period for a slightly skewed phone clock.
  deadline=setTimeout(expire,Math.max(15000,Math.min(120000,Number(end)-8*3600000-Date.now())))
  if(navigator.onLine===false)offline()
  else connect()
}
