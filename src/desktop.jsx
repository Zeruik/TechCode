import {requestTargets,resolveWindows} from './window-request.mjs'
import {useEffect,useRef,useState} from 'react'
import {Monitor,Check,Search,MousePointerClick,ShieldCheck,X} from 'lucide-react'
import {Dialog,call} from './widgets.jsx'
import {scope} from './companion-state.mjs'
import {effortFor,visionFor} from './providers.mjs'
import {tr} from './i18n.mjs'
import './desktop.css'

export function ComputerPanel({s,act,close,request,sendConnected}){
  const [rows,R]=useState(null),[ids,I]=useState([]),[auto,A]=useState(true),[busy,B]=useState(false)
  const [guide,G]=useState(true),[phone,share]=useState(false)
  const [query,Q]=useState(''),search=useRef(),list=useRef()
  const model=s.models[s.provider],vision=visionFor(s.provider,model,effortFor(s).meta)
  const [display,D]=useState(''),[catalog,C]=useState({apps:[],screens:[],ids:[]}),[hint,H]=useState('')
  const [launching,L]=useState(''),generation=useRef(0)
  async function refresh(app){
    const seq=++generation.current
    share(false);R(null);I([]);D('');Q('');L(app?.name||'');H('')
    const result=await act('computer',app?{kind:'openApp',id:app.id}:{kind:'picker'})
    if(seq!==generation.current)return
    L('')
    if(!result){H('无法连接，请刷新后重试。');R([]);return}
    C(result)
    const fresh=new Set(result.ids)
    if(request&&!app){
      const {hits,unique,missing}=resolveWindows(result.rows,request)
      R([...hits,...result.rows.filter(row=>!hits.includes(row))])
      if(unique){
        I(hits.map(hit=>hit.id));G(request.guide)
        H('已找到匹配窗口，请确认目标和权限。')
      }else H(!missing?'有多个匹配窗口，请核对后选择。':'没有找到明确匹配的窗口，请确认应用已打开。')
      return
    }
    R([...result.rows].sort((a,b)=>Number(fresh.has(b.id))-Number(fresh.has(a.id))))
    H(result.status==='blocked'?'浏览器窗口暂不可用。请在浏览器中处理弹窗后刷新列表。':result.status==='opened'?'已找到新窗口，请勾选后连接。':result.status==='timeout'?'等待超时。请确认窗口已打开，再刷新列表。':result.status==='ambiguous'?'发现多个可能的窗口，请核对后勾选。':'')
  }
  useEffect(()=>{refresh();return ()=>{generation.current++;call('computer',{kind:'leave'}).catch(()=>{})}},[])
  function pickScreen(id){
    G(false);D(id);Q('')
    I(id?rows.filter(w=>w.monitor===id&&w.fitsScreen).slice(0,8).map(w=>w.id):[])
  }
  const available=display?rows.filter(w=>w.monitor===display&&w.fitsScreen).length:0
  const sameTarget=!request||!!requestTargets(ids.map(id=>rows.find(w=>w.id===id)),request)
  const words=query.toLowerCase().trim().split(/\s+/)
  const groups=new Map()
  let matches=0
  for(const row of rows||[]){
    if(display&&(display!==row.monitor||!row.fitsScreen))continue
    const monitor=row.monitor?.split('\\').at(-1)||''
    const text=[row.app,row.label,monitor].join(' ').toLowerCase()
    const match=words.every(word=>text.includes(word))
    // Never hide an authorization behind a filter. Selection order matches the
    // window numbers in the contact sheet, independent of the display groups.
    if(match)matches++
    else if(!ids.includes(row.id))continue
    if(!groups.has(row.app))groups.set(row.app,[])
    groups.get(row.app).push({...row,monitor,match})
  }
  function navigate(e){
    if(e.nativeEvent.isComposing||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
    if(e.target===search.current&&e.key!=='ArrowDown')return
    const buttons=[...list.current.querySelectorAll('button:enabled')]
    if(!buttons.length)return
    e.preventDefault()
    const i=buttons.indexOf(e.target)
    if(e.key==='ArrowUp'&&i===0)return search.current.focus()
    const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:i+(e.key==='ArrowDown'?1:-1)
    buttons[Math.min(next,buttons.length-1)]?.focus()
  }
  return <Dialog title={"Skymouse · "+tr("操作屏幕")} styleName="choice appPicker" close={busy?()=>{}:close}>
    <div className="windowBody">
      <aside>
        <div className="windowModes" role="group" aria-label={tr('连接模式')}>
          <button type="button" disabled={busy} aria-pressed={guide} onClick={()=>{if(display)I([]);G(true);D('')}}>{tr('仅指引')}</button>
          <button type="button" disabled={busy} aria-pressed={!guide&&!display} onClick={()=>display?pickScreen(''):G(false)}>{tr('允许操作')}</button>
          <button type="button" disabled={busy||!rows||!catalog.screens.length} aria-pressed={!!display} onClick={()=>{if(!display){
            const available=catalog.screens.filter(m=>rows.some(w=>w.fitsScreen&&w.monitor===m.id))
            pickScreen((available.find(m=>m.primary)||available[0]||catalog.screens[0]).id)
          }}}>操作屏幕</button>
          <span className="raw truncate" title={model}>{model}</span>
        </div>
        {guide?<><p>{tr('仅标出所选窗口中的控件，由你点击。不截图、不输入。')}</p>
          <p>{tr('控件名称会发给当前模型。')}{' '}{tr('请先隐藏私人信息。')}</p></>:<>
        <div className="windowGuide">
          <strong><MousePointerClick size={16} aria-hidden="true"/>{tr(vision?'控件优先':'仅控件，无截图')}</strong>
          <span className="truncate raw" title={model}>{model}</span>
        </div>
        <p>{vision?tr('可识别、点击控件并回读结果。不支持控件时，可查看截图并用可见指针操作。'):tr('可识别、点击控件并回读结果。当前模型无法查看截图或按坐标点击。')}</p>
        <p>{tr('仅下一轮主 Agent 可操作勾选的窗口。')}{' '}{vision?tr('截图和控件名称会发给当前模型。'):tr('控件名称会发给当前模型。')}{' '}{tr('请先隐藏私人信息。操作可能引起实际变更。')}</p>
        {!display&&<details className="windowShortcut"><summary>怎样快速操作一个控件？</summary>
          {tr('快捷指令仅限单窗口，每次单独发送一条。')}{' '}
          <code>{tr('勾选「Include」')}</code>{' '}<code>{tr('点击「刷新」')}</code>{' '}
          {tr('控件重名时不点击，复杂任务交给模型。')}
        </details>}
        </>}
      </aside>
      <div className="launchLine">
        <label><Monitor size={15}/><select aria-label="共享范围" value={display} disabled={!rows||busy} onChange={e=>{if(e.target.value!==display)pickScreen(e.target.value)}}>
          <option value="">仅所选窗口</option>
          {catalog.screens.map((m,i)=><option key={m.id} value={m.id}>{vision?"整屏":"仅控件"} · {m.id.split('\\').at(-1)}{m.primary?'（主屏）':''} · {m.width}×{m.height}</option>)}
        </select></label>
        <select value="" aria-label="新开应用窗口" disabled={!rows||busy||!!ids.length||!catalog.apps.length} title={ids.length?'请先取消勾选，再打开新应用':'新开窗口后手动选择'} onChange={e=>{const app=catalog.apps.find(item=>item.id===e.target.value);if(app)refresh(app)}}>
          <option value="" disabled>＋ 新开应用窗口</option>
          {catalog.apps.map(item=><option key={item.id} value={item.id}>{tr(item.name)}</option>)}
        </select>
      </div>
      {display&&<div role="alert" className="displayNotice"><strong>{available?'本轮自动找窗口，可取消勾选。':'此屏没有可操作窗口，请切换屏幕或还原窗口后刷新。'}</strong>{available>8?'仅预选前 8 个，请核对范围。':''}{vision?'整屏概览会将该屏所有可见内容发给模型，取消勾选仅限制操作。':'仅用控件，不发送截图。'}不操作跨屏或新增窗口，不移动或缩放窗口。</div>}
      {(launching||hint)&&<div role="status" className="launchStatus">{launching?'正在等待 '+tr(launching)+'，最长 20 秒。取消等待不会关闭已启动的程序。':tr(hint)}</div>}
      <div className="windowFilter">
        <div>
          <Search size={15} aria-hidden="true"/>
          <input ref={search} type="text" aria-label={tr('搜索应用、窗口或显示器')} placeholder={tr('搜索应用、窗口或显示器')}
            value={query} disabled={busy} onChange={e=>Q(e.target.value)} onKeyDown={navigate}/>
          {query&&<button className="iconBtn" aria-label={tr('清除')} disabled={busy} onClick={()=>{Q('');search.current.focus()}}><X size={15}/></button>}
        </div>
        <output aria-live="polite" title={tr('可多选窗口（最多 8 个）。')}>{tr('已选')} {ids.length} / 8</output>
      </div>
      <div className="appList" ref={list} onKeyDown={navigate} aria-busy={!rows}>
        {!rows?<progress/>:catalog.status==='elevated'?<p role="alert">{tr('TechCode 正以管理员权限运行，已禁止连接窗口。请用普通用户权限重新打开 TechCode 和目标应用。')}</p>:!rows.length?<p>请还原目标窗口，以普通用户权限运行两个程序。部分应用不支持窗口控制。</p>:!matches&&<p>{tr('没有匹配的结果')}</p>}
        {[...groups].map(([app,windows])=><div key={app} role="group" aria-label={app} translate="no">
          {windows.map(row=>{
            const order=ids.indexOf(row.id)+1
            return <button key={row.id} aria-pressed={!!order} disabled={busy||ids.length>=8&&!order} onClick={()=>{
              if(!row.match)search.current.focus()
              I(prev=>prev.includes(row.id)?prev.filter(key=>key!==row.id):[...prev,row.id])
            }}>
              <Monitor size={17} aria-hidden="true"/>
              <span className="raw"><strong className="truncate">{catalog.ids.includes(row.id)&&<em>新窗口</em>}{row.app}</strong>
                <small className="truncate" title={row.label}>{row.monitor&&row.monitor+' · '}{row.label}</small>
              </span>
              <b aria-hidden="true">{!!order&&<><Check size={13}/>{order}</>}</b>
            </button>
          })}
        </div>)}
      </div>
    </div>
    <div className="windowStop"><ShieldCheck size={15} aria-hidden="true"/>{tr('停止共享窗口')}<kbd>Ctrl + Alt + F8</kbd></div>
    {catalog.windowPeer&&<label className="windowAuto"><input type="checkbox" checked={phone} disabled={busy} onChange={e=>share(e.target.checked)}/>允许当前受信手机查看本轮进度、提醒和停止。手机断开时停止协作。</label>}
    {!guide&&<label className="windowAuto"><input type="checkbox" checked={auto} disabled={busy} onChange={e=>A(e.target.checked)}/>{s.access==='full'?'本轮自动批准所选范围内的常规操作':'本轮切换至完全访问后自动批准常规操作'} · 复制和保存仍询问</label>}
    <div className="actionrow">
      <button className="btn" disabled={busy||!rows} onClick={()=>refresh()}>刷新</button><span className="spacer"/>
      <button className="btn" disabled={busy} onClick={close}>取消</button>
      {request&&!!ids.length&&!sameTarget&&<small role="alert">所选窗口和指令不一致，请核对目标。</small>}
      <button className="btn primary" disabled={busy||!ids.length||!sameTarget||request&&!sendConnected||s.mode!=='review'} onClick={async()=>{
        B(true)
        const selected=await act('computer',{kind:'select',id:ids[0],ids,guide,windowPeer:phone?catalog.windowPeer:undefined,auto:guide?s.access==='full':auto,monitor:vision&&display||undefined,controlsDisplay:!vision&&display||undefined,scope:scope(s)})
        if(!selected){I([]);D('');G(true);R([]);H('无法连接，请刷新后重试。');B(false);return}
        close()
        const token=selected.computerActive?.token
        if(sendConnected&&token){
          let sent
          try{sent=await sendConnected(token)}
          finally{if(!sent)await act('computer',{kind:'abandon',token})}
        }
      }}>{request?(guide?'连接并发送指引':'连接并发送'):guide?tr('连接并指引'):display?'本轮操作此屏'+' ('+ids.length+')':'连接应用窗口'}</button>
    </div>
  </Dialog>
}

export function WindowSession({session,stop,mic,sharePhone}){
  const {phase,app,count,target,screen,stopKey}=session
  const text=phase==='ready'?tr('已连接'):phase==='waiting'?tr('等待确认'):
    phase==='guiding'?tr('仅指引'):phase==='reading'?tr('正在读取窗口'):phase==='controlling'?tr('正在操作窗口'):tr('共享中')
  const automatic=session.displays&&phase==='ready'&&!session.guide
  return <div className="windowSession" data-phase={phase}>
    <Monitor size={15} aria-hidden="true"/>
    <span role="status" title={automatic?tr('常规操作自动执行，涉及提交或覆盖时会再核对。'):undefined}>{session.guide&&phase!=='guiding'?tr('仅指引')+' · ':''}{automatic?tr('本轮自动找窗口'):target===0&&session.displays&&phase==='connected'?tr('正在找窗口'):text}</span>
        {!automatic&&<span className="raw truncate" title={app}>{target>0&&count>1?target+'/'+count+' · ':''}{app}</span>}
    {session.displays&&<span>{session.displays} 屏</span>}
    {session.phone?<span title="受信手机可以查看进度、提醒审批及停止。断开手机连接将结束本轮协作。">手机可急停</span>:
      session.phoneOffer&&<button type="button" title="允许当前受信手机查看本轮进度、提醒和停止。断开连接将停止协作。" onClick={()=>sharePhone(session.phoneOffer)}>启用手机急停</button>}
    {mic}
    {screen&&<span>{tr('整屏共享')}</span>}
    <button type="button" aria-label={tr('停止共享窗口')} title={tr('停止共享窗口')+' · '+stopKey} onClick={stop}>
      <kbd>{stopKey}</kbd>{tr('停止')}
    </button>
  </div>
}
