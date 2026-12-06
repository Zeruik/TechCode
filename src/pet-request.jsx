import {useState} from 'react'
import {tr} from './i18n.mjs'
import {toolName} from './providers.mjs'
export function PetRequest({s,act}){
  const q=s.request,[text,T]=useState(''),[busy,B]=useState(false)
  const send=async(kind,choice)=>{if(busy)return;B(true);try{await act('petDecision',{kind,scope:s.scope,call:q.call,choice,text:kind==='submit'?text:undefined})}finally{B(false)}}
  return <details open className="petAsk"><summary>{tr(toolName(q.tool))}</summary>
    <pre>{q.summary}</pre>{q.patch&&<div className="comparison">{q.patch.before!=null&&<pre><del>{q.patch.before}</del></pre>}<pre><ins>{q.patch.after}</ins></pre></div>}
    {q.tool==='AskUser'?q.editing?<><textarea value={text} maxLength={2000} onChange={e=>T(e.target.value)} aria-label="自行填写"/>
      <button className="btn" disabled={busy} onClick={()=>send('back')}>返回选项</button><button className="btn primary" disabled={busy||!text.trim()} onClick={()=>send('submit')}>发送</button></>:<>
      {q.options.map((v,i)=><button className="btn" key={i} disabled={busy} onClick={()=>send('choose',i)}>{v}</button>)}
      <button className="btn" disabled={busy} onClick={()=>send('edit')}>自行填写</button></>:<div className="actionrow">
        <button className="btn" disabled={busy} onClick={()=>send('no')}>拒绝</button>
        <button className="btn primary" disabled={busy} onClick={()=>send('yes')}>允许一次</button></div>}
  </details>
}
