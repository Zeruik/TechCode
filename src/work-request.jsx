import {useState} from 'react'
import {ShieldCheck} from 'lucide-react'
import {Dialog} from './widgets.jsx'
import {tr} from './i18n.mjs'
import './work-request.css'

export function WorkRequest({row,act}){
  const [busy,set]=useState(false)
  async function reply(allow){
    if(busy)return
    set(true)
    try{await act('mobileWorkDecision',{id:row.id,allow})}
    finally{set(false)}
  }
  return <Dialog title={tr('手机申请本次工作授权')} close={()=>reply(false)} styleName="workRequest">
    <div className="workScope">
      <strong><ShieldCheck size={17}/><span dir="auto">{row.project}</span></strong>
      <div dir="auto">{row.title}</div>
      <small>{row.provider} · {row.model}</small>
      <small>{tr('电脑')} {row.host} · {tr('设备')} {row.device}</small>
      {row.omitMemory&&<small>{tr('本轮不计入记忆')}</small>}
    </div>
    <blockquote dir="auto" data-no-i18n>{row.text}</blockquote>
    <p>仅限本条任务读写当前项目普通文档。批准后最多 10 分钟，任务结束即收回。不含终端、屏幕或系统操作。</p>
    <footer><button className="btn" disabled={busy} onClick={()=>reply(false)}>拒绝</button>
      <button className="btn primary" disabled={busy} onClick={()=>reply(true)}>批准本次工作</button>
    </footer>
  </Dialog>
}
