import {MessageCircle as SpeechNote, Folder as FolderNote} from 'lucide-react'
import {SourceFinder} from './source-finder.jsx'
import {tr,language} from './i18n.mjs'
import {useState,useEffect,useRef} from 'react'
import {Settings,Users,ShieldCheck,Brain,ChartColumn,AudioLines,ArrowUpRight,Plus,CalendarClock,
  Pause,Play,Trash2,History,Clock,Check,Folder,ArrowLeft,ChevronsDown,SlidersHorizontal} from 'lucide-react'
import {Dialog,IconBtn,I,Logo,projectName,call} from './widgets.jsx'
import {Image as Photo} from 'lucide-react'
import {WallpaperGallery} from './wallpapers.jsx'
import {Personal} from './personal.jsx'
import {Preferences} from './settings.jsx'
import {AccountSettings} from './accounts.jsx'
import {Link2} from 'lucide-react'
import {providers,displayModel,effortFor,effortLabels,modes} from './providers.mjs'
import {teamFor,teamKey,leadFor,policyFor,avatars,portrait,workerModels,levelsFor,agentStatus} from './team.mjs'
import {windowFor,occupancy,budgets} from './context.mjs'
import {scope} from './companion-state.mjs'
import {localEndpoint} from './local-profile.mjs'
import {timerPolicy} from './full-consent.mjs'
import {forecastCity,zoneName,scheduleLevels,weatherTopic} from './weather-plan.mjs'
import {VoiceSettings} from './voice-ui.jsx'

const num=n=>(n||0).toLocaleString(language())
const moment=t=>new Date(t).toLocaleString(language(),{dateStyle:'short',timeStyle:'short'})
export function Level({value,list,set,label='思考档位'}){
  return <select aria-label={label} value={value} onChange={e=>set(e.target.value)}>
    {list.map(v=><option key={v} value={v}>{effortLabels[v]||v} · {v}</option>)}
  </select>
}
function Team({s,act,notify}){
  const [lead,L]=useState(leadFor(s)),[t,T]=useState(teamFor(s))
  const [power,Q]=useState(effortFor(s).value)
  const ws={...s,provider:t.provider},choices=workerModels(ws),levels=levelsFor(ws,t.model)
  function selectVendor(provider){
    const defaults=teamFor({...s,provider,teams:{},current:null})
    T({...defaults,enabled:true,cross:provider!==s.provider,limit:t.limit,faces:t.faces,localService:s.localService,relay:s.relay})
  }
  const faces=t.faces||[]
  const set=change=>T({...t,...change})
  const apply=async()=>{
    if(await act('team',{lead,team:t,effort:power,key:teamKey(s)}))notify('协作设置已保存')
  }
  return <div className="teamEditor">
    <div className="sectionTop"><h3>主 Agent</h3><span className="inline muted"><Logo id={s.provider}/>{displayModel(s.models[s.provider])}</span></div>
    <div className="box">
      <div className="personName"><img src={portrait(lead.avatar)}/><input aria-label="主 Agent 名字" maxLength={16} value={lead.name} onChange={e=>L({...lead,name:e.target.value})}/>
        <Level value={power} list={effortFor(s).list} set={Q} label="主 Agent 思考"/></div>
      <div className="faces">{avatars.map((name,i)=><button title={name} key={i} aria-label={'选择'+name} className={lead.avatar===i?'chosen':''} onClick={()=>L({...lead,avatar:i})}><img src={portrait(i)}/></button>)}</div>
      <label className="toggle"><input type="checkbox" checked={lead.automatic} onChange={e=>L({...lead,automatic:e.target.checked})}/>允许主 Agent 在分工时为自己另选名字和头像</label>
    </div>
    <div className="sectionTop"><h3>子 Agent</h3><label className="toggle"><input type="checkbox" checked={t.enabled} onChange={e=>set({enabled:e.target.checked})}/>允许主 Agent 分派任务</label></div>
    <div className="box">
      <div className="lineChoice"><span>平台</span><select aria-label="子 Agent 平台" value={t.provider} onChange={e=>selectVendor(e.target.value)}>
        {Object.keys(providers).map(id=><option key={id} value={id} disabled={id!==s.provider&&(!workerModels({...s,provider:id}).length||id!=='local'&&!s.saved?.[id])}>{tr(providers[id].title)}{s.provider===id?' · '+tr('默认'):''}</option>)}
      </select></div>
      {t.cross&&<p className="fine warm">{tr('保存后，分派内容、项目路径和子任务读取的资料会发送给所选平台。云端另计费。')}<br/>{t.provider==='relay'?s.relay:t.provider==='local'?localEndpoint(s.localService).url:providers[t.provider].endpoint}</p>}
      <div className="lineChoice"><span>执行模型</span><select aria-label="子 Agent 模型" disabled={t.provider==='local'} value={t.model} onChange={e=>set({model:e.target.value,effort:levelsFor(ws,e.target.value)[0]})}>
        {!choices.some(m=>m.id===t.model)&&<option value={t.model}>请刷新模型目录</option>}
        {choices.map(m=><option key={m.id} value={m.id}>{displayModel(m.id,m)}</option>)}
      </select></div>
      <div className="lineChoice"><span>思考强度</span><Level label="子 Agent 思考" list={levels} value={t.effort} set={effort=>set({effort})}/></div>
      <div className="lineChoice"><span>全局子 Agent 上限</span><select aria-label="子 Agent 上限" value={t.limit} onChange={e=>set({limit:+e.target.value})}>{Array.from({length:10},(_,n)=><option key={n} value={n+1}>{n+1} 名</option>)}</select></div>
      <details className="workerFaces">
        <summary>{tr('子 Agent 头像')} · {faces.length||tr('自动')}</summary>
        <p className="fine">按选择顺序优先分配，跳过已用头像。其余头像由主 Agent 选择。</p>
        <div className="faces">{avatars.map((name,i)=>{
          const selected=faces.includes(i)
          return <button key={i} className={selected?'chosen':''} aria-label={tr('子 Agent 头像')+' · '+tr(name)} aria-pressed={selected}
            disabled={!selected&&(faces.length>=10||i===lead.avatar)} onClick={()=>set({faces:selected?faces.filter(n=>n!==i):[...faces,i]})}>
            <img src={portrait(i)} alt=""/>{selected&&<small>{faces.indexOf(i)+1}</small>}
          </button>
        })}</div>
      </details>
      <hr/><p className="fine">{t.cross?'':s.provider==='local'?'锁定同一个本机模型。只有开关时强制开启思考，无法继续降档。':'仅使用当前服务商。主 Agent 可再次分派任务，云端按全部请求计费。'} 同一任务头像不重复，子 Agent 只能修改明确分配的文件。</p>
      <p className="fine">开启后由主 Agent 判断是否需要分工。点击输入框下的「先分工」或用 /分工 开头，可要求先分派再执行。</p>
      {!levels.length&&<p className="fine danger">没有可用的安全思考档位，协作暂不可用。</p>}
    </div>
    <div className="actionrow"><small>人数上限全局共享，模型配置分别保存</small><button className="btn primary" disabled={t.enabled&&!levels.includes(t.effort)} onClick={apply}>保存协作设置</button></div>
  </div>
}
function Policy({s,act,levels,access,trust}){
  const p=policyFor(s),update=x=>act('policy',{project:s.project,...p,...x})
  const grants=s.current?.grants||[]
  const revoke=hash=>act('revokeGrant',{id:s.chat,project:s.project,hash})
  return <>
    <label className="lineChoice"><b>新对话默认权限</b><select value={s.freshAccess||'ask'} onChange={e=>act('freshAccess',{value:e.target.value})}>
      <option value="ask">逐项确认</option><option value="assist">帮我批准</option><option value="auto">允许修改</option>
    </select></label>
    <p className="fine">{tr(s.freshAccess==='auto'?'普通文件自动写入，命令仍需确认':s.freshAccess==='assist'?'自动批准小型笔记改动，代码和命令先询问':'修改文件和运行命令前询问')}</p>
    <div className="lineChoice"><b>任务权限</b><select aria-label="任务权限" value={access} onChange={e=>{
      const v=e.target.value
      if(v==='full')trust()
      else act('mode',{id:v==='read'?'read':'review',access:v==='read'?'ask':v})
    }}>{levels.map(([id,,n])=><option key={id} value={id}>{tr(n)}</option>)}</select></div>
    {s.chat&&(grants.length>0||s.access==='full'||s.access==='assist')&&<div className="box savedGrants">
      <div className="sectionTop"><h3>当前对话的权限</h3>
        <button className="link danger" onClick={()=>revoke('')}>撤销全部授权</button></div>
      {s.access==='assist'&&<b className="warm">帮我批准</b>}
      {s.access==='full'&&<b className="warm">完全访问</b>}
      {grants.map(g=><div className="split" key={g.hash}>
        <code className="truncate" title={g.summary}>{g.assist&&tr('帮我批准')+' · '}{g.tool} · {g.summary}</code>
        <button className="btn" onClick={()=>revoke(g.hash)}>撤销</button>
      </div>)}
    </div>}
    <p className="fine">帮我批准仅在本机检查。本轮最多自动批准 8 次主目录内的小型 .txt 或 .md 笔记改动。工具记录可查看差异。本模式的单项授权单独保存。</p>
    <h3>{s.standalone?'独立对话权限':'项目权限'}</h3><p className="pathLine">{s.project}</p>
    <div className="box"><label className="toggle"><input type="checkbox" checked={p.writes} onChange={e=>update({writes:e.target.checked})}/>始终允许此目录普通文件的写入与修改</label>
      <p className="fine">只读模式仍然有效。开启后下一轮生效，关闭立即生效。已有文件可能被覆盖，请备份重要内容。</p>
      <hr/><p>输入框的权限菜单可单独设置当前对话。完全访问下，主 Agent 命令无需确认。插件、技能创建和浏览器仍需单独确认。权限申请不会因超时获批。</p>
    </div>
    <div className="sectionTop"><h3>方案有歧义时</h3></div>
    <div className="box radioList">{[['auto','等 3 分钟','未回复时按安全可逆的推荐方案继续。'],['none','不提问','直接选择安全方案，有风险的步骤先跳过。'],['wait','等我回复','一直等待你的选择。']].map(([v,a,b])=>
      <label className="toggle" key={v}><input type="radio" name="questions" checked={p.questions===v} onChange={()=>update({questions:v})}/><span>{a}<small>{b}</small></span></label>)}</div>
  </>
}
export function capacity(s,draft='',extra=0){
  const model=s.models[s.provider]
  const limit=windowFor(s.provider,model,effortFor(s).meta)
  const usage=occupancy(s.current?{...s.current,memory:s.notesView?.chatMemory??s.current.memory}:null,model,s.notesView?.memory,draft,s.persona)
  usage.used+=extra;usage.delta+=extra
  return {...limit,...usage,percent:Math.min(100,Math.ceil(1000*usage.used/limit.size)/10)}
}
function NoteSources({s,act,scope,notify}){
  const [data,show]=useState(null),[limit,more]=useState(8),[chosen,choose]=useState(null)
  const prompt=useRef(null)
  useEffect(()=>{
    if(!chosen||!prompt.current)return
    prompt.current.scrollIntoView({block:'center',behavior:'instant'})
    prompt.current.querySelector('button')?.focus({preventScroll:true})
  },[chosen])
  const [revision,reload]=useState(0),[saving,busy]=useState(false)
  const source={project:s.project,chat:s.chat,scope}
  useEffect(()=>{
    let live=true
    call('noteSources',source).then(v=>{if(live)show(v)}).catch(e=>{if(live)notify(e.message)})
    return ()=>{live=false}
  },[s.chat,s.project,scope,revision])
  if(!data?.rows.length)return null
  async function erase(){
    if(saving)return
    busy(true)
    await act('discardNotes',{...source,version:data.version,...chosen})
    choose(null);busy(false);show(null);reload(v=>v+1)
  }
  const confirm=<div ref={prompt} className="note" role="group" aria-label="确认清除">
    <p>{scope==='chat'?tr('本轮将不再用于记忆、交接和后续模型请求。聊天记录与手写记忆会保留。'):tr('仅清除共享摘要。来源对话的记录和个人摘要会保留。')}</p>
    <div className="inline"><button className="btn" disabled={saving} onClick={()=>choose(null)}>取消</button>
      <button className="btn danger" disabled={saving} onClick={erase}>确认清除</button></div>
  </div>
  return <details className="sourceNotes" onToggle={e=>{if(!e.currentTarget.open)choose(null)}}>
    <summary>{tr('摘要来源与清理')} · {num(data.rows.length)}</summary>
    <div className="sectionTop"><small>{tr('保留手写记忆与聊天记录')}</small>
      <button className="link" disabled={saving} onClick={()=>choose({all:true})}>清空自动摘要</button></div>
    {chosen?.all&&confirm}
    {data.rows.slice(0,limit).map(({source,turn,text,title,at})=>
      <section key={source+turn}>
        <div className="sectionTop">
          <small className="truncate" title={title}>{title} · {at?new Date(at).toLocaleString():''}</small>
          <IconBtn label="清除此条摘要" icon={Trash2} size={14} disabled={saving} onClick={()=>choose({source,turn})}/>
        </div>
        <div className="wrap">{text}</div>
        {chosen?.source===source&&chosen?.turn===turn&&confirm}
      </section>)}
    {data.rows.length>limit&&<button className="link" onClick={()=>more(n=>n+8)}>显示更多</button>}
  </details>
}
function Notes({s,act,notify}){
  const [scope,S]=useState(s.standalone?'chat':'project')
  const [previous,P]=useState({chat:s.current?.memory||'',project:s.standalone?'':s.memories?.[s.project]||''})
  const [draft,D]=useState(previous)
  const auto=(scope==='chat'?s.notesView?.personal:s.notesView?.shared)||''
  const single=scope==='chat',text=draft[scope],title=single?s.current?.title:projectName(s)
  async function save(){
    const args={text,previous:previous[scope]}
    const saved=single?await act('chatMemory',{...args,id:s.chat}):await act('memory',{...args,project:s.project,compact:s.compact!==false})
    if(!saved)return
    P(prev=>({...prev,[scope]:text.trim()}))
    D(current=>current[scope]===text?{...current,[scope]:text.trim()}:current)
    notify(single?'已保存当前对话记忆':'已保存项目共享记忆')
  }
  return <>
    <div className="sectionTop"><h3>长期记忆</h3>
    </div>
    {!s.standalone&&<div className="scopeCards" role="group" aria-label="记忆范围">
      {['project','chat'].map((id,i)=><button type="button" key={id} aria-pressed={scope===id} onClick={()=>S(id)}>
        <span aria-hidden="true">{i?<SpeechNote size={17}/>:<FolderNote size={17}/>}</span>
        <span><strong>{i?tr('仅当前对话'):tr('项目共享')}</strong><small>{i?s.current?.title||tr('新对话'):s.project.split(/[\\/]/).at(-1)}</small></span>
        {draft[id]!==previous[id]&&<i title="未保存"/>}<span className="scopeDot"/>
      </button>)}
    </div>}
    {single&&!s.chat?<p className="fine">发送第一条消息后，就可以保存当前对话专用的记忆。</p>:<>
      <label className="toggle"><input type="checkbox" checked={s.autoNotes!==false} onChange={e=>act('autoNotes',{enabled:e.target.checked})}/>自动更新记忆（所有对话）</label>
      <p className="fine">自动摘要只在同一项目、同一模型连接内复用。回复摘录只留在当前对话。关闭后暂停提取和引用。</p>
      {auto&&<details><summary>查看自动摘要 · {num(auto.length)} / 4,000</summary><p className="wrap" style={{whiteSpace:'pre-wrap'}}>{auto}</p></details>}
      <NoteSources key={JSON.stringify([scope,s.chat,s.project])} {...{s,act,scope,notify}}/>
      <p className="fine">对话与项目各限 4,000 字，合计最多 8,000 字。手写优先，较早的自动记录会让位。</p>
      <p className="truncate" title={single?title:s.project}>{single?'仅当前对话':'项目共享'} · {title}</p>
      <textarea aria-label={single?'对话记忆':'项目记忆'} className="formText" maxLength={4000} value={text}
        onChange={e=>D({...draft,[scope]:e.target.value})}
        placeholder={single?'记下这次对话的目标、约束和重要决定':'例如项目规范、常用命令或长期约定'}/>
      <p className="fine">{single?'这段记忆只用于当前对话，不与其他对话共享。':'本项目中的所有对话都能使用这段记忆。主 Agent 也可以提议追加，经你确认后保存。'}
        记忆会从下一轮起发给所选模型，压缩历史后仍保留。请勿填写凭据。</p>
      <div className="actionrow"><small className="minor">{num(text.length)} / 4,000 字</small>
        <button className="btn primary" onClick={save}>保存</button></div>
    </>}
  </>
}
function Memory({s,act,notify,draft}){
  const {used,size,source,percent,c,retained,delta,live,compression}=capacity(s,draft),compact=s.compact!==false
  const {history,loop}=budgets(size)
  const busy=!s.chat||s.pool.some(j=>j.id===s.chat)
  async function compress(reset){
    if(await act('compactHistory',{id:s.chat,turn:s.current.turns.at(-1).id,model:s.models[s.provider],reset}))
      notify(reset?'已还原本对话的历史':'已压缩本对话的历史')
  }
  return <>
    <h3>上下文窗口</h3>
    <div className="box"><div className="split"><b>{displayModel(s.models[s.provider],effortFor(s).meta)}</b><span>{percent}%</span></div>
      <progress value={used} max={size}/><div className="split muted"><span>{live?'本轮占用估算':'下次输入估算'} {num(used)}</span><span>{num(size)} · {source}</span></div>
      <p className="fine">保留的历史 {num(retained)} · 草稿 +{num(delta)} · 剩余约 {num(Math.max(0,size-used))} Token</p>
      {c?.actual>0&&<p className="fine">最近一次主模型 API 用量 · 输入 {num(c.actual)}{c.output!=null&&<> · 输出 {num(c.output)}</>}</p>}
      <details><summary>用量怎么算</summary>
        <p className="fine">下次输入按保留的问答、记忆、草稿和已知工具说明估算。发送时还会计入附件和技能。剩余空间包含输出预留，实际用量以服务商为准。</p>
      </details>
      <hr/><label className="toggle"><input type="checkbox" checked={compact} onChange={e=>act('memory',{project:s.project,compact:e.target.checked})}/>接近容量时自动压缩</label>
      <p className="fine">输入预计超过 {num(history)} Token 时，在本机摘录早期问答。任务中接近 {num(loop)} Token 时，优先缩短较早的工具结果。</p>
      <p className="fine">压缩只影响本对话发给模型的历史。重启或换模型后仍沿用摘录，聊天原文保留。还原后如超出预算，自动压缩仍可生效。</p>
      {compression&&<>
        <p className="fine">已压缩 {compression.count} 轮 · 其中省略 {compression.omitted} 轮</p>
        {compression.after!=null&&<p className="fine">最近压缩前后 · 历史估算 {num(compression.before)} → {num(compression.after)} Token</p>}
        {compression.summary&&<details><summary>查看实际摘录</summary><pre className="summaryBody">{compression.summary}</pre></details>}
      </>}
      {c?.toolCut&&<p className="fine">最近缩短工具结果前后 · 输入估算 {num(c.toolCut.before)} → {num(c.toolCut.after)} Token</p>}
      <div className="inline" style={{flexWrap:'wrap',marginTop:10}}>
        <button className="btn" disabled={busy} onClick={()=>compress(false)}>立即压缩</button>
        {(compression||s.current?.forceCompact)&&<button className="btn" disabled={busy} onClick={()=>compress(true)}>还原完整历史</button>}
      </div>
    </div>
    <Notes key={[s.project,s.standalone,s.chat].join('|')} s={s} act={act} notify={notify}/>
    {!s.standalone&&<SourceFinder s={s} key={JSON.stringify([s.project,s.chat,s.lookupEpoch])}/>}
  </>
}
const ymd=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
function Usage(){
  const [rows,R]=useState([]),[range,N]=useState(14),[day,D]=useState(ymd(new Date())),[vendor,V]=useState('all')
  useEffect(()=>{const load=()=>call('metrics').then(R).catch(()=>{});load();const id=setInterval(load,5000);return()=>clearInterval(id)},[])
  const displayed=rows.filter(r=>vendor==='all'||vendor===r.provider)
  const days=Array.from({length:range},(_,i)=>{const d=new Date();d.setDate(d.getDate()+i+1-range);return ymd(d)})
  const totals=date=>displayed.filter(r=>r.date===date).reduce((a,r)=>({i:a.i+r.input,o:a.o+r.output,c:a.c+r.calls}),{i:0,o:0,c:0})
  const t=totals(day),peak=Math.max(1,...days.map(k=>totals(k).i+totals(k).o))
  return <>
    <div className="split"><h3>每日 Token</h3><div className="inline"><select aria-label="统计服务商" value={vendor} onChange={e=>V(e.target.value)}><option value="all">全部平台</option>
      {Object.keys(providers).map(p=><option key={p} value={p}>{providers[p].title}</option>)}</select>
      <select aria-label="统计周期" value={range} onChange={e=>N(+e.target.value)}>{[7,14,30].map(n=><option key={n} value={n}>近 {n} 天</option>)}</select></div></div>
    <div className="statCards">{[['输入',t.i],['输出',t.o],['模型请求',t.c]].map(([k,v])=><div key={k}><small>{k}</small><b>{num(v)}</b></div>)}</div>
    <div className="box">
      <div className="split"><b>{day}</b><small>合计 {num(t.i+t.o)}</small></div>
      <div className="bars">{days.map(k=>{const {i,o}=totals(k);return <button key={k} title={k+' · '+num(i+o)} aria-label={k} onClick={()=>D(k)} className={day===k?'selected':''}>
        <span style={{height:o/peak*98+'%'}}/><span style={{height:i/peak*98+'%'}}/></button>})}</div>
      <div className="split"><small>{days[0]}</small><small>🟠 输入　🟣 输出</small><small>今天</small></div>
    </div>
    <div className="sectionTop"><h3>请求明细</h3><input aria-label="统计日期" type="date" value={day} onChange={e=>D(e.target.value)}/></div>
    {displayed.filter(r=>r.date===day).map((r,i)=><div className="metricRow" key={i}><Logo id={r.provider}/><div><b>{displayModel(r.model)}</b> · {r.role==='worker'?'子':'主'} Agent
      <small>输入 {num(r.input)} · 缓存 {num(r.cached)} · 输出 {num(r.output)}{r.reasoning?' · 思考 '+num(r.reasoning):''}{r.unknown?' · 未返回用量 '+r.unknown+' 次':''}</small></div><div className="spacer"/>{num(r.calls)} 次</div>)}
    {!t.c&&<p className="fine">当天暂无记录</p>}
    <p className="fine">按本机日期统计此版本起模型返回的聊天用量。缓存包含在输入中，思考包含在输出中。语音和未返回用量的请求不计入 Token 合计。</p>
  </>
}
const tabs=[['general','常规',Settings,Preferences],['profile','个人资料',Users,Personal],['accounts','关联账号',Link2,AccountSettings],['wall','工作区壁纸',Photo,WallpaperGallery],['team','Agent 协作',Users,Team],['policy','项目权限',ShieldCheck,Policy],['memory','记忆与上下文',Brain,Memory],['voice','语音',AudioLines,VoiceSettings],['usage','用量统计',ChartColumn,Usage]]
export function Studio(props){
  const [tab,T]=useState(props.tab||'general')
  const Body=tabs.find(t=>t[0]===tab)[3]
  const single=['team','usage','memory','voice','policy'].includes(props.tab)
  return <Dialog title={single?tr(tabs.find(t=>t[0]===tab)[1]):tr('设置')} close={props.close} styleName={single?'studio pref single':'studio pref'}>
    <div className="studioLayout">
      {!single&&<div className="studioNav">{tabs.map(([k,n,Icon])=><button key={k} className={tab===k?'sel':''} onClick={()=>T(k)}><I icon={Icon}/>{n}</button>)}</div>}
      <div className="studioPane" key={tab+props.s.project+(tab==='accounts'?'':teamKey(props.s))}><Body {...props} tabTo={T}/></div>
    </div>
  </Dialog>
}
const rules={once:'一次',day:'每天',work:'周一至周五',hour:'每小时',week:'每周'}
const templates=[
  ['每日天气','查询上海今天的天气','day'],
  ['项目巡检','检查项目的主要模块和待办，列出风险和建议。只读检查，不修改文件。','work'],
  ['每周回顾','回顾本项目的进展、待解决问题和下周优先事项，不确定的内容单独列出。','week'],
  ['一次提醒','请提醒我核对项目的待办和完成情况。','once']
]
function taskTemplate(title,prompt,rule){
  // The weather parser must see the original command in every UI language.
  const city=forecastCity(prompt)
  return {title:tr(title),prompt:city?prompt:tr(prompt),rule,config:{mode:'read',weatherCity:city}}
}
function targetRights(s,chat,project){
  if(!chat)return {source:s.policies?.[project]?.writes?'project':undefined}
  return s.timerTargets?.[chat]||{unavailable:true}
}
const accessLabel=key=>tr(({read:'只读分析',ask:'逐项确认',write:'普通文件自动写入，命令仍需确认',weather:'自动查询，无需逐次确认'})[key])
function ScheduleAccess({s,row}){
  const c=row.config,who=row.createdBy,target=targetRights(s,c.chat,c.project)
  const grant=c.timerGrant||'project'
  const {saved,effective:kind}=timerPolicy(c,c.phonePlan&&c.phoneGrant&&target.paired?{...target,source:"paired"}:target)
  return <div className="fine wrap">
    <b>{tr('计划权限')} · {target.unavailable?tr('对话已移除'):accessLabel(kind)}</b>
    {saved!==kind&&!target.unavailable&&<span className="warm"> · {tr('当前权限已变更。')}</span>}
    <div>{!who?tr('创建来源未知'):who.origin==='desktop'?tr('手动创建'):
      <>{tr(who.origin==='phone'?'手机发起':'模型提议')} · {providers[who.provider]?.brand} {displayModel(who.model)}</>}
      {kind==='write'?' · '+tr(grant==='project'?'项目权限':'对话授权'):''}</div>
    <details>
      <summary>{tr('权限详情')}</summary>
      <div>{tr('保存的权限')} · {accessLabel(saved)}{saved==='write'?' · '+tr(grant==='project'?'项目权限':'对话授权'):''}</div>
      {who?.at&&<div>{moment(who.at)} · {providers[who.provider]?.brand} {displayModel(who.model)}</div>}
      {saved==='weather'?<div>Open-Meteo · {c.weatherCity}</div>:<>
        {c.phonePlan&&<div>{tr('手机发起')} · TXT / MD / CSV / TSV / RST</div>}
        <div>{tr('子 Agent')} · {c.team?.enabled?tr('已启用'):tr('关闭')}</div>
        <div>{tr('浏览器')} / {tr('终端')} · {c.phonePlan||kind==='read'||target.unavailable?tr('关闭'):tr('逐项确认')}</div>
      </>}
      <div>{tr('定时任务不能控制屏幕，也不能继续创建计划。')}</div>
    </details>
    {kind==='write'&&<div>{tr('仅限项目内普通文档及部分源码，不含命令、网页操作或屏幕控制。')}</div>}
  </div>
}
function Plan({s,act,form,back}){
  const init=form.config||{}
  const [prompt,setPrompt]=useState(form.prompt||'')
  const city=forecastCity(prompt)
  const paused=form.next&&!form.enabled
  const [project,F]=useState(init.project||s.project),[chat,C]=useState(init.chat||(!init.project&&s.standalone?s.chat:'')||'')
  const [provider,P]=useState(init.provider||s.provider),[model,M]=useState(init.model||s.models[provider]),[mode,G]=useState(init.mode||s.mode)
  const missing=chat&&!s.history.some(c=>c.id===chat&&c.project===project&&!c.archived)
  const independent=new Map()
  for(const c of s.history)if(c.standalone&&(!independent.has(c.project)||c.id===chat))independent.set(c.project,c)
  if(s.standalone&&!independent.has(s.project))independent.set(s.project,null)
  const standalone=independent.has(project)
  const config={...s,project,standalone,provider,models:{...s.models,[provider]:model}}
  const target=targetRights(s,chat,project)
  const canInherit=!!target.source&&!target.read
  const effectiveMode=city||target.read?'read':mode
  const sameGrant=init.project===project&&init.chat===(chat||null)&&(init.timerGrant||'project')===target.source
  const efforts=effortFor(config)
  const levels=scheduleLevels(efforts,provider,s.localService,city)
  const preferred=init.model===model?init.effort:efforts.value
  const models=[...new Set([s.models[provider],...(s.catalog[provider]?.items||[]).map(r=>r.id)])]
  const setProvider=p=>{P(p);M(s.models[p])}
  const [busy,A]=useState(false)
  const [date]=useState(()=>{const d=new Date(form.next>Date.now()?form.next:Date.now()+3600000);return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)})
  return <form className="plan" onSubmit={async e=>{
    e.preventDefault()
    const data=Object.fromEntries(new FormData(e.currentTarget))
    A(true)
    try{
      if(await act('schedule',{...data,project,provider,model,mode:effectiveMode,weatherCity:city,chat,id:form.id,time:Date.parse(data.time),scope:scope(s)}))back()
    }finally{A(false)}
  }}>
    <div className="planBody">
      <input className="planName" name="title" aria-label="任务名称" placeholder="给任务起个名字" required maxLength={56} defaultValue={form.title||''} autoFocus/>
      <textarea name="prompt" aria-label="任务内容" placeholder="描述每次要做什么，以及怎样判断完成…" required maxLength={18000} value={prompt} onChange={e=>setPrompt(e.target.value)}/>
      {city?<p className="fine">{tr('保存即允许每次向 Open-Meteo 查询「{city}」及对应坐标。仅供非商业用途，不附带对话历史。').replace('{city}',()=>city)}</p>:
        (init.weatherCity||weatherTopic(prompt))&&<p className="warm">请指定城市，例如「查询上海今天的天气」。</p>}
      {missing&&<p className="danger">目标对话已移除或归档，请重新选择。</p>}
      <section className="planGrid">
        <label>项目或独立对话<select aria-label="任务位置" value={project} title={project} onChange={e=>{
          const p=e.target.value,c=independent.get(p)
          F(p);C(c?.id||'')
          if(c&&c.provider!==provider)setProvider(c.provider)
        }}>
          {s.projects.map(p=><option key={p} value={p} title={p}>{projectName(s,p)}</option>)}
          {[...independent].map(([p,c])=><option key={p} value={p} title={p}>独立对话 · {c?.title||'新对话'}</option>)}
          {!standalone&&!s.projects.includes(project)&&<option value={project} disabled>目录已移除，请重新选择</option>}
        </select></label>
        <label>发送到<select aria-label="目标对话" value={chat} onChange={e=>{
          const id=e.target.value;C(id)
          const p=s.history.find(c=>c.id===id)?.provider
          if(p&&p!==provider)setProvider(p)
        }}><option value="">每次新建对话</option>
          {missing&&<option value={chat} disabled>请重新选择对话</option>}
          {s.history.filter(r=>r.project===project&&!r.archived).map(r=><option key={r.id} value={r.id}>{r.id===s.chat?'当前 · ':''}{r.title} · {providers[r.provider].brand}</option>)}</select></label>
        <label>频率<select name="rule" defaultValue={form.rule||'once'}>{Object.entries(rules).map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>
        <label>{form.id?'下次执行':'首次执行'} · {zoneName()}<input required name="time" type="datetime-local" defaultValue={date}/></label>
      </section>
      <section className="planGrid">
        <label>平台{chat?' · 跟随对话':''}<select name="provider" value={provider} disabled={!!chat} onChange={e=>setProvider(e.target.value)}>
          {Object.entries(providers).map(([k,p])=><option value={k} key={k}>{p.brand}</option>)}</select></label>
        <label>模型<select aria-label="任务模型" value={model} onChange={e=>M(e.target.value)}>{models.map(k=><option value={k} key={k}>{displayModel(k)}</option>)}</select></label>
        <label>权限<select aria-label="计划权限" disabled={!!city||!!target.read} value={effectiveMode} onChange={e=>G(e.target.value)}>{Object.entries(modes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>思考<select name="effort" key={provider+model+levels.join()} defaultValue={levels.includes(preferred)?preferred:levels[0]}>{levels.map(v=><option value={v} key={v}>{effortLabels[v]}</option>)}</select></label>
      </section>
      {!city&&teamFor(config).enabled&&<label className="toggle"><input name="collab" type="checkbox" defaultChecked={!!init.team?.enabled}/>使用该模型的协作配置</label>}
      {provider==='relay'&&<div className="fine"><code>{s.relay}</code></div>}
      {provider==='local'&&<div className="fine">本机接口 <code>{localEndpoint(s.localService).url}</code></div>}
      {!city&&target.read&&<p className="fine">{tr('对话授权')} · {tr('只读分析')}</p>}
      {!city&&effectiveMode==='review'&&(canInherit?<div>
        <label className="toggle"><input key={JSON.stringify([project,chat,target.source])} name="writes" type="checkbox" defaultChecked={!form.id||sameGrant&&!!init.policy?.writes}/>
          {tr(target.source==='project'?'项目权限':'对话授权')} · {tr('普通文件自动写入，命令仍需确认')}</label>
        <p className="fine">{tr('仅限项目内普通文档及部分源码，不含命令、网页操作或屏幕控制。')}</p>
      </div>:<p className="fine">{tr('修改文件和运行命令前询问')}</p>)}
      {!levels.length&&<p className="danger">{city&&provider==='local'?'本机模型不支持工具调用。':'此模型没有安全的思考档位，请更换。'}</p>}
      <p className="fine wrap">{project}</p>
      {city?<p className="fine">仅查询指定城市。{chat?'结果发回此对话。':'每次新建对话。'}云端模型按用量计费。</p>:
        <p className="fine">{chat?'续接时会使用这段对话的历史和专用记忆。':'每次在同一目录新建对话。'}{!standalone&&'任务可用项目共享记忆。'}跳过方案提问，命令仍需确认。云端按用量计费。</p>}
      {!!paused&&<p className="fine">保存后保持暂停，需要时点「恢复」。</p>}
    </div>
    <footer><button type="button" className="btn" onClick={back}>取消</button><button className="btn primary" disabled={busy||!!missing||!levels.length||!models.includes(model)||(!standalone&&!s.projects.includes(project))}>{paused?'保存修改':form.id?'保存并启用':'启用任务'}</button></footer>
  </form>
}
export function Timetable({s,act,close,initial}){
  const [form,F]=useState(initial||null),[remove,R]=useState(null),[filter,T]=useState('全部')
  const timer=(id,op)=>act('timer',{id,op})
  const rows=s.timers.filter(r=>filter==='全部'||(filter==='已启用'?r.enabled:!r.enabled))
  return <Dialog title={form?form.id?'编辑定时任务':'新建定时任务':'定时任务'} close={close} styleName="plans">
    {form?<Plan {...{s,act,form}} back={()=>{T('全部');F(null)}}/>:<>
      <div className="planToolbar">
        {['全部','已启用','未启用'].map(t=><button key={t} className={filter===t?'sel':''} onClick={()=>T(t)}>{t}</button>)}
        <div className="spacer"/><button className="btn primary" aria-label="添加定时任务" onClick={()=>F({})}><Plus size={16}/>新建任务</button>
      </div>
      <div className="planList">
        {rows.map(r=><article key={r.id}>
          <div className="split"><div className="inline"><i className={'dot '+(r.enabled?'on':'')}/><b className="truncate">{r.title}</b></div>
            <span className="inline"><button className="link" onClick={()=>F(r)}>编辑</button>
              <IconBtn icon={Play} label="立即运行" onClick={()=>timer(r.id,'run')}/>
              {r.next&&<IconBtn icon={r.enabled?Pause:Clock} label={r.enabled?'暂停':'恢复'} onClick={()=>timer(r.id,'toggle')}/>}
              <IconBtn icon={Trash2} label="删除定时任务" onClick={()=>R(r.id)}/></span></div>
          <div className="fine">{rules[r.rule]}　{r.enabled?'下次 '+moment(r.next):r.next?'已暂停 · '+moment(r.next):'已结束'} · {r.zone||zoneName()}　{tr('执行模型')} · {providers[r.config.provider]?.brand} {displayModel(r.config.model)} · {effortLabels[r.config.effort]}</div>
          <div className="fine truncate" title={r.config.project}>{projectName(s,r.config.project)}　/　{r.config.chat?s.history.find(c=>c.id===r.config.chat)?.title||'对话已移除':'新对话'}</div>
          <ScheduleAccess s={s} row={r}/>
          {r.config.weatherCity?<div className="fine">{r.config.weatherCity} · Open-Meteo · {tr('自动查询，无需逐次确认')}</div>:
            weatherTopic(r.prompt)&&<button className="link" onClick={()=>F(r)}>{tr('编辑')} · Open-Meteo {forecastCity(r.prompt)}</button>}
          {(r.note||r.history[0]?.error)&&<p className="warm">{tr(r.note||r.history[0]?.error)}</p>}
          <details><summary>任务说明与记录　{r.history.length}　{agentStatus[r.history[0]?.status]}</summary><p className="wrap">{r.prompt}</p>
            <small className="fine">编号 {r.id}{r.config.weatherCity&&' · Open-Meteo'}</small>
            {r.history.map((h,i)=><button className="historyLine" disabled={!s.history.some(c=>c.id===h.chat)} key={i} onClick={()=>{act('open',{id:h.chat});close()}}>
              {moment(h.time)} · {agentStatus[h.status]}{h.permission?' · '+accessLabel(h.permission):''} {tr(h.error||'')}<ArrowUpRight size={14}/></button>)}</details>
          {remove===r.id&&<div className="split"><small>保留已生成的对话。</small><button className="link" onClick={()=>R(null)}>取消</button><button className="btn danger" onClick={()=>timer(r.id,'remove')}>移除计划</button></div>}
        </article>)}
        {!rows.length&&<div className="planEmpty"><CalendarClock size={30} strokeWidth={1.5}/><h3>{filter==='全部'?'让 Agent 定期处理任务':'没有'+filter+'的任务'}</h3>
          <p className="fine">从模板开始，或直接在对话中描述时间和要做的事。</p>
          <div>{templates.map(([title,prompt,rule])=><button className="btn" key={title} onClick={()=>F(taskTemplate(title,prompt,rule))}>{tr(title)}</button>)}</div>
        </div>}
      </div>
      <p className="fine">由本机运行，托盘驻留时继续。退出、休眠或对话忙时跳过，不补跑。失败后可点「立即运行」。</p>
    </>}
  </Dialog>
}
