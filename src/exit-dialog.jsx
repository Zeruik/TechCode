import {useEffect,useRef,useState} from 'react'
import {TerminalSquare,ListTodo,FilePenLine} from 'lucide-react'
import {Dialog,call} from './widgets.jsx'
import {tr} from './i18n.mjs'
import './exit-dialog.css'

export function ExitDialog({request,close,notify}){
  const {token,scope:{terms,tasks,files,dirty,tray}}=request
  const [busy,B]=useState(false),handled=useRef(false)
  useEffect(()=>()=>{if(!handled.current)call('exitDecision',{token,decision:'cancel'}).catch(()=>{})},[token])
  async function accept(decision){
    if(handled.current)return
    B(true);handled.current=true
    try{if(await call('exitDecision',{token,decision}))close()}
    catch(e){notify(e.message);handled.current=false;B(false)}
  }
  function group(Icon,title,labels,count=labels.length){
    if(!count)return null
    return <section><h3><Icon size={16}/>{title}<span>{count}</span></h3>
      <ol>{labels.map((label,i)=><li key={i} data-no-i18n>{label}</li>)}</ol></section>
  }
  return <Dialog title={tr('退出 TechCode')} close={close} styleName="exitDialog">
    <div className="exitEffects">
      {!!terms.length&&<p>退出将结束所有集成终端和其中运行的程序。</p>}
      {!!tasks.length&&<p>运行中和排队的任务将停止，已写入的文件会保留。</p>}
      {!!dirty&&<p>{tr('代码模式有 {count} 个未保存文件。退出后会丢失修改。').replace('{count}',dirty)}</p>}
      {group(TerminalSquare,tr('终端'),terms.map(r=>r.project+(r.pid?' · PID '+r.pid:'')))}
      {group(ListTodo,tr('任务队列'),tasks.map(r=>(r.title||r.model)+(r.waiting?' · '+tr('排队')+' '+r.waiting:'')))}
      {group(FilePenLine,tr('未保存'),files,dirty)}
    </div>
    <footer><button className="btn" autoFocus disabled={busy} onClick={close}>取消</button>
      {tray&&<button className="btn" disabled={busy} onClick={()=>accept('background')}>保留在托盘</button>}
      <button className="btn danger" disabled={busy} onClick={()=>accept('exit')}>停止并退出</button></footer>
  </Dialog>
}
