import {useEffect,useMemo,useState} from 'react'
import {diffLines} from 'diff'
import {BookOpen,FileDiff,History,RefreshCw,RotateCcw,Search} from 'lucide-react'
import {Dialog,IconBtn} from './widgets.jsx'
import {tr,language} from './i18n.mjs'
import './workshop.css'

const date=at=>new Date(at).toLocaleString(language(),{dateStyle:'medium',timeStyle:'short',hour12:false})
const kind=s=>s.from?tr('恢复自 v')+s.from:tr(({create:'首次保存',legacy:'原有技能',update:'更新'})[s.kind])
const same=(a,b)=>a?.description===b?.description&&a?.body===b?.body
const text=s=>s?s.description+'\n\n'+s.body+'\n':''

export function SkillDiff({before,after}){
  const from=text(before),to=text(after)
  const parts=useMemo(()=>diffLines(from,to,{timeout:100})||[{removed:true,value:from},{added:true,value:to}],[from,to])
  const count=prop=>parts.reduce((n,p)=>n+(p[prop]?(p.count??p.value.split('\n').length-1):0),0)
  return <div className="skillDiff">
    <div><FileDiff size={14}/>{from===to?'内容相同':'说明与步骤的变化'}<span className="spacer"/>
      <b className="pos" title="增加行数">+{count('added')}</b><b className="neg" title="移除行数">−{count('removed')}</b></div>
    <pre tabIndex={0} translate="no" aria-label="技能内容差异">{parts.map((p,i)=><span key={i} className={p.added?'inserted':p.removed?'deleted':''}>
      {p.value.replace(/\n$/,'').split('\n').map(x=>(p.added?'+ ':p.removed?'− ':'  ')+x).join('\n')}
    </span>)}</pre>
  </div>
}

function SkillText({skill}){
  return <div className="skillText"><h4>适用场景</h4><p translate="no">{skill.description}</p><h4>工作流</h4><p translate="no">{skill.body}</p></div>
}

function Sheet({skill,stats,restore,busy}){
  const [history,H]=useState(false),[pick,P]=useState(skill.versions[1]||skill)
  const [diff,D]=useState(true),[confirm,C]=useState(false)
  const old=pick.version!==skill.version
  return <>
    <div className="workTitle"><b className="truncate" title={skill.name}>{skill.name}</b><span>v{skill.version}</span></div>
    <nav className="workTabs" aria-label="技能详情">
      <button aria-pressed={!history} onClick={()=>{H(false);C(false)}}><BookOpen size={15}/>摘要</button>
      <button aria-pressed={history} onClick={()=>H(true)}><History size={15}/>版本记录</button>
    </nav>
    {history?<>
      <div className="workScroll" key="history">
        <select aria-label="历史版本" disabled={busy} value={pick.version} onChange={e=>{
          P(skill.versions.find(v=>v.version===+e.target.value));C(false)
        }}>
          {skill.versions.map(v=><option key={v.version} value={v.version}>v{v.version}{v.version===skill.version?'（当前）':''} · {kind(v)} · {date(v.at)}</option>)}
        </select>
        {old&&<div className="workCompare">
          <small>v{skill.version} → v{pick.version}</small><span className="spacer"/>
          <button aria-pressed={diff} onClick={()=>D(true)}>恢复预览</button>
          <button aria-pressed={!diff} onClick={()=>D(false)}>全文</button>
        </div>}
        {old&&diff?<SkillDiff before={skill} after={pick}/>:<SkillText skill={pick}/>}
      </div>
      {old&&<footer className="workActions">
        {confirm?<><span>{tr('恢复为新版本')} · v{pick.version} → v{skill.version+1}</span>
          <button className="btn" autoFocus disabled={busy} onClick={()=>C(false)}>取消</button>
          <button className="btn primary" disabled={busy} onClick={()=>restore(pick)}>确认恢复</button></>
        :<><small>{same(skill,pick)?'内容与当前版本相同。':skill.version>=128?'已达版本上限。':'恢复会保留所有历史版本。'}</small>
          <button className="btn" disabled={same(skill,pick)||busy||skill.version>=128} onClick={()=>C(true)}><RotateCcw size={14}/>恢复为新版本</button></>}
      </footer>}
    </>:<div className="workScroll" key="summary">
      <div className="workMetrics">
        <span>引用轮数 <b>{stats.uses??0}</b></span><span>其中验收通过 <b>{stats.accepted??0}</b></span>
      </div>
      <p className="fine">统计本机保留的对话，合并各版本并去重。</p>
      <SkillText skill={skill}/>
      <small>{kind(skill)} · {date(skill.at)}</small>
    </div>}
  </>
}

export function Workshop({s,act,close,notify}){
  const [list,L]=useState(null),[name,N]=useState(''),[query,Q]=useState(''),[busy,B]=useState(false)
  const [data,S]=useState(null),[refresh,R]=useState(0)
  useEffect(()=>{
    let alive=true
    act('skillList').then(rows=>{if(alive)L(rows||false)})
    return ()=>{alive=false}
  },[refresh])
  const needle=query.trim().toLowerCase()
  const items=(list||[]).filter(r=>(r.name+' '+r.description).toLowerCase().includes(needle))
  const row=items.find(r=>r.name===name)||items[0]
  useEffect(()=>{
    if(!row)return
    let alive=true
    act('skillVersions',{name:row.name}).then(skill=>{if(alive)S({row,skill})})
    return ()=>{alive=false}
  },[row])
  async function restore(pick){
    B(true)
    const result=await act('skillRestore',{name:row.name,base:data.skill.digest,version:pick.version})
    B(false)
    if(result){
      notify(tr('已恢复为 v')+result.version)
      N(result.name);Q('')
    }
    S(null);R(n=>n+1)
  }
  const loading=list===null||row&&data?.row!==row
  const error=list===false||row&&!loading&&!data.skill
  return <Dialog title="技能工坊" close={close} styleName="workshop">
    <div className="workLayout">
      <div className="workIndex">
        <div className="workSearch"><label><Search size={15}/><input aria-label="搜索本机技能" placeholder="搜索本机技能" value={query} disabled={busy} onChange={e=>Q(e.target.value)}/></label>
          <IconBtn label="刷新技能列表" icon={RefreshCw} size={15} disabled={busy} onClick={()=>R(n=>n+1)}/></div>
        <nav aria-label="本机技能">{items.map(r=><button key={r.name} aria-label={r.name} title={r.name} disabled={busy} aria-pressed={r===row} onClick={()=>N(r.name)}>
          <b className="truncate">{r.name}</b><small>v{r.version}</small><small className="truncate" translate="no">{r.description}</small>
        </button>)}</nav>
        {row&&<select aria-label="切换技能" value={row.name} disabled={busy} onChange={e=>N(e.target.value)}>
          {items.map(r=><option key={r.name} value={r.name}>{r.name}</option>)}
        </select>}
        <small title={s.skillRoot}>{tr('本机单文件技能')} · {list?.length||0}</small>
      </div>
      <div className="workSheet">
        {row&&!loading&&!error?<Sheet key={data.skill.digest} skill={data.skill} stats={row} restore={restore} busy={busy}/>
        :<div className="workEmpty" role="status"><BookOpen size={26}/>
          <h3>{loading?'正在读取技能…':error?'无法读取技能，请刷新重试':needle?'没有匹配的技能':'从一次成功的任务开始'}</h3>
          {!loading&&!error&&!needle&&<p>在已完成的回复下选择「验收与复用」，保存技能后就能在这里查看和恢复历史版本。</p>}
        </div>}
      </div>
    </div>
  </Dialog>
}
