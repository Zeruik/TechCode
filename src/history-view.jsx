import {useEffect,useRef,useState} from 'react'
import {ExecutionReceipt} from './chat.jsx'
import {ProgressMap} from './work-map.jsx'

const labels={running:'中断前执行中',queued:'此前已排队',stopped:'已停止',done:'本轮结束',error:'失败',waiting:'此前等待确认'}
export function HistoryView(){
  const [list,setList]=useState(null),[id,select]=useState(''),[turns,show]=useState(null)
  const [error,warn]=useState(''),seq=useRef(0)
  useEffect(()=>{document.title='TechCode · 离线历史审阅'
    window.desktop.call('historyList').then(r=>r.error?warn(r.error):setList(r.value))
      .catch(()=>warn('本地历史暂时不可用。'))
  },[])
  async function open(next){
    const current=++seq.current
    select(next);show(null);warn('')
    if(!next)return
    try{
      const r=await window.desktop.call('historyRead',{id:next})
      if(current===seq.current)r.error?warn(r.error):show(r.value)
    }catch{if(current===seq.current)warn('无法读取这份记录。')}
  }
  return <main style={{height:'100vh',overflow:'auto',background:'var(--bg)',color:'var(--fg)'}}>
    <div style={{maxWidth:840,margin:'auto',padding:24}}>
      <div style={{position:'sticky',top:0,background:'var(--bg)',paddingBlock:14,zIndex:1}}>
        <strong role="status">离线历史审阅 · 只读</strong>
        <p>仅展示保存时的记录。未连接模型，不运行定时任务。退出后正常启动可继续工作。</p>
        <select aria-label="本机对话" style={{maxWidth:'100%'}} value={id} onChange={e=>open(e.target.value)}>
          <option value="">{list&&!list.rows.length?'暂无可读对话':'选择本机对话'}</option>
          {list?.rows.map(c=><option key={c.id} value={c.id}>{c.archived?'已归档 · ':''}{c.title} · {c.id.slice(0,8)}</option>)}
        </select>
        {!!list?.skipped&&<small> {list.skipped} 份记录无法读取</small>}
        {error&&<p role="alert">{error}</p>}
      </div>
      {turns?.length===0&&<p>本对话暂无已保存的消息。</p>}
      {turns?.map((t,i)=><section key={id+'-'+i} style={{marginBlock:18,overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>
        <small>{Object.hasOwn(labels,t.status)?labels[t.status]:'状态待核对'} · 历史快照</small>
        <h3>{typeof t.prompt==='string'?t.prompt:''}</h3>
        {t.items.map((row,k)=>row.kind==='text'&&typeof row.content==='string'?<p key={k}>{row.content}</p>:null)}
        {typeof t.error==='string'&&<p>{t.error}</p>}
        <ProgressMap turn={t}/>
        <ExecutionReceipt turn={t} history/>
      </section>)}
    </div>
  </main>
}
