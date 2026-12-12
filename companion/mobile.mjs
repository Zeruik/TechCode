import {endpoint} from './channel.mjs'
const el=q=>document.querySelector(q),main=el('main'),status=el('#status'),error=el('#error'),footer=el('footer'),draft=el('textarea')
const node=(tag,text,cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
function btn(text,fn,cls=''){const x=node('button',text,cls);x.onclick=fn;return x}
const [role,room,end,sig,pub]=location.hash.slice(1).split('.')
history.replaceState(null,'','/')
if(role==='phone'&&/^\d{13}$/.test(end)&&/^[\w-]{86}$/.test(sig)&&/^[a-f0-9]{64}$/.test(room)&&/^[a-f0-9]{64}$/.test(pub))start()
function start(){
  const channel=endpoint().connect(pub,room,'phone')
  let ws,project,thread,page=0,listPage=0,paired=false,ended=false,last=0,busy=null,poll=null,prev='',cursor=0
  const callbacks=new Map(),drafts=new Map()
  el('#code').textContent=channel.code
  el('#guide').hidden=true
  el('#headline').textContent='确认是你的电脑'
  el('#hint').textContent='请在电脑上核对以下数字并确认连接'
  el('#exit').hidden=false
  el('#exit').onclick=()=>{ended=true;if(ws?.readyState===1)send({op:'disconnect'});ws?.close();location.replace('/')}
  function send(a){ws.send(channel.seal(a))}
  function request(op,params,callback){
    if(!paired||ws?.readyState!==1)return
    const id=crypto.randomUUID()
    callbacks.set(id,callback)
    send({v:1,op,request:id,...params})
    return id
  }
  function offline(){
    if(ended)return
    const old=ws
    ws=null
    if(old){
      old.onopen=old.onmessage=old.onclose=null
      old.close()
    }
    paired=false;prev='';callbacks.clear();poll=null
    if(busy)error.textContent='连接中断，请先核对电脑上的执行结果。'
    busy=null;footer.hidden=true
    el('#approval').replaceChildren();el('#actions').replaceChildren()
    if(!el('#code'))main.replaceChildren(node('p','电脑离线或连接已结束。请保持电脑在线，必要时重新扫码。'))
    status.textContent='离线'
    setTimeout(connect,2500)
  }
  function connect(){
    if(ended)return
    if(Number(end)<Date.now()){status.textContent='配对已结束';return}
    if(!thread)status.textContent='连接中…'
    ws=new WebSocket(location.origin.replace(/^http/,'ws')+'/link',[role,room,end,sig].join('.'))
    ws.binaryType='arraybuffer'
    ws.onopen=()=>{last=Date.now();send({op:'hello'})}
    ws.onmessage=event=>{
      let reply
      try{reply=channel.open(new Uint8Array(event.data))}catch{return}
      last=Date.now()
      if('paired'in reply){
        if(!reply.paired){status.textContent='等待电脑确认';return}
        if(!paired){paired=true;status.textContent='已连接';refresh()}
        return
      }
      const callback=callbacks.get(reply.request)
      callbacks.delete(reply.request)
      if(reply.error)error.textContent=reply.error
      callback?.(reply.data)
    }
    ws.onclose=offline
  }
  function select(id){
    if(thread)drafts.set(thread,draft.value)
    thread=id;page=0;draft.value=drafts.get(thread)||'';prev='';footer.hidden=true
    error.textContent='';main.replaceChildren(node('p','读取中…'));refresh()
  }
  function refresh(){
    if(!paired||poll||busy||ws.readyState!==1)return
    const route=[thread,page,listPage].join('/')
    poll=request(thread?'thread.history':'thread.list',{project,thread,page:thread?page:listPage},data=>{
      poll=null
      if(route!==[thread,page,listPage].join('/'))return refresh()
      if(!data){if(thread)select(null);return}
      const str=JSON.stringify(data)
      if(str===prev)return
      prev=str
      const bottom=window.innerHeight+scrollY>document.body.scrollHeight-100
      main.replaceChildren()
      if(!thread){
        project=data.project.id
        main.append(node('h1',data.project.name),node('small',(data.control?'本机模型可接续':'只读')+' · '+data.total+' 条对话'))
        for(const row of data.rows){
          const card=btn('',()=>select(row.id),'row')
          card.append(node('b',row.title),node('small',row.provider+' · '+(row.waiting?'待确认':row.active?'执行中':row.archived?'已归档':'查看历史')))
          main.append(card)
        }
        if(listPage)main.append(btn('上一页',()=>{listPage--;refresh()}))
        if((listPage+1)*30<data.total)main.append(btn('下一页',()=>{listPage++;refresh()}))
        if(!data.total)main.append(node('p','请在电脑上先发起一条本地模型对话。'))
        return
      }
      const title=node('nav','')
      title.append(btn('‹ 项目',()=>select(null)),node('small',data.active?(data.waiting?'等待确认':'任务进行中'):data.canStart?'本机模型':'只读'))
      main.append(title)
      if(data.more)main.append(btn('更早的消息',()=>{page++;refresh()}))
      if(page)main.append(btn('返回最新',()=>{page=0;refresh()}))
      for(const item of data.items){
        const card=node('article','')
        const state={running:'执行中',queued:'排队中',stopped:'已停止',error:'未完成',done:'已结束'}
        card.append(node('small',item.model+' · '+(state[item.state]||item.state)),node('pre',item.answer),node('strong',item.error))
        for(const [label,s] of [...item.tools,...item.workers])card.append(node('small',label+' · '+s+'　'))
        for(const file of item.files)card.append(btn((file.verified?'查看 · ':'未核实 · ')+file.name,()=>{
          request('artifact.preview',{thread,project,turn:item.id,index:file.i},d=>{if(d)card.append(node('pre',d.text))})
        }))
        main.append(node('div',item.prompt,'user'),card)
      }
      const run=(op,extra={})=>{
        if(busy||!paired)return
        const text=draft.value,selected=thread
        if('text'in extra&&!extra.text.trim()){draft.focus();return}
        error.textContent=''
        busy=request(op,{project,thread,turn:data.turn,id:crypto.randomUUID(),revision:data.revision,...extra},ok=>{
          busy=null
          if(ok&&extra.text){
            if(thread===selected&&draft.value===text)draft.value=''
            if(drafts.get(selected)===text)drafts.delete(selected)
          }
          prev='';refresh()
        })
      }
      const actions=el('#actions'),approval=el('#approval')
      actions.replaceChildren();approval.replaceChildren()
      footer.hidden=!!page||!(data.canStart||data.active&&data.mine)
      if(data.resume&&!page){
        const block=node('article','')
        block.append(node('strong','已暂停的目标'),node('p',data.resume.text),node('p',data.resume.step),
          btn('从上次进度继续核对 · 只读',()=>run('goal.resume',{goal:data.resume.id})))
        main.append(block)
      }
      if(data.approval){
        const a=data.approval
        approval.append(node('strong','修改 '+a.file),node('pre','原文\n'+(a.before??'新文件')+'\n修改后\n'+a.after))
        for(const yes of [false,true])approval.append(btn(yes?'允许一次':'拒绝',()=>run('approval.respond',{token:a.token,call:a.call,yes})))
      }else if(data.waiting)main.append(node('p','需要在电脑上确认。'))
      for(const t of data.queue)main.append(node('small','排队中 · '+t))
      if(data.active){
        actions.append(btn('停止',()=>run('turn.interrupt')),btn('插入',()=>run('turn.steer',{text:draft.value})),btn('排队发送',()=>run('turn.queue',{text:draft.value}),'primary'))
      }else if(data.canStart)actions.append(btn('发送',()=>run('turn.start',{text:draft.value}),'primary'))
      if(bottom&&!data.approval)scrollTo(0,document.body.scrollHeight)
    })
  }
  setInterval(()=>{
    if(ws&&paired&&Date.now()-last>10000)return offline()
    if(ws?.readyState!==1)return
    if(Date.now()-last>12000)return offline()
    if(!paired||busy)send({op:'hello'})
    else if(!poll)request('events.subscribe',{cursor},r=>{if(r)cursor=r.cursor;refresh()})
  },2000)
  connect()
}
