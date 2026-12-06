import {useEffect,useState} from 'react'
import {Monitor,Check} from 'lucide-react'
import {Dialog,call} from './widgets.jsx'
import {scope} from './companion-state.mjs'
import {tr} from './i18n.mjs'
import './desktop.css'

export function ComputerPanel({s,act,close}){
  const [rows,R]=useState(null),[id,I]=useState(''),[auto,A]=useState(false),[busy,B]=useState(false)
  function refresh(){R(null);I('');act('computer',{kind:'list'}).then(r=>R(r||[]))}
  useEffect(()=>{refresh();return ()=>{call('computer',{kind:'leave'}).catch(()=>{})}},[])
  return <Dialog title="连接应用窗口" styleName="choice appPicker" close={busy?()=>{}:close}>
    <aside>
      <p>仅下一轮主 Agent 可查看所选窗口截图并点击或输入。截图会发给当前模型，请先隐藏私人信息。操作可能引起实际变更。</p>
      <strong>{s.models[s.provider]} · {tr('停止共享窗口')} Ctrl + Alt + F8</strong>
    </aside>
    <div className="appList">
      {!rows?<progress/>:!rows.length?<p>请还原目标窗口，以普通用户权限运行两个程序。部分应用不支持窗口控制。</p>:rows.map(row=><button key={row.id} aria-pressed={id===row.id} onClick={()=>I(row.id)}>
        <Monitor size={18}/><span className="raw"><strong>{row.app}</strong><small className="truncate" title={row.label}>{row.label}</small></span>
        {id===row.id&&<Check size={16}/>}
      </button>)}
    </div>
    <label><input type="checkbox" checked={auto} disabled={s.access!=='full'||busy} onChange={e=>A(e.target.checked)}/>完全访问时允许本轮免确认操作此窗口</label>
    <div className="actionrow">
      <button className="btn" disabled={busy||!rows} onClick={refresh}>刷新</button><span className="spacer"/>
      <button className="btn" disabled={busy} onClick={close}>取消</button>
      <button className="btn primary" disabled={busy||!id||s.mode!=='review'} onClick={async()=>{
        B(true)
        if(await act('computer',{kind:'select',id,auto,scope:scope(s)}))close()
        else B(false)
      }}>连接应用窗口</button>
    </div>
  </Dialog>
}
