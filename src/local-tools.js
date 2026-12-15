'use strict'
const api=window.toolbox
const find=id=>document.getElementById(id)
const body=find('body'),promptBox=document.querySelector('dialog')
let state,drafts=[],busy=false,cancel=false,noticeTimer,dialogAnswer
function el(tag,style,...values){
  const n=document.createElement(tag)
  if(style)n.className=style
  for(const v of values)if(v!==undefined&&v!==null)n.append(v)
  return n
}
function button(label,action,style='',locked=false){
  const b=el('button',style,label)
  b.disabled=locked;b.type='button'
  b.onclick=()=>Promise.resolve().then(action).catch(problem)
  return b
}
function message(text,warning=false){
  const status=find('notice')
  status.textContent=text
  status.classList.toggle('failure',warning)
  clearTimeout(noticeTimer)
  noticeTimer=setTimeout(()=>{status.textContent=''},warning?7000:3500)
}
function problem(error){message(error?.message||'请检查当前选择。',true)}
async function call(op,value){
  const response=await api.call(op,value)
  if(response.problem)throw Error(response.problem)
  return response.value
}
function decide(question,details,accept){
  if(promptBox.open)return Promise.resolve(false)
  find('question').textContent=question
  find('details').textContent=details
  find('sure').textContent=accept
  promptBox.showModal()
  find('back').focus()
  return new Promise(resolve=>{dialogAnswer=resolve})
}
function answer(yes){
  if(!promptBox.open)return
  const finish=dialogAnswer;dialogAnswer=null
  promptBox.close(yes?'yes':'no')
  finish?.(yes)
}
find('back').onclick=()=>answer(false)
find('sure').onclick=()=>answer(true)
promptBox.oncancel=e=>{e.preventDefault();answer(false)}
find('close').onclick=()=>call('close').catch(problem)

function mark(kind){
  const badge=el('i','badge '+kind)
  badge.setAttribute('aria-hidden','true')
  badge.append(el('i'))
  return badge
}
const badgeName={photos:'山景',list:'清单',table:'表格'}
const kind=id=>state.kinds.find(k=>k.kind===id)
function identity(d){
  return el('div','identity',mark(d.icon),el('div','',el('h3','',d.name),el('p','muted',kind(d.kind).name+' · 第 '+d.generation+' 版'+(d.shortcut?' · 桌面图标':''))))
}
function option(title,value,entries,onchange){
  const select=el('select')
  for(const [v,name] of entries)select.add(new Option(name,v,false,v===value))
  select.onchange=()=>onchange(select.value)
  return el('label','field',title,select)
}
function insertDraft(t,origin=null){
  drafts.push({...t,origin,name:t.name,shortcut:origin&&!origin.removed?origin.shortcut:true,
    selected:true,trial:'',error:''})
}
function describeEdit(d){
  const t=kind(d.kind)
  const change=d.origin&&d.kind!==d.origin.kind
  return el('div','summary'+(change?' changed':''),el('b','',change?'读取和输出将改变':'使用范围'),
    el('p','',t.action+'。'+t.input+'。'),
    el('p','muted','仅本机选择的两个文件夹 · 不修改原件 · 最多 120 项 · 无需安装依赖'))
}
function choices(){
  const target=find('changes')
  target.replaceChildren()
  if(!drafts.length)return
  const label=el('h2','','核对后创建')
  target.append(label)
  for(const d of drafts){
    const card=el('section','card')
    const check=el('input');check.type='checkbox';check.checked=d.selected;check.onchange=()=>{d.selected=check.checked}
    const title=d.origin?(d.origin.removed?'恢复工具':'更新工具'):'创建工具'
    const name=el('input');name.type='text';name.value=d.name;name.maxLength=34;name.required=true
    name.oninput=()=>{d.name=name.value;d.error=''}
    const shortcut=el('input');shortcut.type='checkbox';shortcut.checked=d.shortcut
    shortcut.onchange=()=>{d.shortcut=shortcut.checked}
    const header=el('div','row',el('label','check',check,title),el('span','fill'),button('移除这项',()=>{drafts=drafts.filter(x=>x!==d);choices()},'quiet'))
    const fields=el('div','fields',el('label','field','名称',name),
      option('图标',d.icon,Object.entries(badgeName),v=>{d.icon=v;choices()}),
      option('处理方式',d.kind,state.kinds.map(t=>[t.kind,t.name]),v=>{d.kind=v;d.trial='';d.error='';choices()}))
    const demo=button('试跑样例',async()=>{
      if(busy)return
      try{d.trial=await call('try',{kind:d.kind});d.error=''}catch(e){d.error=e.message}
      choices()
    })
    const controls=el('div','row',el('label','check',shortcut,'创建桌面快捷方式'),el('span','fill'),demo)
    card.append(header,el('div','grid',mark(d.icon),fields),describeEdit(d),controls)
    if(d.trial)card.append(el('pre','trial','样例通过 · '+d.trial))
    if(d.error)card.append(el('p','error',d.error))
    target.append(card)
  }
  target.append(el('div','actions',button('取消',()=>{drafts=[];choices()}),button('确认所选',applySelected,'primary')))
}
function reveal(){
  choices()
  find('changes').scrollIntoView({block:'start'})
  find('changes').querySelector('input[type="text"]')?.focus({preventScroll:true})
}
async function applySelected(){
  if(busy)return
  const chosen=drafts.filter(d=>d.selected)
  if(!chosen.length){message('请勾选要应用的工具。',true);return}
  const changes=chosen.filter(d=>d.origin&&d.kind!==d.origin.kind)
  if(changes.length&&!await decide('允许更换处理方式？',changes.map(d=>d.name+' · '+kind(d.origin.kind).name+' → '+kind(d.kind).action).join('\n')+'\n每次运行仍需重新选择目录，已有文件不动。','允许更换'))return
  busy=true;cancel=false
  const statuses=[]
  const progress=el('div','receipts')
  const halt=button('停止后续创建',()=>{cancel=true;halt.disabled=true})
  find('changes').replaceChildren(halt,progress)
  find('make').inert=true;find('installed').inert=true
  try{
    for(const d of chosen){
      if(cancel)break
      const v=d.origin
      try{
        const spec=await call('change',{intent:v?(v.removed?'restore':'update'):'create',
          id:v?.id,rev:v?.rev,confirmed:true,acceptKind:d.kind,kind:d.kind,name:d.name,icon:d.icon,shortcut:d.shortcut})
        drafts=drafts.filter(x=>x!==d)
        statuses.push(el('p','ok',spec.name+' · 已应用'+(spec.retained?'，原快捷方式有变动，已保留':'')+' · '+spec.id.slice(0,8)))
      }catch(e){d.error=e.message;statuses.push(el('p','error',d.name+' · '+d.error))}
      progress.replaceChildren(...statuses)
      if(chosen.length>1)await new Promise(resolve=>setTimeout(resolve,175))
    }
  }finally{
    busy=false
    find('make').inert=false;find('installed').inert=false
    choices()
    if(cancel)progress.append(el('p','muted','已停止，未创建的项目保留在下方。'))
    find('changes').prepend(progress)
    await refreshApps()
    find('changes').scrollIntoView({block:'start'})
  }
}
async function change(d,intent,question,detail,caption){
  if(busy||!await decide(question,detail,caption))return
  const r=await call('change',{...d,intent,confirmed:true,acceptKind:d.previous?.kind,shortcut:intent==='rollback'&&d.shortcut})
  message(r.retained?'桌面文件有变化，已保留，请手动检查。':'已更新 · '+r.name)
  drafts=drafts.filter(x=>x.origin?.id!==d.id)
  choices()
  await refreshApps()
}
async function refreshApps(){
  const current=await call('state')
  const target=find('installed')
  state.apps=current.apps
  target.replaceChildren(el('h2','','我的快应用'))
  if(!state.apps.length)target.append(el('p','empty','创建后可从这里打开、更新和移除。'))
  for(const d of state.apps){
    const edit=()=>{if(!drafts.some(x=>x.origin?.id===d.id))insertDraft(d,d);reveal()}
    const row=el('section','card',el('div','row',identity(d),el('span','fill'),
      d.removed?button('恢复',edit):button('打开',()=>call('open',{id:d.id}),'primary')))
    if(!d.removed){
      const more=el('details')
      const actions=el('div','row',button('编辑',edit))
      if(d.previous)actions.append(button('回到上一版',()=>change(d,'rollback','回到上一版？',
        d.name+' → '+d.previous.name+'\n'+kind(d.kind).name+' → '+kind(d.previous.kind).action+'\n只还原工具设置，保留已写入的输出。','回到上一版')))
      if(d.shortcut)actions.append(button('只移除图标',()=>change(d,'update','从桌面移除图标？','仍可在这里打开 '+d.name+'。','移除图标')))
      actions.append(button('卸载',()=>change(d,'remove','卸载 '+d.name+'？','快捷方式将失效。保留设置、运行记录和生成的文件，可在这里恢复。','卸载并保留数据'),'danger'))
      more.append(el('summary','','管理'),el('p','muted',d.action),actions)
      row.append(more)
    }else row.append(el('p','muted','已卸载 · 保留设置和记录'))
    target.append(row)
  }
}
async function manager(){
  const input=el('input')
  input.placeholder='例如，做个图片整理小窗，顺便把 CSV 转成表格'
  input.maxLength=800;input.setAttribute('aria-label','想做什么工具')
  const build=button('生成预览',async()=>{
    const picks=await call('suggest',{idea:input.value})
    if(!picks.length){message('暂时只支持下方三种处理方式，可直接选择。',true);return}
    for(const k of picks)if(!drafts.some(d=>!d.origin&&d.kind===k.kind))insertDraft(k)
    reveal()
  },'primary')
  input.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter')build.click()}
  const make=el('section','',el('h1','','快应用'),el('p','lead','把重复的小事做成一个独立窗口。文件留在电脑上。'),
    el('div','idea',input,build),el('p','muted','按关键词匹配下方模板。也可以直接选一种，用样例试跑。'))
  const cards=el('div','templates')
  for(const t of state.kinds){
    const add=button(mark(t.kind),()=>{insertDraft(t);reveal()},'template')
    add.append(el('strong','',t.name),el('span','muted',t.action))
    cards.append(add)
  }
  make.id='make';make.append(cards)
  const changes=el('div'),installed=el('section')
  changes.id='changes';installed.id='installed'
  body.replaceChildren(make,changes,installed)
  await refreshApps()
}
const labels={ready:'待处理',retry:'可重试',verified:'已核对',failed:'失败',blocked:'需处理',check:'待核实'}
function showBatch(p){
  const zone=find('results')
  if(!p){zone.replaceChildren();return}
  const ready=p.rows.filter(r=>['ready','retry'].includes(r.status)).length
  const verified=p.rows.filter(r=>r.status==='verified').length
  if(p.active&&zone.querySelector('progress')&&zone.querySelectorAll('li').length===p.rows.length){
    const header=zone.querySelector('.results-header')
    header.querySelector('progress').value=verified
    header.querySelector('.muted').textContent='核对通过 '+verified+' / '+p.rows.length
    zone.querySelectorAll('li').forEach((node,index)=>{
      const row=p.rows[index],tag=node.querySelector('.status')
      if(tag.classList.contains(row.status))return
      tag.className='status '+row.status;tag.textContent=labels[row.status]
      node.querySelector('p').textContent=row.reason||(row.sha?'SHA-256 · '+row.sha+'…':row.dest)
    })
    return
  }
  const head=el('div','row',el('h2','',p.active?'处理中':p.stopped?'已停止':p.rev?'本次预览':'本次结果'),
    el('span','fill'),el('span','muted','核对通过 '+verified+' / '+p.rows.length))
  if(p.active)head.append(button('停止',async()=>{await call('stop');message('正在停止，不会启动下一项。')},'danger'))
  if(ready&&p.rev&&!p.active)head.append(button('确认写入 '+ready+' 项',()=>run(p.rev),'primary'))
  const header=el('div','results-header',head,el('p','path',p.output||''))
  if(p.active){
    const progress=el('progress');progress.max=Math.max(p.rows.length,1);progress.value=verified
    progress.setAttribute('aria-label','已核对的项目')
    header.append(progress)
  }else if(p.stopped||p.rows.some(r=>r.status==='check'))header.append(el('p','muted','再次预览会读回已有结果，只补未完成项。'))
  const list=el('ol','results')
  for(const row of p.rows){
    const caption=row.reason||(row.sha?'SHA-256 · '+row.sha+'…':row.dest)
    const right=el('span','status '+row.status,labels[row.status]||row.status)
    const item=el('li','',el('div','result',el('b','',row.name),el('p','muted',caption)),right)
    list.append(item)
  }
  if(!p.rows.length)list.append(el('p','empty','没有找到匹配的文件，请核对格式或另选来源。'))
  zone.replaceChildren(header,list)
}
function selection(b){
  const t=b==='input'?'来源文件夹':'保存到'
  const area=button(el('strong','',t),()=>update('pick',{target:b}),'drop',busy)
  area.dataset.drop=b
  area.append(el('span',state[b]?'path':'muted',state[b]||'点击选择或拖入文件夹'))
  return area
}
function drawApp(){
  const t=state.spec
  document.title=t.name
  const heading=el('div','identity',mark(t.icon),el('div','',el('h1','',t.name),el('p','muted',t.action)))
  const pickers=el('div','folders',selection('input'),selection('output'))
  const caption=el('div','help',el('div','',el('b','',t.input),el('p','muted',
    '只处理目录第一层的普通文件，不含点开头的文件。最多 120 项，不覆盖已有同名文件。')),
    button('预览结果',()=>update('preview'),'primary',busy||!state.input||!state.output))
  const results=el('div');results.id='results'
  body.replaceChildren(heading,pickers,caption,results)
  showBatch(state.batch)
}
async function update(op,args){
  if(busy)return
  busy=true
  try{state=await call(op,args)}
  catch(e){
    if(op==='preview')state.batch=null
    problem(e)
  }finally{busy=false;drawApp()}
}
async function run(rev){
  if(busy)return
  busy=true
  state.batch.active=true;drawApp()
  try{
    state=await call('run',{rev,confirmed:true})
  }catch(e){state.batch=null;problem(e)}
  finally{
    busy=false
    if(promptBox.open)answer(false)
    drawApp()
  }
}
async function init(){
  state=await call('state')
  api.onConfirm(async()=>{
    const stop=await decide('停止并关闭这个窗口？','已写入的文件会保留。下次选择同一组文件夹，重新预览即可核对并补做。','停止并关闭')
    await call(stop?'stopClose':'resume').catch(problem)
  })
  api.onDrop(reply=>{
    if(reply.problem)return message(reply.problem,true)
    if(state.spec&&!busy){state=reply.value;drawApp()}
  })
  api.onRefresh(()=>{if(!state.spec&&!busy)refreshApps().catch(problem)})
  api.onProgress(batch=>{if(state.spec&&busy){state.batch=batch;showBatch(batch)}})
  if(state.spec)drawApp()
  else await manager()
}
init().catch(problem)
