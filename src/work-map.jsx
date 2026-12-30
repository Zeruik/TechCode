import {ChevronRight,Workflow} from 'lucide-react'
import {tr,language} from './i18n.mjs'
import {toolName} from './providers.mjs'
import {workMap} from './work-map.mjs'
import './work-map.css'

const reasons={team:'并行任务',sources:'多份资料',plan:'分步执行',steps:'工具调用'}
const labels={received:'收到回执',verified:'已验证',running:'执行中',failed:'失败',denied:'已拒绝',
  queued:'已排队',waiting:'等待确认',stopping:'正在停止',stopped:'已停止',partial:'部分完成',
  unknown:'待核实',changed:'核验未通过',checking:'正在验证',done:'本轮结束'}
const warning=new Set(['failed','unknown','changed','denied','partial'])
function name(n){
  if(n.kind==='role')return 'Agent '+n.role+(n.attempt>1?' · '+tr('重试')+' '+(n.attempt-1):'')
    +(n.filesChecked?' · '+tr('已验证')+' '+n.filesChecked:'')
  if(n.join)return tr('汇合')+' · '+tr('全部')+' '+n.join
  if(['tool','JsonCheck','TextStats'].includes(n.kind))return tr('工具调用')
  return tr(toolName(n.kind==='WebSearch'?'Search':n.kind))
}
export function ProgressMap({turn,manual=false,history=false}){
  const map=workMap(turn,{manual,limit:100})
  if(!map||manual!==(map.reason==='manual'))return null
  const title=labels[map.phase]||labels.unknown
  return <details className="workMap">
    <summary><ChevronRight size={14}/><Workflow className="joinIcon" size={14} aria-hidden/><b>{tr('工作图')}</b>
      {reasons[map.reason]&&<span className="mapWhy">{tr(reasons[map.reason])}</span>}
      <span>{history?tr('历史快照'):tr(title)}</span>
      {!!map.check&&<span className="mapWarn">! {tr('待核实')} {map.check}</span>}
    </summary>
    {!!map.nodes.length&&<ol aria-label={tr('执行记录')} tabIndex={0}>
      {map.nodes.map(n=><li key={n.id} data-level={n.kind==='role'?1:n.parent?2:0}>
        <code>{n.id}</code>
        <span className="mapName">{name(n)}</span>
        <span className={warning.has(n.state)?'mapWarn':''}>
          {n.state==='verified'?'✓ ':n.state==='unknown'?'? ':warning.has(n.state)?'× ':''}{tr(labels[n.state]||labels.unknown)}
        </span>
      </li>)}
    </ol>}
    {map.phase==='unknown'?<p>{tr('操作结果待核对。请先检查文件或目标应用，再决定是否重试。')}</p>:
      <p>{tr('回执只说明工具已返回。文件读回一致才标为已验证。')}</p>}
    {map.verified!=null&&<div className="mapFoot">
      <span>{tr('执行记录')} · {map.nodes.length}{map.total>map.nodes.length?' / '+map.total:''} · {tr('已验证')} {map.verified}</span>
      {!!map.at&&<span>{tr('最后更新')} {new Date(map.at).toLocaleTimeString(language())} · #{map.sequence}</span>}
    </div>}
  </details>
}
