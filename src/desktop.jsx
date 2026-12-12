import {useEffect,useRef,useState} from 'react'
import {Monitor,Check,Search,MousePointerClick,ShieldCheck,X} from 'lucide-react'
import {Dialog,call} from './widgets.jsx'
import {scope} from './companion-state.mjs'
import {effortFor,visionFor} from './providers.mjs'
import {tr} from './i18n.mjs'
import './desktop.css'

export function ComputerPanel({s,act,close}){
  const [rows,R]=useState(null),[ids,I]=useState([]),[auto,A]=useState(false),[busy,B]=useState(false)
  const [query,Q]=useState(''),search=useRef(),list=useRef()
  const model=s.models[s.provider],vision=visionFor(s.provider,model,effortFor(s).meta)
  function refresh(){R(null);I([]);A(false);act('computer',{kind:'list'}).then(r=>R(r||[]))}
  useEffect(()=>{refresh();return ()=>{call('computer',{kind:'leave'}).catch(()=>{})}},[])
  useEffect(()=>{if(s.access!=='full')A(false)},[s.access])
  const words=query.toLowerCase().trim().split(/\s+/)
  const groups=new Map()
  let matches=0
  for(const row of rows||[]){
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
  return <Dialog title="连接应用窗口" styleName="choice appPicker" close={busy?()=>{}:close}>
    <div className="windowBody">
      <aside>
        <div className="windowGuide">
          <strong><MousePointerClick size={16} aria-hidden="true"/>{tr(vision?'控件优先':'仅控件，无截图')}</strong>
          <span className="truncate raw" title={model}>{model}</span>
        </div>
        <p>{vision?tr('可识别、点击控件并回读结果。不支持控件时，可查看截图并用可见指针操作。'):tr('可识别、点击控件并回读结果。当前模型无法查看截图或按坐标点击。')}</p>
        <p>{tr('仅下一轮主 Agent 可操作勾选的窗口。')}{' '}{vision?tr('截图和控件名称会发给当前模型。'):tr('控件名称会发给当前模型。')}{' '}{tr('请先隐藏私人信息。操作可能引起实际变更。')}</p>
        <p className="windowShortcut">
          {tr('快捷指令仅限单窗口，每次单独发送一条。')}{' '}
          <code>{tr('勾选「Include」')}</code>{' '}<code>{tr('点击「刷新」')}</code>{' '}
          {tr('控件重名时不点击，复杂任务交给模型。')}
        </p>
      </aside>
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
        {!rows?<progress/>:!rows.length?<p>请还原目标窗口，以普通用户权限运行两个程序。部分应用不支持窗口控制。</p>:!matches&&<p>{tr('没有匹配的结果')}</p>}
        {[...groups].map(([app,windows])=><div key={app} role="group" aria-label={app} translate="no">
          {windows.map(row=>{
            const order=ids.indexOf(row.id)+1
            return <button key={row.id} aria-pressed={!!order} disabled={busy||ids.length>=8&&!order} onClick={()=>{
              if(!row.match)search.current.focus()
              I(prev=>prev.includes(row.id)?prev.filter(key=>key!==row.id):[...prev,row.id])
            }}>
              <Monitor size={17} aria-hidden="true"/>
              <span className="raw"><strong className="truncate">{row.app}</strong>
                <small className="truncate" title={row.label}>{row.monitor&&row.monitor+' · '}{row.label}</small>
              </span>
              <b aria-hidden="true">{!!order&&<><Check size={13}/>{order}</>}</b>
            </button>
          })}
        </div>)}
      </div>
    </div>
    <div className="windowStop"><ShieldCheck size={15} aria-hidden="true"/>{tr('停止共享窗口')}<kbd>Ctrl + Alt + F8</kbd></div>
    <label><input type="checkbox" checked={s.access==='full'&&auto} disabled={s.access!=='full'||busy} onChange={e=>A(e.target.checked)}/>完全访问时允许本轮免确认操作此窗口</label>
    <div className="actionrow">
      <button className="btn" disabled={busy||!rows} onClick={refresh}>刷新</button><span className="spacer"/>
      <button className="btn" disabled={busy} onClick={close}>取消</button>
      <button className="btn primary" disabled={busy||!ids.length||s.mode!=='review'} onClick={async()=>{
        B(true)
        if(await act('computer',{kind:'select',id:ids[0],ids,auto:s.access==='full'&&auto,scope:scope(s)}))close()
        else B(false)
      }}>连接应用窗口</button>
    </div>
  </Dialog>
}
