import {useState,useEffect,useRef} from 'react'
import {ArrowLeft,ArrowRight,Check,ChevronLeft,ChevronRight,FileCheck2,Focus,Image,LockKeyhole,RefreshCw,Smartphone,TextCursorInput,Undo2} from 'lucide-react'
import {call,IconBtn,basename} from './widgets.jsx'
import {tr} from './i18n.mjs'
import {slideTarget} from './slide-request.mjs'
import {LinkedCells,CellSource} from './cell-links.jsx'
import './intent.css'
import {LayoutTool,SeriesRows} from './layout-tool.jsx'
import './layout-tool.css'

const mm=n=>+(n/36000).toFixed(3)+' mm'
const label=r=>r.key.split('/').at(-1)
const prop=v=>v.field==='x'||v.field==='y'?v.field.toUpperCase():v.field==='formula'?'ƒx':v.field==='number'?v.key.replace(/^cell\//,''):'Aa'
const cachedValue=item=>item.cached?tr('上次保存的值')+' · '+item.cached:tr('未重算')
function FormulaGrid({view,focused,choose,disabled,pinned}){
  const rows=new Map(),cols=new Set()
  for(const cell of view.items){
    const [,col,no]=cell.name.match(/^([A-Z]+)(\d+)$/)
    if(!rows.has(no))rows.set(no,new Map())
    rows.get(no).set(col,cell)
    cols.add(col)
  }
  const order=[...cols].sort((a,b)=>a.length-b.length||a.localeCompare(b))
  return <>
    <div className="rLine"><b>{view.sheetName}</b><small>{view.items.some(c=>c.edit==='number')?tr('选择数值或公式'):tr('选择公式单元格')}</small></div>
    <div className="rGrid" tabIndex={0} role="region" aria-label={view.sheetName}>
      <table>
        <thead><tr><th>ƒx</th>{order.map(col=><th scope="col" key={col}>{col}</th>)}</tr></thead>
        <tbody>{[...rows].map(([n,row])=><tr key={n}>
          <th scope="row">{n}</th>
          {order.map(col=>{
            const cell=row.get(col)
            if(!cell)return <td key={col}/>
            return <td key={col}>{cell.edit?
              <button className="rRow" disabled={disabled||!!pinned&&pinned!==cell.key} aria-pressed={focused===cell.key}
                title={cell.text} onClick={()=>choose(cell)}>
                <span><code>#{cell.name}</code> {cell.text}<small>{cell.edit==='number'?tr('数值 · 仅电脑端'):cachedValue(cell)}</small></span>
              </button>:<span title={cell.text}>{cell.text}</span>}</td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </>
}
export function MapSlide({view,focused,choose,diff,pinned}){
  const wh=n=>n/view.width*100+'%',ht=n=>n/view.height*100+'%'
  const frame=({x,y,w,h})=>({left:wh(x),top:ht(y),width:wh(w),height:ht(h)})
  return <div className="rSlide" style={{aspectRatio:view.width+'/'+view.height}}>
    {view.items.map(row=>{
      const r=row.rect
      if(!r||r.x<0||r.y<0||r.x+r.w>view.width||r.y+r.h>view.height)return null
      const moved=diff?.edit==='move'&&row.key===diff.key
      return <div key={row.key}>
        {moved&&<i aria-hidden className="rOrigin" style={frame(r)}/>}
        <button style={frame(moved?{...r,[diff.field]:diff.after}:r)} className={row.kind} disabled={!choose||!!diff||!row.edit||!!pinned&&row.key!==pinned}
          aria-label={row.name+' · '+row.key} title={row.name+' · '+row.key} aria-pressed={focused===row.key} onClick={()=>choose(row)}>
          {row.thumb?<img draggable="false" alt="" src={row.thumb}/>:row.kind==='picture'?<Image size={17}/>:<span>{diff?.edit==='replace'&&row.key===diff.key?diff.after:row.text}</span>}
        </button>
      </div>
    })}
  </div>
}
function Estimates({rows}){
  if(!rows?.length)return null
  const show=n=>n===null?tr('无法试算'):String(n)
  return <section className="rEstimate">
    <b>{tr('本机试算')}</b>
    <small>{tr('按原始数值估算，不写入文件。')}</small>
    <div tabIndex={0} role="region" aria-label={tr('本机试算')}>
      {rows.map(row=><div className="rEstimateRow" key={row.name}>
        <code>{row.name}</code><span>{show(row.before)}</span>
        <ArrowRight size={14} aria-hidden="true"/>
        <strong>{show(row.after)}</strong>
      </div>)}
    </div>
  </section>
}
function Difference({diff:d}){
  const val=v=>d.edit==='move'?mm(v):v
  return <div className="rDiff">
    {d.series?<SeriesRows diff={d}/>:<div className="rLine"><b>{prop(d)}</b><span>{val(d.before)}</span><ArrowRight size={15}/><strong>{val(d.after)}</strong></div>}
    {!!d.related.length&&<p>{tr('关联公式待重算')}　{d.related.join(' · ')}</p>}
    {!!d.warning&&<p>{d.edit==='number'?tr(d.warning):d.warning}</p>}
    <p><LockKeyhole size={13}/> 其余内容锁定 · 另存后逐项核对</p>
  </div>
}
const eventLabel=op=>({
  begin:tr('选择对象'),hold:tr('我来改'),preview:tr('预览差异'),renew:tr('按新底稿预览'),share:tr('手机核对'),layoutPreview:tr('核对所选修改'),
  revoke:tr('停止共享'),undo:tr('撤回修改'),accept:tr('确认并另存'),cancel:tr('取消预览'),
  readback:tr('已另存并读回'),unconfirmed:tr('结果待核对'),closedUnconfirmed:tr('手动核对')
})[op]
function PictureReturn({review,view,busy,reload,renew}){
  const row=review.comparison
  const held=review.state==='held'
  const reason={
    replaced:tr('文件已被替换，请重新选择图片。'),
    missing:tr('找不到原来的图片，请重新选择。'),
    layout:tr('版式、关联文件或其他对象有变化，请重新选择图片。'),
    picture:tr('图片或位置已被修改，请重新选择图片。')
  }[row.reason]
  return <section className="rReview rChanged" aria-label={tr('位置对照')}>
    <div role="status">
      <strong>{held?tr('已暂停本次另存'):tr('底稿已改变')}</strong>
      {held&&<p>{tr('已停止共享。请先保存并关闭原稿，再刷新预览。')}</p>}
      {review.stale&&<code>{review.source.slice(0,8)} → {view.source.slice(0,8)}</code>}
    </div>
    {row.field&&<>
      <b>{tr('位置对照')} · #{review.key} · {row.field.toUpperCase()}</b>
      <dl className="rPositions">
        <div><dt>{tr('原位置')}</dt><dd>{mm(row.before)}</dd></div>
        <div><dt>{tr('现位置')}</dt><dd>{Number.isFinite(row.current)?mm(row.current):'—'}</dd></div>
        <div><dt>{tr('计划位置')}</dt><dd>{mm(row.after)}</dd></div>
      </dl>
    </>}
    {review.canRenew?<div>
      {!!row.edited&&<p>{tr('现稿中改过的文本框')} · {row.edited}</p>}
      {row.keep?<p>
        {tr('保留现稿的另一方向')} · {row.keep.field.toUpperCase()} {mm(row.keep.before)} → {mm(row.keep.current)}<br/>
        {tr('只带回所选方向的移动。核对新预览后再另存。')}
      </p>:<p>{tr('图片未变。保留其他修改，需重新确认。')}</p>}
    </div>:<p>{reason||tr('请取消旧预览，重新选择目标。')}</p>}
    <div className="rLine">
      <button disabled={busy} onClick={reload}><RefreshCw size={14}/> {tr('刷新预览')}</button>
      {review.canRenew&&<button disabled={busy} onClick={renew}>{tr('按新底稿预览')}</button>}
    </div>
  </section>
}
function Decisions({review}){
  if(!review?.trail?.length)return null
  return <details className="rDecisions">
    <summary>{tr('操作记录')} · {review.trail.length}</summary>
    <ol>{review.trail.map(row=><li key={row.rev}>
      <span>V{row.rev} · {row.by==='phone'?tr('手机'):tr('电脑')}</span>
      <b>{eventLabel(row.op)}</b>
      <time>{new Date(row.at).toLocaleTimeString()}</time>
      {row.object&&<code>#{row.object}{row.version?' · '+row.version.slice(0,8):''}</code>}
    </li>)}</ol>
  </details>
}
function AppReadback({row,invoke}){
  const [phase,show]=useState('idle'),[checked,result]=useState(null)
  const live=useRef(null)
  const cancel=()=>{
    const id=live.current
    live.current=null
    if(id)invoke('cancelPresentation',{request:id}).catch(()=>{})
  }
  useEffect(()=>{
    const off=window.desktop.listen(e=>{
      if(e.type==='readPresentation'&&e.id===live.current&&['started','opened'].includes(e.phase))show(e.phase)
    })
    return ()=>{off();cancel()}
  },[])
  const inspect=async()=>{
    if(live.current)return
    const id=live.current=crypto.randomUUID()
    show('request')
    result(null)
    try{
      const note=await invoke('readPresentation',{request:id,confirmed:true,task:row.task,
        revision:row.revision,sha256:row.receipt.sha256})
      if(live.current===id)result({...note,at:Date.now()})
    }catch{if(live.current===id)result({status:'interrupted'})}
    finally{
      if(live.current===id){live.current=null;show('idle')}
    }
  }
  const pending=['request','started','opened'].includes(phase)
  const messages={
    request:tr('已请求启动 WPS'),started:tr('WPS 已启动，正在核对副本'),
    opened:tr('已打开指定副本，正在核对对象'),verified:tr('WPS 已读回目标页和对象'),
    unavailable:tr('未找到可用的 WPS 演示'),untrusted:tr('无法验证 WPS 的安装来源'),
    unsupported:tr('此副本仅支持结构核对'),elevated:tr('请使用普通用户权限启动 TechCode。'),
    busy:tr('无法确认独立窗口，请稍后重试'),wrongTarget:tr('窗口或文件不匹配，未通过'),
    mismatch:tr('目标页或对象不匹配，未通过'),changed:tr('副本已变化，请重新核对'),
    unreadable:tr('WPS 未能只读打开副本'),timedOut:tr('预览超时。')
  }
  const ok=checked?.status==='verified'
  return <section className="rExternal">
    <div className="rLine">
      {!pending&&phase!=='consent'&&<button onClick={()=>show('consent')}>用 WPS 复核</button>}
      {pending&&<button onClick={()=>{cancel();show('idle');result({status:'interrupted'})}}>停止等待</button>}
      <small role="status" className={ok?'passed':''}>
        {pending?messages[phase]:checked?(messages[checked.status]||tr('结果待核对')):tr('仅核对了文件结构')}
        {ok&&' · '+new Date(checked.at).toLocaleTimeString()}
      </small>
    </div>
    {phase==='consent'&&<>
      <p>启动 WPS 演示，只读打开此副本。WPS 可能记录最近文件。不会核对视觉排版。</p>
      <div className="rLine">
        <button onClick={()=>show('idle')}>取消</button>
        <button className="primary" onClick={inspect}>确认只读打开</button>
      </div>
    </>}
    {checked&&!pending&&<small>{checked.opened?tr('已打开指定副本'):tr('未确认目标')}</small>}
  </section>
}
function Summary({row,submit,act,select,project,invoke}){
  const [checking,C]=useState(false)
  const unknown=['writing','unknown'].includes(row.state)
  return <div className={'rResult '+(unknown||row.changed?'warn':'')}>
    {unknown?<><strong>结果待核对</strong><p>请先核对已有副本，不会重复写入。</p></>:
    row.changed?<strong>副本已变化，请重新核对</strong>:<>
      <strong><FileCheck2 size={17}/> 已另存并读回</strong>
      <p>{row.receipt?.unchanged} 个未修改的文件部件</p>
      {!!row.receipt?.checked&&<small>{tr('已选页面')} · {row.receipt.checked.map(v=>'P'+v.page).join(' / ')}</small>}
      <small>SHA-256</small><code>{row.receipt?.sha256}</code>
    </>}
    <div>{row.copy}</div>
    {!unknown&&!row.changed&&row.type==='pptx'&&row.receipt?.verified&&!row.receipt.checked?.length&&navigator.platform.includes('Win')&&
      <AppReadback key={row.task+':'+row.revision} {...{row,invoke}}/>}
    <div className="rLine">
      {unknown?<button className="primary" onClick={()=>submit('check')}>核对已有副本</button>:
        <button className="primary" onClick={()=>select(row.relative)}>打开副本</button>}
      <button onClick={()=>act('reveal',{name:row.relative,project})}>在文件夹中显示</button>
      {unknown&&<button onClick={()=>checking?submit('acknowledge',{confirmed:true}):C(true)}>{checking?'我已核对，关闭本次记录':'手动核对'}</button>}
    </div>
  </div>
}

export function Intent({s,name,back,select,act,firstPage=1,localMove}){
  const project=s.project,thread=s.chat
  const [state,set]=useState(null),[review,put]=useState(null),[busy,B]=useState(false),[issue,E]=useState('')
  const [key,K]=useState(''),[text,T]=useState(''),[sharing,S]=useState(false),[current,Now]=useState(Date.now())
  const [suggestion,suggest]=useState(null),[linkVersion,relink]=useState(0)
  const [editing,editAgain]=useState(false),panel=useRef(null)
  const [incoming,handoff]=useState(false)
  const dirty=useRef(false),gate=useRef(0),live=useRef(false),working=useRef(false),initial=useRef(true)
  const reset=()=>{suggest(null);T('');K('');S(false)}
  const focus=item=>{suggest(null);dirty.current=!!review?.diff;editAgain(true);K(item.key);T(item.edit==='move'?'':item.text||'');E('')}
  // Keep a partially typed change when the same object is clicked again.
  const choose=item=>{
    if(item.key!==key)focus(item)
    requestAnimationFrame(()=>panel.current?.querySelector('.rForm')?.scrollIntoView({block:'nearest'}))
  }
  const invoke=(action,data={})=>call('reviewDesk',{action,name,thread,project,...data})
  const assign=r=>{
    put(r)
    handoff(false)
    dirty.current=false
    editAgain(false)
    if(r?.key&&r?.diff){K(r.key);T(r.diff.edit==='move'?'':r.diff.after)}
    else if(r?.pinned&&r?.view){const row=r.view?.items.find(row=>row.key===r.pinned);if(row)focus(row)}
    else reset()
  }
  async function run(fn){
    if(working.current)return
    working.current=true
    B(true);E('');S(false)
    const stamp=++gate.current
    try{
      const r=await fn()
      if(live.current&&stamp===gate.current){
        if(r.unavailable||r.view&&r.identity){
          set(r);assign(r.review)
          if(r.preselect&&!r.conflict&&!r.unavailable){
            if(r.review&&!['verified','cancelled','stale'].includes(r.review.state)){
              E(tr('请先处理当前预览。草稿已保留。'))
            }else{
              const id=slideTarget(r.view,r.preselect)
              focus(r.view.items.find(item=>item.key===id))
              T(r.preselect.instruction)
            }
          }
          if(r.locate){
            const item=r.view.items.find(o=>o.key===r.locate.key&&o.edit==='replace')
            if(!item)throw Error(tr('请重新选择目标。'))
            focus(item);suggest(r.locate)
            requestAnimationFrame(()=>panel.current?.querySelector('.cellSource')?.scrollIntoView({block:'center'}))
          }
        }
        else assign(r)
      }
    }catch(e){if(live.current)E(e.message)}
    finally{working.current=false;if(live.current)B(false)}
  }
  const open=(page,preselect)=>run(async()=>({...await invoke('open',{page}),preselect}))
  const reload=()=>open(view?.page||1)
  useEffect(()=>{
    live.current=true
    if(initial.current){initial.current=false;open(firstPage,localMove)}
    return ()=>{live.current=false}
  },[])
  useEffect(()=>{
    if(!review?.until)return
    let stopped=false,reading=false
    const handle=setInterval(async()=>{
      if(stopped||reading||working.current)return
      Now(Date.now())
      const stamp=gate.current
      reading=true
      try{
        const r=await invoke('status',{task:review.task})
        if(!stopped&&stamp===gate.current&&(r.revision!==review.revision||r.until!==review.until)){
          if(r.state==='preview'&&(dirty.current||review.state==='preview'&&r.revision!==review.revision)){
            // Retire the visible save button instead of changing its target.
            // Hold the version the person actually saw, even after several
            // incoming revisions. Never keep slide images in the notice.
            const move=review.diff?.edit==='move'&&!review.diff.series
            const prior={key:review.key,revision:review.revision,...move?{field:review.diff.field,after:review.diff.after}:{}}
            put(r);handoff(old=>old||prior);S(false);E('')
          }
          else{assign(r);E('')}
        }
      }catch(e){
        if(!stopped&&stamp===gate.current){
          E(e.message)
          // A revoked or stale phone preview may not be acted on here either.
          if(!dirty.current)open(review.page||1)
          else put({...review,until:0})
        }
      }
      finally{reading=false}
    },2400)
    return ()=>{stopped=true;clearInterval(handle)}
  },[review?.task,review?.revision,review?.until])
  const pending=review&&['pick','preview','held','writing','unknown'].includes(review.state)
  const done=['verified','writing','unknown'].includes(review?.state)
  const view=(pending&&review?.view)||state?.view
  const selected=view?.items.find(item=>item.key===key&&item.edit)
  const edit=selected?.edit
  const shareActive=review?.until>current
  async function begin(){
    if(pending)return review
    const row=await invoke('begin',{source:view.source,page:view.page,identity:state.identity,
      pinned:selected?.key,prior:review?.task||state.prior,priorRevision:review?.revision||state.priorRevision})
    if(live.current)put(row)
    return row
  }
  const submit=(action,extra={})=>run(async()=>{
    if(incoming&&action!=='revoke')throw Error(tr('手机更新了预览。请先核对差异。'))
    const r=await begin()
    try{return await invoke(action,{task:r.task,revision:r.revision,version:r.version,key:r.key,...extra})}
    catch(e){
      if(!dirty.current&&['renew','accept'].includes(action)){
        try{
          const next=await invoke('open',{page:r.page})
          if(live.current&&(next.unavailable||next.review?.stale||next.review?.state==='held')){set(next);assign(next.review)}
        }catch{/* Keep the reason returned by the attempted operation. */}
      }
      throw e
    }
  })
  const preview=()=>submit('preview',{draft:{key,edit,...(edit==='move'?{instruction:text}:{text})}})
  const locate=row=>run(async()=>{
    const data=await invoke('open',{page:row.page})
    if(data.identity!==state.identity||data.view?.source!==state.view.source||data.conflict||
       data.review&&!['verified','cancelled','stale'].includes(data.review.state))throw Error(tr('底稿已改变'))
    return {...data,locate:row}
  })
  const diff=pending&&review?.diff
  const terminal=done&&!pending
  const inspecting=diff&&!editing
  const activeView=inspecting||done||review?.stale||review?.state==='held'
  useEffect(()=>{
    if(activeView)panel.current?.scrollTo({top:0})
  },[activeView,review?.version,review?.state])
  const numberEdit=edit==='number'
  const isMove=edit==='move'
  const stale=!state?.unavailable&&(review?.stale||review?.state==='held')
  const disabled=pending||busy||!!state?.conflict
  const selectedDiff=diff&&key===diff.key
  const linkScope={page:view?.page,source:view?.source,identity:state?.identity}
  const cells=view?.type==='pptx'&&!pending&&!state.conflict
  const linkedPreview=({ref,text})=>submit('preview',{draft:{key,edit,text,binding:ref}})
  return <section ref={panel} className="rDesk" aria-label="意图锁">
    <div className="rLine rTitle">
      <IconBtn icon={ArrowLeft} onClick={back} label="返回预览"/>
      <Focus size={17}/><b>意图锁</b>
      {review?.task&&<small>#{review.task.slice(0,8)}</small>}
      <span className="spacer"/>
      <IconBtn icon={RefreshCw} label="刷新预览" onClick={reload}/>
    </div>
    {issue&&<p role="alert" className="rIssue">{issue}</p>}
    {state?.unavailable&&<section className="rReview rChanged">
      <p role="alert">{tr('无法读取原稿或目标页。请保存文件后刷新，或取消旧预览。')}</p>
      <div className="rLine">
        <button disabled={busy} onClick={()=>open(review?.page||1)}>{tr('刷新预览')}</button>
        {pending&&<button disabled={busy} onClick={()=>submit('cancel')}>{tr('取消预览')}</button>}
      </div>
    </section>}
    {state?.conflict&&<button onClick={()=>select(state.conflict)}>继续核对 · {basename(state.conflict)}</button>}
    {done&&<Summary {...{row:review,submit,act,select,project,invoke}}/>}
    {stale&&review.comparison&&<PictureReturn {...{review,view,busy,reload}}
      renew={()=>submit('renew',{source:view.source,identity:state.identity})}/>}
    {stale&&!review.comparison&&<section className="rReview rChanged">
      <div role="alert"><strong>{review.staleRule?tr('规则已变化，请重新预演。'):review.staleCell?tr('表格已改变，请重新核对。'):tr('底稿已改变')}</strong>
        {!review.staleRule&&!review.staleCell&&<code>{review.source.slice(0,8)} → {view.source.slice(0,8)}</code>}</div>
      {review.canRenew?<><p>{tr('图片未变。保留其他修改，需重新确认。')}</p>
        <button disabled={busy} onClick={()=>submit('renew',{source:view.source,identity:state.identity})}>{tr('按新底稿预览')}</button>
      </>:<p>{tr('请取消旧预览，重新选择目标。')}</p>}
    </section>}
    {cells&&<LinkedCells key={state.view.source} scope={linkScope} invoke={invoke} disabled={busy} locate={locate} revision={linkVersion}/>}
    {view&&!state?.conflict&&(!done||terminal)&&<>
      {incoming?<section className="rReview rChanged" key={review.revision}>
        <div role="alert">{tr('手机更新了预览。请先核对差异。')}</div>
        <code>{key&&key!==review.key?'#'+key+' → ':''}#{review.key} · V{review.revision}</code>
        {review.diff?.edit==='move'&&!review.diff.series&&<div className="rLine rProposals">
          {incoming.key===review.key&&incoming.field&&<span>V{incoming.revision} · {prop(incoming)} {mm(incoming.after)}</span>}
          <strong>V{review.revision} · {prop(review.diff)} {mm(review.diff.after)}</strong>
        </div>}
        {dirty.current&&text&&<p style={{overflowWrap:'anywhere',userSelect:'text'}}>{text}</p>}
        <button onClick={()=>assign(review)} disabled={busy}>{tr('核对新预览')}</button>
      </section>:<>
      <div className="rLine rPage">
        {done&&<b>{tr('原稿')}</b>}
        <small>{view.type.toUpperCase()} · {view.source.slice(0,8)}</small><span className="spacer"/>
        <IconBtn label="上一页" icon={ChevronLeft} disabled={disabled||view.page<=1} onClick={()=>open(view.page-1)}/>
        <b>{view.page} / {view.total}</b>
        <IconBtn label="下一页" icon={ChevronRight} disabled={disabled||view.page>=view.total} onClick={()=>open(view.page+1)}/>
      </div>
      {view.type==='pptx'&&<>
        {!pending&&!key&&<LayoutTool key={view.source+'-'+view.page+'-'+review?.revision} {...{view,review,state,invoke,run,busy}}/>}
        <MapSlide {...{view,choose:stale?null:choose,focused:stale?review.key:key,diff:inspecting?diff:null,pinned:pending&&review.pinned}}/>
        <small>{diff?.series?tr('位置示意 · 首个所选页面'):'位置示意 · 仅限本页'}</small>
        {view.items.some(row=>row.kind==='picture'&&!row.thumb)&&<small>{tr('部分图片仅显示位置，请按对象编号核对。')}</small>}
      </>}
      {!inspecting&&view.type==='xlsx'&&<FormulaGrid view={view} focused={key} choose={choose} disabled={busy} pinned={pending&&review.pinned}/>}
      {!inspecting&&view.type!=='xlsx'&&<div className="rRows">
        {view.items.map(item=><button className="rRow" key={item.key} disabled={stale||!item.edit||busy||!!(pending&&review.pinned&&review.pinned!==item.key)}
          aria-pressed={item.key===key} onClick={()=>choose(item)} title={item.reason||item.text||item.name}>
          {item.kind==='picture'?<Image size={15}/>:<TextCursorInput size={15}/>}
          <span>{item.rect&&item.text?<><b>{item.text}</b><small>{item.name}</small></>:item.name}<small>{item.rect?'X '+mm(item.rect.x)+'   Y '+mm(item.rect.y):item.text}</small></span>
          <code>#{label(item)}</code></button>)}
      </div>}
      {!inspecting&&!view.items.some(r=>r.edit)&&<p>此页仅可预览</p>}
      {selected&&!stale&&!inspecting&&<div className="rForm">
        <label htmlFor="objectEdit">{numberEdit?tr('数值 · 仅电脑端')+' · '+selected.name:edit==='formula'?tr('公式')+' · '+selected.name:selected.kind==='paragraph'?selected.name:selected.name+' · #'+label(selected)}</label>
        {edit==='formula'&&<small>{cachedValue(selected)}</small>}
        <textarea id="objectEdit" rows={isMove||numberEdit?2:3} aria-label={numberEdit?tr('数值 · 仅电脑端')+' '+selected.name:isMove?'移动指令':'替换内容'} value={text} onChange={e=>{dirty.current=true;T(e.target.value)}}
          placeholder={isMove?'例如，右移 5 mm':''} maxLength={isMove?100:1800}/>
        <div className="rLine">
          {isMove&&<>{['← 5 mm','→ 5 mm'].map(v=><button key={v} onClick={()=>{dirty.current=true;T(v)}}>{v}</button>)}</>}
          <span className="spacer"/>
          <button onClick={preview} disabled={!text.trim()||busy}>预览差异</button>
        </div>
        {cells&&edit==='replace'&&<CellSource key={key+'-'+(suggestion?.value?.version||suggestion?.version||'')} scope={linkScope} invoke={invoke} selected={selected}
          disabled={busy} suggest={suggestion} preview={linkedPreview} refresh={()=>relink(i=>i+1)}/>}
      </div>}

      {inspecting&&<section className="rReview">
        <small>#{diff.key} · V{review.revision}</small>
        {review.binding&&<small className="cellCaption">{tr('表格来源')} · {review.binding.book} / {review.binding.cell} · {review.binding.source}</small>}
        <Difference diff={diff}/>
        <Estimates rows={review.estimates}/>
        {!diff.series&&<details key={'proof-'+review.version} className="rProof">
          <summary>{tr('核对依据')} · <code>{review.version.slice(0,10)}</code></summary>
          <small>{tr('底稿版本')} {diff.source.slice(0,10)} · #{diff.key} · {diff.field}</small>
          <p>{diff.edit==='move'?tr('仅改变指定坐标。图片未越出页面，与可测对象的重叠面积未增加。'):
            diff.edit==='number'?tr('仅修改所选数值。原表保留，副本需要重新计算。'):
            diff.edit==='formula'?tr('仅替换指定公式并清除相关旧值。请在表格软件中重算。'):tr('仅替换所选文字。请在办公软件中检查实际排版。')}</p>
        </details>}
        {view.type==='pptx'&&diff.edit==='move'&&!diff.series&&!shareActive&&<LayoutTool sample key={'layout-'+review.version} {...{view,review,state,invoke,run,busy}}/>}
        <div>{review.copy}</div>
        <div className="rLine">
          {review.canHold&&<button onClick={()=>submit('hold')} disabled={busy} title={tr('暂停这次另存并停止共享')}>{tr('我来改')}</button>}
          {!review.binding&&!diff.series&&<button onClick={()=>editAgain(true)} disabled={busy}>调整修改</button>}
          {!!review.previous&&<button onClick={()=>submit('undo')} disabled={busy}><Undo2 size={14}/> 撤回修改</button>}
          <button className="primary" onClick={()=>submit('accept')} disabled={busy||!selectedDiff||dirty.current}><Check size={15}/> 确认并另存</button>
        </div>
      </section>}
      </>}
      {(pending||state.shareable)&&<div className="rLine rFooter">
        {shareActive?<button onClick={()=>submit('revoke')} disabled={busy}><Smartphone size={14}/> 停止共享</button>:
          (pending?review.shareable:state.shareable)&&!numberEdit&&!incoming&&!stale&&<button onClick={()=>S(!sharing)} disabled={busy}><Smartphone size={14}/> 手机核对</button>}
        {pending&&!incoming&&<button onClick={()=>submit('cancel')} disabled={busy}>取消预览</button>}
      </div>}
      {shareActive&&<small>#{review.device} · {new Date(review.until).toLocaleTimeString()}</small>}
      {sharing&&!numberEdit&&<div className="rReview">
        <b>{(pending?review.pinned:selected)?'仅共享选中对象':'共享本页可见内容'}</b>
        <p>允许当前受信手机在 10 分钟内预览修改并确认另存一次。原件保留。</p>
        <small>切换模型、任务身份或权限后需重新共享。预览会保留。</small>
        <button className="primary" onClick={()=>submit('share')} disabled={busy}>确认共享</button>
      </div>}
      {!state.shareable&&!pending&&!numberEdit&&<small>如需手机核对，请连接受信手机并打开工作对话。</small>}
    </>}
    <Decisions review={review}/>
    {busy&&<small role="status">正在核对…</small>}
  </section>
}
