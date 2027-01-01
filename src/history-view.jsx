import {useEffect,useRef,useState} from 'react'
import {Archive,BookOpen,WifiOff} from 'lucide-react'
import {ExecutionReceipt} from './chat.jsx'
import {ProgressMap} from './work-map.jsx'
import {setLocale,tr,language} from './i18n.mjs'
import './history-view.css'

const labels={running:'执行中',queued:'已排队',stopped:'已停止',done:'本轮结束',error:'失败',waiting:'等待确认'}
export function HistoryView(){
  const [list,setList]=useState(null),[id,select]=useState(''),[turns,show]=useState(null)
  const [error,warn]=useState(false),seq=useRef(0)
  useEffect(()=>{
    window.desktop.call('historyList').then(r=>{
      if(r.error){warn(true);return}
      setLocale(r.value.language)
      document.documentElement.lang=language()
      document.title='TechCode · '+tr('离线历史审阅')
      setList(r.value)
    }).catch(()=>warn(true))
  },[])
  async function open(next){
    const current=++seq.current
    select(next);show(null);warn(false)
    if(!next)return
    try{
      const r=await window.desktop.call('historyRead',{id:next})
      if(current===seq.current)r.error?warn(true):show(r.value)
    }catch{if(current===seq.current)warn(true)}
  }
  const selected=list?.rows.find(c=>c.id===id)
  return <main className="historyReader">
    <div className="readerBar">
      <strong><BookOpen size={19}/>离线历史审阅</strong>
      <span role="status"><WifiOff size={14}/>只读</span>
    </div>
    <div className="readerPicker">
      <select aria-label={tr('对话')} value={id} onChange={e=>open(e.target.value)}>
        <option value="">{list?(list.rows.length?tr('选择本机对话'):tr('暂无对话')):tr('正在加载')}</option>
        {list?.rows.map(c=><option key={c.id} value={c.id}>{c.archived?tr('已归档')+' · ':''}{c.title||tr('对话')} · {c.id.slice(0,8)}</option>)}
      </select>
      <small>只显示保存时的记录。模型和定时任务均未启动。</small>
      {!!list?.skipped&&<small>{tr('记录不可用')} · {list.skipped}</small>}
    </div>
    <div className="readerPages" key={id}>
      {error?<p role="alert">{tr('记录不可用')}</p>:!id?
        <div className="readerEmpty"><Archive size={38}/>{list?.rows.length?tr('选择本机对话'):tr('历史')}</div>:
        !turns?<p>{tr('正在加载')}</p>:<>
          <h1>{selected?.title||tr('对话')}</h1>
          {!turns.length&&<p>{tr('暂无对话')}</p>}
          {turns.map((t,i)=><section key={i}>
            <small>{tr('历史快照')} · {tr(!t.runNeedsReview&&Object.hasOwn(labels,t.status)?labels[t.status]:'结果待核对')}</small>
            <h2>{typeof t.prompt==='string'?t.prompt:''}</h2>
            {t.items.map((row,k)=>row.kind==='text'&&typeof row.content==='string'?<p key={k}>{row.content}</p>:null)}
            {t.error&&<p className="danger">{t.error}</p>}
            <ProgressMap turn={t} history/>
            <ExecutionReceipt turn={t} history/>
          </section>)}
        </>}
    </div>
  </main>
}
