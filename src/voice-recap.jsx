import {useState} from 'react'
import {Check,ListChecks,Trash2,Undo2} from 'lucide-react'
import {tr} from './i18n.mjs'
import {guestLabel,roomSummary,roomLimit,recapMatches,noteKinds,noteGroups,renderGroups} from './room-evidence.mjs'

// Closed-mic view. No capture or model endpoints. Only the current editable
// text is offered for grouping. Unselected lines, outputs and marks stay out.
export function VoiceRecap({lines,show,pending,summary,revise,outline,group,discard,discarding,hang,close,save}){
  const [query,search]=useState(''),[previous,undo]=useState(null)
  const [arranged,setArranged]=useState(false)
  const labels={decision:tr('决定'),todo:tr('待办'),question:tr('待核对'),other:tr('原话')}
  if(outline){
    const result=renderGroups(outline,labels)
    return <div className="roomEnd roomPlan">
      <p>只在本机按原话分组。请核对每行的归类，不会创建任务。</p>
      <div className="roomCategories">
        {outline.map(({text,kind},index)=><label key={index}>
          <select autoFocus={index===0} value={kind} onChange={e=>{
            const choice=e.target.value
            group(rows=>rows.map((row,n)=>index===n?{...row,kind:choice}:row))
          }}>
            {noteKinds.map(id=><option key={id} value={id}>{labels[id]}</option>)}
          </select>
          <span>{text}</span>
        </label>)}
      </div>
      {result.length>roomLimit&&<p role="alert">{tr('摘要过长，请缩短后保存。')} {result.length} / {roomLimit}</p>}
      <div className="roomBar">
        <button onClick={()=>group(null)}>取消</button>
        <button className="roomPost" disabled={result.length>roomLimit} onClick={()=>{
          undo(summary)
          setArranged(true)
          revise(result)
          group(null)
        }}><Check size={15}/>应用分组</button>
      </div>
    </div>
  }
  const hits=recapMatches(lines,query)
  const edit=text=>{
    undo(null)
    // A manually edited outline is free text again. Don't treat old
    // headings as new utterances, or silently undo later edits.
    if(arranged&&!Object.values(labels).some(v=>text.split('\n').includes(v)))setArranged(false)
    revise(text)
  }
  return <div className="roomEnd">
    <p>仅包含你勾选的原话。保存会追加到本对话草稿，并设为本轮不计入记忆。已共享的草稿可在手机查看。</p>
    {lines.some(row=>!row.include)&&<details className="roomRecap">
      <summary>从本次通话补充原话</summary>
      {(lines.length>=5||query)&&<input type="search" placeholder="查找原话或另一种听法" aria-label="查找原话或另一种听法"
        disabled={discard} value={query} onChange={e=>search(e.target.value)} maxLength={200}/>}
      <div>
        {!hits.length&&<p role="status">没有匹配的原话</p>}
        {hits.map(index=>{
          const row=lines[index]
          const insert=question=>{
            const fragment=roomSummary([{...row,question,include:true}],tr(guestLabel))
            // Late additions must not appear under an existing decision.
            if(arranged&&previous!==null){
              const appendix=summary.split('\n\n').at(-1).startsWith(labels.other+'\n')?'\n':'\n\n'+labels.other+'\n'
              revise(summary+appendix+fragment)
              undo(previous+'\n'+fragment)
            }else if(arranged)edit(summary+'\n\n'+labels.other+'\n'+fragment)
            else edit(summary?summary+'\n'+fragment:fragment)
            show(rows=>rows.map((old,i)=>i===index?{...old,include:true}:old))
          }
          return <article key={index}>
            <button disabled={discard} onClick={()=>insert(row.question)}>
              <span>{row.guest&&<b>{tr(guestLabel)} · </b>}{row.question}</span><small>{row.review?'核对后加入':'加入摘要'}</small>
            </button>
            {row.alternate&&<button disabled={discard} onClick={()=>insert(row.alternate)}>
              <span>{row.alternate}</span><small>采用另一种听法</small>
            </button>}
          </article>
        })}
      </div>
    </details>}
    <textarea autoFocus aria-label="通话摘要" placeholder="决定、待办或未解决的问题" value={summary} maxLength={roomLimit} onChange={e=>edit(e.target.value)}/>
    {pending&&<p>未提交的字幕或输入未加入摘要。</p>}
    {summary.length>roomLimit&&<p role="alert">{tr('摘要过长，请缩短后保存。')} {summary.length} / {roomLimit}</p>}
    <div className="roomBar">
      {discard?<><strong>丢弃通话摘要？</strong><button onClick={()=>discarding(false)}>取消</button><button className="roomStop" onClick={close}>确认丢弃</button></>:<>
        <button onClick={hang}><Trash2 size={15}/>丢弃</button>
        {previous!==null?<button onClick={()=>{setArranged(false);edit(previous)}}><Undo2 size={15}/>撤销分组</button>:
          !arranged&&summary.trim()&&summary.length<=roomLimit&&<button onClick={()=>group(noteGroups(summary))}><ListChecks size={15}/>按要点分组</button>}
      </>}
      <button className="roomPost" disabled={discard||!summary.trim()||summary.length>roomLimit} onClick={save}><Check size={15}/>存入本对话草稿</button>
    </div>
  </div>
}
