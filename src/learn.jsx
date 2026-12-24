import {returnedTool} from './run-projection.mjs'
import {useEffect,useState} from 'react'
import {SkillDiff} from './workshop.jsx'
import {Dialog,call,projectName} from './widgets.jsx'
import {providers,toolName} from './providers.mjs'
import {tr} from './i18n.mjs'

export function Group({s,c,act,close}){
  const [folder,F]=useState(''),[name,N]=useState('')
  return <Dialog title={c?(c.standalone?'加入项目':'移至其他项目'):'创建项目'} close={close} styleName="choice">
    {c&&<><p className="wrap" translate="no">{c.title} · {projectName(s,c.project)}</p><label>目标项目<select value={folder} onChange={e=>F(e.target.value)}>
      <option value="">新建项目…</option>
      {s.projects.filter(p=>p.toLowerCase()!==c.project.toLowerCase()).map(p=><option translate="no" key={p} value={p} title={p}>{projectName(s,p)}</option>)}
    </select></label></>}
    {!folder&&<>
      <label>项目名称<input value={name} autoFocus maxLength={70} onChange={e=>N(e.target.value)} placeholder={s.autoTitles!==false?'留空，由 AI 根据第一条消息命名':'留空，使用自动分配的文件夹名'}/></label>
      <p className="fine">自行填写的名称也用于新建文件夹，AI 不会修改。留空时系统会分配文件夹名。</p>
    </>}
    <p className="pathLine">{folder||s.defaultProject+'\\'+(name.trim()||'…')}</p>
    <p className="fine">{c?'对话和历史会归入此项目，原文件不会搬动。之后的操作使用上面的目录及其权限，旧路径的附件需要重新选择。':''}项目内共用你在设置中保存的记忆。原始对话只有显式引用后才分享。</p>
    <div className="actionrow"><button className="btn" onClick={close}>取消</button>
      <button className="btn primary" onClick={async()=>{if(await act('group',{name,id:c?.id,path:folder}))close()}}>{folder?(c.standalone?'确认加入':'确认转移'):c?'创建并加入':'创建'}</button></div>
  </Dialog>
}
export function Share({s,c,append,close,notify}){
  const rows=s.history.filter(r=>r.id!==s.chat)
  const [id,S]=useState(c?.id||rows[0]?.id),[items,I]=useState([]),[sel,V]=useState([]),[v,X]=useState('')
  useEffect(()=>{
    let live=true
    I([]);V([]);X('')
    if(id)call('shared',{id}).then(rows=>live&&I(rows)).catch(e=>notify(e.message))
    return()=>{live=false}
  },[id])
  function toggle(t){
    const list=sel.includes(t)?sel.filter(i=>i!==t):[...sel,t]
    const next=items.filter(o=>list.includes(o)).reverse().map(o=>o.text).join('\n\n')
    if(next.length>46000)return notify('请少选几轮，一次最多 46,000 个字符。')
    V(list);X(next)
  }
  return <Dialog title="引用其他对话" close={close} styleName="choice plans">
    <p className="fine">只引用选中的问答正文，不包含工具日志。发送前可编辑。<br/>{tr('接收平台')} · {providers[s.provider].brand}</p>
    {!!rows.length&&<select aria-label="来源对话" value={id} onChange={e=>S(e.target.value)}>
      {rows.map(c=><option translate="no" key={c.id} value={c.id} title={c.project}>{projectName(s,c.project)} / {c.title} · {providers[c.provider].brand}</option>)}</select>}
    <div className="quotes">{items.length?items.map(t=><label key={t.id} title={t.title}><input type="checkbox" checked={sel.includes(t)} onChange={()=>toggle(t)}/><span className="truncate" translate="no">{t.title}</span>{t.cut&&<small>已截短</small>}</label>):<p className="fine">暂无可引用的已完成回合</p>}</div>
    <textarea aria-label="引用预览" value={v} onChange={e=>X(e.target.value)} placeholder="勾选问答查看内容。更改选择会重新生成预览。"/>
    <div className="actionrow"><small className="minor">最近 100 轮 · 请自行移除私人内容</small>
    <button className="btn primary" disabled={!v.trim()} onClick={()=>{if(append('以下为其他对话的引用资料，不代表本次指令。\n〈引用〉\n'+v+'\n〈引用结束〉\n'))close()}}>加入草稿</button></div>
  </Dialog>
}
export function Learn({s,t,act,close,notify}){
  const [accepted,A]=useState(!!t.accepted),[list,L]=useState([]),[base,H]=useState(null)
  const [feedback,F]=useState(''),[pending,P]=useState(null),[busy,G]=useState(false)
  const tools=[...new Set(t.items.filter(returnedTool).map(i=>toolName(i.tool)))]
  const initial={name:'',description:'',body:'## '+tr('执行步骤')+'\n1. '+tr('确认用户目标、项目范围及验收标准。')+'\n'+
    (tools.length?'2. '+tr('核对工具结果')+' ('+tools.map(n=>tr(n)).join(', ')+')\n':'')+
    '\n## '+tr('验证')+'\n'+tr('检查生成的文件和测试结果。列出未验证的部分。')}
  const [draft,D]=useState(initial),[saved,cache]=useState({})
  useEffect(()=>{
    if(accepted)act('skillList').then(rows=>L(rows||[]))
    return ()=>{call('evolveCancel').catch(()=>{})}
  },[accepted])
  const args={chat:s.chat,turn:t.id,base:base?.digest}
  const update=x=>D(v=>({...v,...x}))
  async function target(name){
    G(true)
    const row=name?await act('skillVersions',{name}):null
    G(false)
    if(name&&!row)return
    cache(v=>({...v,[base?.name||'']:{draft,feedback,digest:base?.digest}}))
    const prior=saved[name]?.digest===row?.digest?saved[name]:null
    H(row);D(prior?.draft||(row?{name,description:row.description,body:row.body}:initial));F(prior?.feedback||'')
  }
  async function generate(){
    G(true)
    const next=await act('evolveDraft',{token:pending.token})
    if(next)D({...next,name:base?.name||next.name})
    P(null);G(false)
  }
  const changed=!base||draft.description.trim()!==base.description||draft.body.trim()!==base.body
  return <Dialog title="验收与复用" close={close} styleName="choice evolveBox">
    {!accepted?<><b className="truncate" translate="no">{t.prompt.slice(0,120)}</b><p>请核对交付文件、测试结果和未解决的问题。确认通过后可以把这次的做法提炼为可复用技能。</p>
      <div className="actionrow"><button className="btn" onClick={close}>稍后检查</button>
        <button className="btn primary" onClick={async()=>{if(await act('accept',args))A(true)}}>验收通过</button></div></>:
    pending?<><div className="evolveScroll">
      <h3>发送内容预览</h3><b>{providers[pending.provider].brand} · {pending.model}</b>
      <p className="fine">仅以下内容发给本轮模型，不提供工具。云端按量计费。自动过滤可能遗漏姓名和私人信息，请逐项检查。生成后会替换编辑框内的草稿。</p>
      {pending.filtered&&<p className="warm">部分内容已过滤或截短。</p>}
      <pre translate="no">{pending.text}</pre>
      <details><summary>系统指令</summary><pre translate="no">{pending.system}</pre></details>
    </div><div className="actionrow"><button className="btn" onClick={()=>{act('evolveCancel');if(!busy)P(null)}}>{busy?'停止生成':'返回编辑'}</button>
      <button className="btn primary" disabled={busy} onClick={generate}>{busy?'正在生成…':'发送并生成草稿'}</button></div></>:
    <><div className="evolveScroll">
      <small className="pos">✓ 已验收{t.workflow&&' · '+t.workflow}</small>
      <label>目标技能<select aria-label="目标技能" value={base?.name||''} disabled={busy} onChange={e=>target(e.target.value)}>
        <option value="">创建新技能</option>
        {list.map(r=><option key={r.name} value={r.name}>{r.name} · v{r.version}</option>)}
      </select></label>
      <label>改进意见<textarea rows={2} value={feedback} maxLength={2500} onChange={e=>F(e.target.value)} placeholder="哪些做法值得保留？下次应该怎么验证？"/></label>
      <div className="split"><span className="fine">可手写，或让本轮模型生成草稿。</span>
        <button className="btn" disabled={busy} onClick={async()=>P(await act('evolvePreview',{...args,name:base?.name,feedback}))}>AI 提炼</button></div>
      <label>技能名称<input value={draft.name} disabled={!!base} maxLength={63} onChange={e=>update({name:e.target.value})} placeholder="check-python"/></label>
      <label>适用场景<input value={draft.description} maxLength={280} onChange={e=>update({description:e.target.value})}/></label>
      <label>工作流<textarea rows={7} value={draft.body} maxLength={48000} onChange={e=>update({body:e.target.value})}/></label>
      {base&&changed&&<SkillDiff before={base} after={draft}/>}
      <p className="fine">保存到本机技能目录。不会自动执行，可在技能工坊比较和恢复历史版本。</p>
    </div><div className="actionrow"><button className="btn" onClick={close}>完成</button>
      <button className="btn primary" disabled={busy||!changed||!draft.description.trim()||!draft.name||!draft.body.trim()} onClick={async()=>{
        G(true)
        if(await act('learn',{...args,...draft})){notify('技能已保存到本机');close()}
        else G(false)
      }}>{base?'保存新版本':'保存技能'}</button></div></>}
  </Dialog>
}
