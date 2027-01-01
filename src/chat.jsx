import {unconfirmedTool,returnedTool,mayAffect,hasPluginReceipt,presentedTurn,reviewMessage} from './run-projection.mjs'
import {receiptSummary,receiptArtifactRows,verifiedFileCount} from './receipt-presentation.mjs'
import {directLookup} from './direct-lookup.mjs'
import {BringBack,DecisionList} from './branch-panel.jsx'
import {logicKey} from './logic-runtime.mjs'
import {useMemo,useState,useRef,useLayoutEffect,useEffect,memo} from 'react'
import {I,CopyBtn,IconBtn,basename,call,Logo} from './widgets.jsx'
import {toolName, displayModel,effortLabels} from './providers.mjs'
import {GitFork,FilePenLine,FileText, Search, Terminal, FilePlus, ShieldCheck, Check, X, LoaderCircle, ChevronRight,ArrowDown,Timer, RotateCcw, SquarePen, CircleAlert, CircleStop, FileDiff,Puzzle} from 'lucide-react'
import {diffLines} from 'diff'
import {renderMarkdown} from './markdown.mjs'
import {portrait,agentStatus} from './team.mjs'
import {MediaTags} from './media.jsx'
import {Speak} from './voice-ui.jsx'
import {language,tr} from './i18n.mjs'
import {scope} from './companion-state.mjs'
import {activeAgent,agentKey} from './agent-history.mjs'
import {wordReviewPages} from './word-review.mjs'
import {ProgressMap} from './work-map.jsx'

function localRoute(t){
  if(t.localControl&&!t.requests)return tr('本机操作')
  if(t.studioLocal&&!t.requests)return tr('本机制作')
  return t.intentDraft?tr('意图锁'):directLookup(t)
}
function PluginCheck({item,turn,s,locked,act}){
  const [busy,setBusy]=useState(false),stop=useRef(null)
  const [proof,setProof]=useState('')
  const compare=async restore=>{
    if(busy)return
    setBusy(true);setProof('')
    try{
      const r=await call('comparePluginCopy',{...scope(s),turn:turn.id,call:item.id,restore})
      setProof(r?.matched?'所选副本在核对时与回执一致。':r?.restored?'已另存并核对 '+r.restored:'已取消，未写入。')
    }catch(e){setProof(e.message)}
    finally{setBusy(false)}
  }
  const m=item.mcpTask
  // A quiet, disconnected chat may not render again before the receipt expires.
  const deadline=m.checked?null:m.expires
  const [,refreshExpiry]=useState(0)
  const expired=deadline!=null&&deadline<=Date.now()
  useEffect(()=>{
    if(expired||!Number.isFinite(deadline))return
    let timer
    const update=()=>{
      const remaining=deadline-Date.now()
      if(remaining<=0)refreshExpiry(n=>n+1)
      else timer=setTimeout(update,Math.min(remaining,2147483647))
    }
    update()
    return()=>clearTimeout(timer)
  },[deadline,expired])
  const dispatch=(action,waitId)=>act('checkPluginTask',{...scope(s),turn:turn.id,call:item.id,revision:m.revision,action,waitId})
  const check=async action=>{
    if(busy)return
    if(deadline!=null&&deadline<=Date.now()){refreshExpiry(n=>n+1);return}
    const waitId=action==='watch'?crypto.randomUUID():undefined
    if(waitId)stop.current=()=>dispatch('stopWaiting',waitId)
    setBusy(action)
    try{await dispatch(action,waitId)}
    finally{stop.current=null;setBusy(false)}
  }
  useEffect(()=>()=>{stop.current?.()},[])
  const status=m.checked?({completed:tr('已取回插件结果'),failed:tr('插件任务失败'),cancelled:tr('插件已确认取消'),tool_error:tr('工具返回错误')})[m.status]:
    m.cancel?tr('已请求取消，结果待核对'):m.lookupFailed?tr('插件结果待核对'):m.status==='input_required'?tr('插件等待回复'):m.status==='working'?tr('上次核对时仍在处理'):tr('插件结果待核对')
  return <section className="inspectWrite pluginCheck" aria-busy={!!busy}>
    <header><I icon={Puzzle} size={15}/><b role="status">{busy==='watch'?tr('正在等待插件结果…'):expired?tr('插件记录已过期'):status}</b>
      <small>{item.tool.split('__').slice(2).join('__')} · #{item.id.slice(0,8)}</small>
      {m.checkedAt&&<small>{tr('最后更新')} {new Date(m.checkedAt).toLocaleString(language())}</small>}
    </header>
    {busy==='watch'?<><small>{tr('停止等待不会取消插件任务。')}</small>
      <footer><button type="button" className="btn" onClick={()=>stop.current?.()}>{tr('停止等待')}</button></footer></>:
    m.checked?<>
      {m.cancel&&m.status!=='cancelled'&&<small role="note">{tr('你曾请求取消。插件随后返回了最终状态，已产生的更改仍可能保留。')}</small>}
      <p dir="auto">{item.text}</p><small>{tr('本轮没有自动重试。可发新消息继续。')}</small>
      {(m.cancel||m.status==='cancelled'||m.status==='failed'||m.status==='tool_error')&&
        <footer><button type="button" className="btn" disabled={locked||!!busy} onClick={()=>act('new')}>{tr('新对话')}</button></footer>}
      {s.copyPreview&&m.status==='completed'&&/^DOCX-v1 [a-f0-9]{64} [a-f0-9]{64}$/.test(item.text)&&<>
        <footer><button className="btn" disabled={locked||!!busy} onClick={()=>compare(false)}>核对副本</button>
          <button className="btn" disabled={locked||!!busy} onClick={()=>compare(true)}>撤销到新副本</button></footer>
        <small role="status" className="copyProof">{proof}</small></>}
    </>:
    expired?<>{m.cancel&&<small role="note">{tr('已请求取消，结果待核对')}</small>}
      <small>{tr('插件任务记录已过期，结果未确认。请到插件核对。')}</small></>:
    <>{m.lookupFailed&&<small role="status">{tr('回执核对失败，结果未确认。请到原插件查看，勿重复提交。')}</small>}
      <small>{!m.identified?tr('对话中没有任务编号。先查本机记录，找不到时请到插件核对，勿重复执行。'):
      m.update==='unknown'&&!m.cancel?tr('回复是否送达尚未确认。请先核对进度。'):tr('只核对原任务，不会重复执行。')}</small>
      <footer>
        <button type="button" className="btn" disabled={locked||!!busy} onClick={()=>check(m.identified?'get':'local')}>{busy?tr('正在核对…'):m.identified?tr('核对进度'):tr('查本机记录')}</button>
        {m.status==='working'&&<button type="button" className="btn" disabled={locked||!!busy} onClick={()=>check('watch')}>{tr('等待结果')}</button>}
        {m.status==='input_required'&&!m.cancel&&<button type="button" className="btn" disabled={locked||!!busy} onClick={()=>check('answer')}>{tr('查看问题')}</button>}
        {m.identified&&!m.cancel&&['working','input_required'].includes(m.status)&&
          <button type="button" className="link" disabled={locked||!!busy} onClick={()=>check('cancel')}>{tr('请求取消')}</button>}
      </footer></>}
  </section>
}
function WriteCheck({turn,s,locked,notify}){
  const [proof,result]=useState(null),[busy,setBusy]=useState(false)
  const check=async()=>{
    setBusy(true)
    try{result(await call('inspectWrites',{...scope(s),turn:turn.id}))}
    catch(error){result(null);notify(error.message)}
    finally{setBusy(false)}
  }
  return <section className="inspectWrite">
    <button type="button" className="btn" disabled={busy||locked} onClick={check}><I size={14} icon={Search}/>{tr('只读核对文件')}</button>
    {proof&&<div role="status">
      <small>{tr('最后更新')} {new Date(proof.at).toLocaleTimeString(language())} · {tr('仅比较本项目的文本文件，不会重新执行。')}</small>
      {proof.checked.map(row=><div key={row.id}>
        <span>{turn.items.find(i=>i.id===row.id&&i.kind==='tool')?.summary}</span>
        <b>{row.state==='match'?tr('与写入内容一致'):row.state==='changed'?tr('核验未通过'):tr('待核实')}</b>
      </div>)}
      {!proof.checked.length&&<p>{tr('待核实')}</p>}
    </div>}
  </section>
}

export function ExecutionReceipt({turn:t,history=false}){
  const {valid,total,received,verified,changed,failed,denied,unknown,ambiguous}=receiptSummary(t)
  const signed=valid?receiptArtifactRows(t):[]
  return <details className="executionReceipt">
    <summary aria-label={t.companion?'手机发起 · 执行凭证':'执行凭证'}><ChevronRight size={12}/><span>展开详情</span><span>收起详情</span></summary>
    <div>
      {history?<span>{tr('模型')} · {typeof t.model==='string'?t.model:tr('未提供')}</span>:localRoute(t)?<span>{localRoute(t)} · {tr('未调用模型')}</span>:<span>请求模型 · {t.model} · 思考 {effortLabels[t.effort]||t.effort||'默认'}</span>}
      {!history&&!localRoute(t)&&<span>服务返回型号 · {t.reported?.join('、')||'未提供'}{t.requests?' · 主模型 '+t.requests+' 次回复':''}</span>}
      {t.tokens&&<span>输入 {t.tokens.input.toLocaleString()} · 输出 {t.tokens.output.toLocaleString()} Token</span>}
      {!valid?<span>{tr('结果待核对')}</span>:<>
        {total>0&&<span>{tr('收到回执')} {received} / {total} · {tr('已验证')} {verified}
          {changed?' · '+tr('核验未通过')+' '+changed:''}
          {failed?' · '+tr('失败')+' '+failed:''}
          {denied?' · '+tr('已拒绝')+' '+denied:''}
          {unknown?' · '+tr('结果待核对')+' '+unknown:''}
          {ambiguous?' · '+tr('待核实')+' '+ambiguous:''}</span>}
        {total>0&&<small>{tr('回执只说明工具已返回。文件读回一致才标为已验证。')}</small>}
        {signed.map((f,index)=><span key={index}>
          {tr(f.state==='verified'?'已验证':f.state==='changed'?'核验未通过':'待核实')} · {f.file}
          {f.state==='verified'&&<>{Number.isFinite(f.bytes)?' · '+f.bytes+' B':''}<br/>SHA-256 <code>{f.sha256}</code></>}
        </span>)}
      </>}
      <ProgressMap turn={t} manual history={history}/>
    </div>
  </details>
}

export function Markdown(props){
  return <MarkdownBody {...props} syntax={logicKey('code')} locale={language()}/>
}
const MarkdownBody=memo(function MarkdownBody({value,peek}){
  return <div className="markdown" dangerouslySetInnerHTML={{__html:renderMarkdown(value)}} onKeyDown={e=>{
    if(e.target.matches('span.docRef')&&['Enter',' '].includes(e.key)){e.preventDefault();e.target.click()}
  }} onClick={e=>{
    const doc=e.target.closest('span.docRef');if(doc)peek?.(doc.title)
    const button=e.target.closest('.snippet button')
    if(button?.hasAttribute('aria-expanded')){
      const box=button.closest('.snippet').lastElementChild
      box.hidden=!box.hidden
      button.setAttribute('aria-expanded',String(!box.hidden))
      button.title=tr(box.hidden?'展开':'折叠')
      button.textContent=box.hidden?'▸':'▾'
      return
    }
    if(button)call('copy',{text:button.closest('.snippet').querySelector('code').textContent}).then(()=>{
      button.textContent=tr('已复制');setTimeout(()=>button.textContent=button.dataset.copy,1300)
    })
  }}/>
})

const ico={Write:FilePlus,Edit:FilePenLine,Bash:Terminal,Glob:Search,Grep:Search,Read:FileText,CreateOffice:FileText}
export function Changes({patch}){
  if(patch.wordSections)return <WordReview patch={patch} key={patch.digest}/>
  if(patch.wordSectionsReceipt)return <p className="fine">{wordReviewLabel(patch.wordSectionsReceipt)}</p>
  return <TextChanges patch={patch}/>
}
const wordReviewLabel=({chapters,paragraphs})=>tr('Word 分章：{chapters} 章，共 {paragraphs} 段').replace('{chapters}',String(chapters)).replace('{paragraphs}',String(paragraphs))
function WordReview({patch}){
  const pages=useMemo(()=>wordReviewPages(patch.after),[patch.after]),[page,P]=useState(0)
  return <section className="changes wordReview">
    <div><I icon={FileText} size={15}/>{wordReviewLabel(patch.wordSections)}</div>
    <pre key={page} tabIndex={0} translate="no">{pages[page]}</pre>
    {pages.length>1&&<nav aria-label={tr('预览分页')}>
      <button type="button" className="btn" disabled={page===0} onClick={()=>P(n=>Math.max(0,n-1))}>{tr('上一页')}</button>
      <span aria-live="polite">{page+1} / {pages.length}</span>
      <button type="button" className="btn" disabled={page===pages.length-1} onClick={()=>P(n=>Math.min(pages.length-1,n+1))}>{tr('下一页')}</button>
    </nav>}
  </section>
}
function TextChanges({patch}){
  const {before,after,replaceAll}=patch
  const diff=useMemo(()=>diffLines(before||'',after,{timeout:150})||[{removed:true,value:before||''},{added:true,value:after}],[before,after])
  const count=kind=>diff.filter(d=>d[kind]).reduce((sum,d)=>sum+(d.count||d.value.split('\n').length),0)
  return <div className="changes">
    <div><I icon={FileDiff} size={15}/>{before==null?'新建文件':replaceAll?'替换全部匹配':'内容差异'}<b className="pos">+{count('added')}</b><b className="neg">−{count('removed')}</b></div>
    <pre>{diff.map((d,i)=><span key={i} className={d.added?'added':d.removed?'removed':''}>{d.value.replace(/\n$/,'').split('\n').map(x=>(d.added?'+ ':d.removed?'− ':'  ')+x).join('\n')}</span>)}</pre>
  </div>
}
function AskUserCard({q,act,chat,turn,replies}){
  const [draft,D]=useState(replies.get(q.callId)?.text||''),[busy,B]=useState(false)
  const [now,N]=useState(Date.now())
  useEffect(()=>{
    if(!q.until)return
    N(Date.now())
    const id=setInterval(()=>N(Date.now()),500);return()=>clearInterval(id)
  },[q.until])
  const target={chat,turn,id:q.callId}
  async function respond(kind,choice){
    if(busy||kind==='submit'&&!draft.trim())return
    B(true)
    try{
      if(kind==='choose')await act('permission',{...target,choice})
      else await act('replyQuestion',{...target,kind,...(kind==='submit'?{text:draft}:{})})
    }finally{B(false)}
  }
  const status=q.remaining!=null?tr('倒计时已暂停'):q.until?
    tr('{seconds} 秒后选择推荐项').replace('{seconds}',Math.max(0,Math.ceil((q.until-now)/1000))):tr('等待选择')
  return <div className="approval askCard" role="region" aria-label="方案选择">
    <div className="split"><b>方案选择</b><small>{status}</small></div>
    <div className="reviewScroll" key={q.editing?'write':'choose'}>
      <p className="wrap">{q.summary}</p>
      {!q.editing&&q.options.map((name,i)=><button key={i} disabled={busy} className="answerBtn" onClick={()=>respond('choose',i)}>
        <span>{name}</span>{!i&&<small>推荐</small>}</button>)}
    </div>
    {q.editing&&<textarea autoFocus aria-label="自行填写" rows={2} maxLength={2000} readOnly={busy}
      placeholder="写下你的答案，请勿填写密钥" value={draft} onChange={e=>{
        const text=e.target.value
        replies.set(q.callId,{id:chat,text});D(text)
      }} onKeyDown={e=>{
        if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing&&e.keyCode!==229){
          e.preventDefault();e.stopPropagation();respond('submit')
        }
      }}/>}
    <div className="actionrow">
      <button className="link" title="停止本轮和所有子 Agent" onClick={()=>act('stop',{id:chat})}>停止任务</button>
      {q.editing?<><button className="btn" disabled={busy} onClick={()=>respond('back')}>返回选项</button>
      <button className="btn primary" disabled={busy||!draft.trim()} title="Ctrl + Enter" onClick={()=>respond('submit')}>提交回答</button></>:
        <button className="btn" disabled={busy} onClick={()=>respond('edit')}><FilePenLine size={15}/>自行填写</button>}
    </div>
  </div>
}
export function Approval({q,act,more,chat,turn,grant,replies}){
  const [wait,setWait]=useState(false)
  async function answer(yes){
    setWait(true)
    try{await act('permission',{chat,turn,id:q.callId,yes})}finally{setWait(false)}
  }
  if(q.tool==='AskUser')return <AskUserCard {...{q,act,chat,turn,replies}}/>
  return <div className="approval" role="region" aria-label="等待确认">
    <div className="inline"><I icon={ShieldCheck}/><b>{language()==='zh-CN'?'是否允许':tr('等待确认')+' · '}{q.worker?q.worker+' · ':''}{toolName(q.tool)}{language()==='zh-CN'?'？':''}</b>{more>0&&<span className="minor">+{more}</span>}</div>
    <div className="reviewScroll" tabIndex={0}>
    {q.requestedBy&&<p className="fine wrap">{tr('主 Agent {lead} 代 {agent} 申请授权').replace('{lead}',()=>q.lead).replace('{agent}',()=>q.requestedBy)}</p>}
    <pre className="subject">{q.summary}</pre>
    {q.skillBody&&<details><summary>本轮模型会收到技能全文</summary><pre className="subject" translate="no">{q.skillBody}</pre></details>}
    {q.webOrigin&&<p className="fine wrap"><b>{q.webOrigin}</b>{' · '}本轮授权允许主 Agent 在当前标签页读取、填写、点击和提交。可随时撤销。</p>}
    {q.patch&&<Changes patch={q.patch}/>}
    {q.tool==='Bash'&&<p className="fine">命令将以当前 Windows 账户权限运行，可能访问项目外的文件或网络。</p>}
    {q.account?<p className="fine wrap"><b translate="no">{q.account}</b> · 本轮模型将收到上述查询结果。仅允许这一次。</p>:q.tool.startsWith('mcp__')&&<p className="fine">参数将传递给插件。请确认该操作及它涉及的数据。</p>}
    </div><div className="actionrow">
      <button className="link" title="停止本轮和所有子 Agent" onClick={()=>act('stop',{id:chat})}>停止任务</button>
      <button className="btn" disabled={wait} onClick={()=>answer(false)}>拒绝</button>
      {q.webOrigin&&<button className="btn" disabled={wait} onClick={()=>act('approveWeb',{chat,turn,id:q.callId})}>本轮允许此网站</button>}
      {q.rememberable&&<button className="btn" disabled={wait} onClick={()=>grant({chat,turn,id:q.callId,summary:q.summary,tool:q.tool,method:!!q.methodKey,linked:q.linked,roots:q.roots})}>始终允许…</button>}
      <button className="btn primary" disabled={wait} onClick={()=>answer(true)}>允许一次</button>
    </div>
  </div>
}

export function Tool({item:x,running,child=false}){
  const [open,O]=useState(false)
  const success=returnedTool(x),active=!x.done&&!x.end&&running
  return <details className="tool" onToggle={e=>O(e.currentTarget.open)}>
    <summary>
      <I icon={ico[x.tool]||Puzzle} size={16}/><span>{x.worker&&!child?x.worker+' · ':''}{toolName(x.tool)}</span><code className="truncate" title={x.summary}>{x.summary}</code>
      <Duration start={x.start} end={x.end} live={active}/>
      {active?<I icon={LoaderCircle} size={14} className="spin"/>:success?<I icon={Check} size={14} className="pos"/>:<span className="minor">{x.denied?'已拒绝':unconfirmedTool(x)?tr('结果待核对'):x.done?'未成功':'已中止'}</span>}
      <I icon={ChevronRight} size={14} className="expand"/>
    </summary>
    {open&&<div>
      {x.assisted?<small>本机规则已批准笔记改动</small>:(x.automatic||x.granted)&&<small>已使用记住的授权</small>}<pre>{x.summary}</pre>
      {x.patch&&<Changes patch={x.patch}/>}
      {x.text&&<pre className="toolOutput">{x.text}</pre>}
    </div>}
  </details>
}
const clocks=new Map()
function clock(ms){
  const secs=Math.max(0,Math.round(ms/1000))
  const locale=language()
  if(!clocks.has(locale))clocks.set(locale,new Intl.DurationFormat(locale,{style:'short',secondsDisplay:'always'}))
  return clocks.get(locale).format({minutes:Math.floor(secs/60),seconds:secs%60})
}
function Elapsed({since}){
  const [time,setTime]=useState(Date.now())
  useEffect(()=>{const id=setInterval(()=>setTime(Date.now()),1000);return()=>clearInterval(id)},[])
  return <span className="elapsed">{clock(time-since)}</span>
}
export function Duration({start,end,live}){
  if(!start)return null
  return end?<span className="elapsed">{clock(end-start)}</span>:live?<Elapsed since={start}/>:null
}
function Activity({t,running,peek,showAgents}){
  // Remember a manually expanded run log across re-renders and conversation
  // switches instead of folding it again every time.
  const logKey='techcode.runLog.'+t.id
  const [open,O]=useState(()=>{try{return localStorage.getItem(logKey)==='1'}catch{return false}})
  const tools=t.items.filter(x=>x.kind==='tool'),workers=t.workers||[]
  const replies=t.items.filter(item=>item.kind==='text'&&item.content?.trim())
  if(!tools.length&&!workers.length)return t.items.map((item,i)=><Markdown value={item.content||''} peek={peek} key={i}/>)
  const latest=tools.at(-1)
  return <>
    <details className="runLog" open={open} onToggle={e=>{
      const value=e.currentTarget.open
      O(value)
      try{localStorage.setItem(logKey,value?'1':'0')}catch{}
    }}>
      <summary><I icon={ChevronRight} size={13} className="chevron"/>
        <span>执行记录</span><Duration start={t.start||t.at} end={t.end} live={running}/>
        {running&&latest?<span className="truncate">{toolName(latest.tool)} · {latest.summary}</span>:<small>{tools.length} · {tr('工具调用')}</small>}
      </summary>
      {open&&<div>{tools.map((item,i)=><Tool item={item} running={running} key={item.id||i}/>)}
        {workers.map(w=><button key={w.name} className="agentShortcut" onClick={()=>showAgents(agentKey(t,w))}>
          <img src={portrait(w.avatar)}/><b>{w.name}</b><span className="truncate">{w.task}</span><small>{agentStatus[w.status]}</small><Duration start={w.start} end={w.end} live={activeAgent(w)}/>
        </button>)}
      </div>}
    </details>
    {!!workers.length&&<button className="turnAgents" onClick={()=>showAgents(workers.length===1?agentKey(t,workers[0]):null,t.id)}>
      <span className="agentFaces">{workers.slice(0,4).map(w=><img key={w.name} src={portrait(w.avatar)}/>)}</span>
      子 Agent · {workers.filter(w=>w.status==='done').length}/{workers.length} {tr('已完成')}
      {workers.some(w=>w.status==='error')&&<span className="warm">{tr('失败')} {workers.filter(w=>w.status==='error').length}</span>}
      {workers.some(w=>w.status==='stopped')&&<span>{tr('已停止')} {workers.filter(w=>w.status==='stopped').length}</span>}
      {running&&workers.some(activeAgent)&&' · '+tr('执行中')+' '+workers.filter(activeAgent).length}<I icon={ChevronRight} size={14}/>
    </button>}
    {replies.map((item,i)=><Markdown key={item.id||i} value={item.content} peek={peek}/>)}
  </>
}
function Turn({s,t:source,previewMedia,learn,peek,onPlan,provider,edit,locked,pending,job,act,notify,showAgents}){
  const t=presentedTurn(source)
  const [revision,setRevision]=useState(null),sending=useRef(false)
  const active=useRef(null)
  useLayoutEffect(()=>{
    const key={project:s.project,thread:s.chat,turn:t.id}
    active.current=key
    return ()=>{active.current=null}
  },[s.project,s.chat,t.id])
  const openIntent=async()=>{
    const key=active.current
    if(!key||sending.current)return
    sending.current=true
    try{
      const info=await call('reviewDesk',{action:'fromTurn',...key})
      if(active.current===key)peek(info.name,{...key,...info})
    }catch(e){if(active.current===key)notify(e.message)}
    finally{sending.current=false}
  }
  const wordDraft=/^\/分章写Word\s/iu.test(t.prompt)&&!t.companion&&!t.inserts?.length&&
    (t.wordProgress?.saved>0||t.items.some(i=>i.done&&!i.failed&&i.patch&&['Edit','Write'].includes(i.tool)&&/^techcode-drafts[\\/]w-/.test(i.summary)))
  const retry=async prompt=>{
    if(sending.current||locked)return
    sending.current=true
    try{
      if(await act('retryTurn',{...scope(s),turn:t.id,prompt}))setRevision(null)
    }finally{sending.current=false}
  }
  const queued=t.status==='queued'
  const running=t.status==='running'||queued
  const reply=t.items.filter(i=>i.kind==='text').map(i=>i.content).join('\n\n')
  const last=t.items.at(-1)
  const studio=t.studioProgress
  const label=studio&&({outline:'正在撰写演示稿',storyboard:'正在编排视频分镜',repair:'正在核对并修正内容',layout:'正在排版并回读演示稿',
    localWait:'正在等待本机模型输出，可随时停止',modelWait:'正在等待模型输出，可随时停止',
    revision:'正在核对修订页与原件',explain:'正在梳理讲解思路',narrate:'正在合成本地旁白',encode:'正在生成视频',verify:'正在逐帧核对视频'})[studio.stage]
  const work=queued?tr('已排队')+' · '+tr(job?.reason||'等待执行')
    :job?.status==='stopping'?tr('正在停止'):pending?tr('等待确认')
    :label?tr(label)+(studio.index?' · '+studio.index+' / '+studio.total:'')
    :last?.kind==='tool'&&!last.done?tr(toolName(last.tool)):tr(last?'正在回复':provider==='local'?'等待本机模型响应':'等待模型响应')
  const schedule=t.timer&&s.timers?.find(row=>row.id===t.timer)
  const files=running||t!==source?0:verifiedFileCount(t)
  return <article>
    {t.timer&&<div className="fine" role="note">{tr('定时任务')} · {schedule?
      <>{schedule.title} · {tr(schedule.enabled?'已启用':schedule.next?'已暂停':'已结束')}
        {schedule.enabled&&schedule.next?' · '+tr('下次执行')+' '+new Date(schedule.next).toLocaleString():''}</>:
      t.at?new Date(t.at).toLocaleString():null}</div>}
    <div className="user">
      <MediaTags history={{chat:s.chat,turn:t.id}} media={t.media} preview={m=>previewMedia?.(m,t)}/>
      {!!t.files.length&&<div className="fileTags">{t.files.map(f=><span className="fileTag" title={f} key={f} onClick={()=>{if(!t.originProject||t.originProject===s.project)peek?.(f)}}><I icon={FileText} size={14}/>{basename(f)}</span>)}</div>}
      {!!(t.usedSkills?.length||t.extensions?.length)&&<div className="fileTags">{[...t.extensions||[],...t.usedSkills||[]].map(x=><span className="fileTag" key={x.id}><I icon={Puzzle} size={14}/><span className="truncate">{x.name}</span></span>)}</div>}
      {t.editor?.name&&!t.files.includes(t.editor.name)&&<span className="tabSnapshot" title={t.editor.project+' · '+t.editor.name}>
        <I icon={FileText} size={14}/><span className="truncate" translate="no">{t.editor.name}</span>{t.editor.dirty&&<small>未保存</small>}
      </span>}
      <div className="bubble">{t.prompt}</div>
      <div className="userTools">
        <CopyBtn text={t.prompt}/>
        <IconBtn size={15} icon={SquarePen} label="放回输入框" disabled={locked} onClick={()=>edit(t)}/>
      </div>
    </div>
    <div className="byline"><img className="leadAvatar" src={portrait(t.lead?.avatar)}/><b>{t.lead?.name||'小红'}</b>{localRoute(t)?<><b>{localRoute(t)}</b><span>未调用模型</span></>:<><Logo id={provider}/><b title={t.model}>{displayModel(t.model,{name:t.modelName})}</b>{t.effort&&<span>思考 · {effortLabels[t.effort]||t.effort}</span>}</>}{!running&&t.end&&<span>用时 {clock(t.end-(t.start||t.at))}</span>}</div>
    {!!t.context?.count&&<small>已压缩 {t.context.count} 轮历史 · 可在上下文中查看</small>}
    {t.inserts?.map(item=><div className="steer" key={item.id}><small>{item.used?'已插入':running?'等待插入':'未执行'}</small> {item.editor?.name&&<small title={item.editor.name}>{basename(item.editor.name)}</small>} {item.text}</div>)}
    {t.attempts?.length>0&&<details className="runLog"><summary>{tr('之前的尝试')} · {t.attempts.length}</summary>
      {t.attempts.map(a=><section key={a.id}><b>{a.prompt}</b><Activity t={{...a,workers:[]}} running={false}/>{a.workers?.map(w=><details key={w.round||w.name}><summary>{w.name} · {w.task}</summary><p>{w.result}</p></details>)}{a.error&&<p>{a.error}</p>}</section>)}</details>}
    {!t.studioProgress&&<ProgressMap turn={t}/>}
    <Activity t={t} running={running} showAgents={showAgents} peek={!t.originProject||t.originProject===s.project?peek:null}/>
    {t.intentDraft&&!t.intentSourceMissing&&t.status==='done'&&!t.originProject&&!t.borrowed&&<button className="inline pill intentFromTurn" onClick={openIntent}>
      <I icon={FileDiff} size={15}/>{tr('查看意图锁预览')}
    </button>}
    {t===source&&(!t.originProject||t.originProject===s.project)&&<MediaTags preview={m=>peek(m.name,m.revision)}
      media={t.items.filter(i=>['CreateOffice','CreateVideo'].includes(i.tool)&&i.done&&!i.failed&&i.patch).map(i=>({
        id:i.id,name:i.summary,verifiedParagraphs:i.verifiedParagraphs,verifiedSlides:i.verifiedSlides,video:i.video,
        revision:studio?.stage==='revision'&&i.office&&{readPage:studio.index,source:i.office.sha256}
      }))}/>}
    {t.wordProgress&&t.status!=='done'&&<p className="muted inline wordProgress" role="status">
      <I icon={FileText} size={15}/>{tr('已核对草稿')} · {t.wordProgress.saved} / {t.wordProgress.total} {tr('段')}
    </p>}
    {t.status==='error'&&<div className={t.pluginReconciled&&!t.runNeedsReview?'muted inline':'notice bad'}><I icon={CircleAlert}/>{tr(t.error)}</div>}
    {t.status==='stopped'&&<p className="muted inline"><I icon={CircleStop} size={14}/>{t.items.some(i=>i.mcpTask&&!i.mcpTask.checked&&(!i.done||i.unconfirmed))?
      tr('电脑已停止等待，插件可能仍在运行。'):tr('已停止任务')}</p>}
    {t.runNeedsReview&&t.error!==reviewMessage&&(!t.items.some(i=>i.mcpTask)||t.items.some(i=>i.kind==='tool'&&!i.mcpTask&&
      (!i.done||unconfirmedTool(i))&&!i.denied&&mayAffect(i.tool)))&&
      <div className="notice bad"><I icon={CircleAlert}/>操作结果待核对。请先检查文件或目标应用，再决定是否重试。</div>}
    {t===source&&!running&&!t.transferred&&!t.borrowed&&!t.originProject&&['error','stopped'].includes(t.status)&&
      t.items.filter(i=>i.kind==='tool'&&i.mcpTask?.v===1&&(i.mcpTask.checked||i.unconfirmed||!i.done)).map(i=>
        <PluginCheck key={i.id} item={i} turn={t} s={s} act={act} locked={locked}/>)}
    {t===source&&!running&&['error','stopped'].includes(t.status)&&!t.borrowed&&t.items.some(i=>i.writeIntent)&&
      <WriteCheck key={s.project} turn={t} s={s} notify={notify} locked={locked}/>}
    {running?<div className="working"><span aria-hidden="true" className={queued||pending||job?.status==='stopping'?'dot':'pulseDot'}/>{work}<Elapsed since={t.start||t.at}/></div>:
      <div className="turnFoot">{reply&&<CopyBtn text={reply} label="复制回复"/>}
        {reply&&<Speak text={reply} s={s} notify={notify}/>}
        {!t.omitMemory&&t.status==='done'&&<IconBtn icon={GitFork} size={15} label="从这轮创建对话分支" onClick={()=>act('branch',{id:s.chat,turn:t.id})}/>}
        {s.current.fork?.schema===1&&!t.borrowed&&!t.omitMemory&&t.status==='done'&&<BringBack chat={s.chat} t={t} notify={notify}/>}
        {!t.omitMemory&&t.plan&&t.status==='done'&&s.current.turns.at(-1)===t&&<button className="reviewTask" disabled={locked} title="切到项目修改权限，起草执行指令" onClick={onPlan}>按方案继续…</button>}
        {t.omitMemory&&<small title="保留聊天记录，跳过自动摘要和后续模型上下文">不计入记忆</small>}
        {!t.transferred&&!t.borrowed&&!t.omitMemory&&learn&&t.status==='done'&&<button className="reviewTask" title="验收后可提炼为 Skill" disabled={locked} onClick={()=>learn(t)}>{t.accepted?'✓ 已验收':'验收与复用'}</button>}
        {t.tokens&&<small title={'输入 '+t.tokens.input+' · 输出 '+t.tokens.output}>{(t.tokens.input+t.tokens.output).toLocaleString()} Token</small>}
        {files>0&&<span className="inline"><I icon={FileDiff} size={15}/>已写入 {files} 个文件</span>}
        {['error','stopped'].includes(t.status)&&!t.runNeedsReview&&!hasPluginReceipt(t)&&!t.transferred&&<>
          <button className="link" disabled={locked} onClick={()=>retry(undefined)}><I icon={RotateCcw} size={14}/>{wordDraft&&!t.runNeedsReview?tr('核对并续写'):tr('重试')}</button>
          <button className="link" disabled={locked} onClick={()=>setRevision(t.prompt)}><I icon={SquarePen} size={14}/>{tr('编辑')}</button></>}
      </div>}
    {!running&&t.end&&(t.requests||t.companion||t.artifacts?.length>0)&&<ExecutionReceipt turn={t}/>}
    {!t.runNeedsReview&&revision!==null&&<form className="retryEditor" onSubmit={e=>{e.preventDefault();retry(revision.trim())}}>
      <textarea autoFocus aria-label={tr('编辑原消息')} maxLength={64000} value={revision} onChange={e=>setRevision(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setRevision(null)}}/>
      <div className="actionrow"><button type="button" className="btn" onClick={()=>setRevision(null)}>{tr('取消')}</button><button className="btn primary" disabled={locked||!revision.trim()}>{tr('保存并重试')}</button></div>
    </form>}
  </article>
}
export function Chat({previewMedia,showAgents,s,learn,peek,onPlan,edit,locked,act,notify}){
  const pane=useRef(),inner=useRef(),stick=useRef(true)
  const [jump,setJump]=useState(false)
  const bottom=()=>{stick.current=true;setJump(false);pane.current.scrollTop=pane.current.scrollHeight}
  useLayoutEffect(()=>{
    bottom()
    const observer=new ResizeObserver(()=>{if(stick.current)bottom()})
    observer.observe(pane.current);observer.observe(inner.current)
    return()=>observer.disconnect()
  },[s.chat,s.current.turns.length])
  return <div className="chat">
    <div className="history" ref={pane} onScroll={()=>{
      const p=pane.current,dist=p.scrollHeight-p.scrollTop-p.clientHeight
      stick.current=dist<50;setJump(dist>180)
    }}><div ref={inner} className="width">{s.current.fork?.schema===1&&<div className="branchOrigin"><I icon={GitFork} size={15}/><strong>对话分支</strong> · {s.current.fork.chat.slice(0,6)} / {s.current.fork.turn.slice(0,6)}<p>仅引用分叉前已完成的消息，权限需重新确认。项目记忆不会自动带入。</p></div>}<DecisionList key={s.chat} current={s.current} notify={notify}/>{s.current.turns.map(t=><Turn previewMedia={previewMedia} showAgents={showAgents} onPlan={onPlan} peek={peek} learn={learn} key={t.id} s={s} t={t} act={act} notify={notify} provider={t.sourceProvider||s.provider} edit={edit} locked={locked} pending={s.pending.length>0} job={s.pool.find(j=>j.id===s.chat)}/>)}</div></div>
    {jump&&<IconBtn label="回到最新回复" icon={ArrowDown} className="jump" onClick={bottom}/>}
  </div>
}
