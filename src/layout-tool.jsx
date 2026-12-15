import {useState,useRef} from 'react'
import {ArrowRight,ChevronDown,Layers,Trash2} from 'lucide-react'
import {tr} from './i18n.mjs'

const distance=n=>+(n/36000).toFixed(3)+' mm'
const percent=n=>+(n/10000).toFixed(4)
const reason=id=>({
  absent:tr('没有图片'),many:tr('多张图片，需指定'),shape:tr('复杂版式或裁剪'),locked:tr('图片受保护'),
  text:tr('标题或正文需核对'),small:tr('疑似装饰图'),bounds:tr('超出页面或与内容重叠')
})[id]
const symbol=({axis,ppm})=>(axis==='x'?'←→':'↑↓')[ppm>0?1:0]

function Diagram({row,rule}){
  if(!row.key)return null
  const frame=rect=>({left:rect.x/row.width*100+'%',top:rect.y/row.height*100+'%',
    width:rect.w/row.width*100+'%',height:rect.h/row.height*100+'%'})
  const image=row.shapes.find(item=>item.key===row.key)
  return <span aria-hidden className="layoutMini" style={{aspectRatio:row.width+'/'+row.height}}>
    {row.shapes.map(obj=><i key={obj.key} className={obj===image?'old':''} style={frame(obj)}/>)}
    <i className="new" style={frame({...image,[rule.axis]:row.after})}/>
  </span>
}

export function SeriesRows({diff}){
  return <div className="layoutChanges">
    <b>{tr('已选页面')} · {diff.series.length} · {symbol(diff.rule)} {percent(Math.abs(diff.rule.ppm))}%</b>
    {diff.series.map(row=><div className="rLine" key={row.key}>
      <span>P{row.page} · #{row.key}</span><span className="spacer"/>
      <code>{distance(row.before)}</code><ArrowRight size={13}/><strong>{distance(row.after)}</strong>
    </div>)}
  </div>
}

// Only normalized displacement is retained. Every survey starts unchecked,
// and a saved rule cannot be presented to the phone as a one-page approval.
export function LayoutTool({view,review,state,invoke,run,busy,sample}){
  const [open,expand]=useState(false),[rule,remember]=useState(null),[loading,wait]=useState(false)
  const [report,show]=useState(null),[picks,pick]=useState([]),[value,set]=useState('')
  const [error,warn]=useState(''),[ready,loaded]=useState(false),[removing,remove]=useState(false)
  const [notice,note]=useState(''),guard=useRef(false)
  const prior={prior:review?.task||state.prior,priorRevision:review?.revision||state.priorRevision}
  const ref={page:view.page,source:view.source,identity:state.identity}
  const rev=rule?.rev||null
  const step=sample?Math.round((review.diff.after-review.diff.before)*1000000/
    (review.diff.field==='x'?view.width:view.height)):rule?.ppm
  const axis=sample?review.diff.field:rule?.axis
  const ppm=Number(value)*10000
  const valid=Number.isFinite(ppm)&&Math.abs(ppm-Math.round(ppm))<1e-6&&Math.abs(ppm)<=250000&&!!Math.round(ppm)
  const dirty=step!==Math.round(ppm)
  const disabled=loading||busy
  const clear=()=>{show(null);pick([]);warn('');note('');remove(false)}
  async function refresh(action,extra={}){
    if(guard.current||busy)return
    guard.current=true;wait(true);clear()
    try{
      const result=await invoke(action,{...ref,rev,...extra})
      if(action==='survey'){show(result);return}
      remember(result);loaded(true)
      set(sample?String(percent(step)):result?String(percent(result.ppm)):'')
      if(action==='saveLayout')note(tr('规则已保存在本项目'))
      if(action==='removeLayout')note(tr('已移除规则'))
    }catch(e){warn(e.message);loaded(false)}
    finally{guard.current=false;wait(false)}
  }
  function toggle(){
    if(!open)refresh('getLayout')
    expand(!open)
  }
  const preview=()=>run(async()=>invoke('layoutPreview',{...ref,...prior,rev,
    selection:{start:report.start,version:report.version,pages:picks.slice().sort((a,b)=>a-b)}}))
  return <section className="layoutTool">
    <button type="button" aria-expanded={open} disabled={disabled} onClick={toggle}>
      <Layers size={15}/><b>{tr(sample?'从这次移动提取规则':'图片排版规则')}</b><span className="spacer"/><ChevronDown size={15}/>
    </button>
    {open&&<div className="layoutBody">
      {error&&<div role="alert">{error}</div>}
      {notice&&<small role="status">{notice}</small>}
      {ready&&!rule&&!sample&&<small>{tr('先移动一张图片，再从差异预览中保存规则。')}</small>}
      {ready&&(rule||sample)&&<>
        <small>{tr('只保存相对位移。单图逐页选，标题、图片比例及母版保持不变。')}</small>
        <label className="rLine">{axis==='x'?tr('按页宽移动'):tr('按页高移动')}
          <input type="number" step="0.0001" min="-25" max="25" value={value} disabled={disabled}
            onChange={e=>{clear();set(e.target.value)}}/>
          % {valid&&<strong>{symbol({axis,ppm})}</strong>}
        </label>
        {!valid&&<small role="alert">{tr('请输入非零位移，最大 25%。')}</small>}
        <div className="rLine">
          {(sample||dirty)&&<button disabled={disabled||!valid} onClick={()=>refresh('saveLayout',{
            ppm:Math.round(ppm),...(sample?{task:review.task,revision:review.revision,version:review.version}:{})})}>
            {tr(rule?'更新本项目规则':'保存为项目规则')}</button>}
          {rule&&!sample&&!dirty&&<button disabled={disabled} onClick={()=>refresh('survey',{start:view.page})}>{tr('从此页预演最多 12 页')}</button>}
          {rule&&<><code>#{rule.rev.slice(0,6)}</code><span className="spacer"/>
            <button aria-label={tr('移除规则')} disabled={disabled} onClick={()=>removing?refresh('removeLayout'):remove(true)}>
              <Trash2 size={14}/>{removing&&tr('确认移除')}</button></>}
        </div>
      </>}
      {!!report&&<>
        <div className="rLine"><b>{tr('逐页预演')} · {picks.length}/{report.rows.length}</b><span className="spacer"/>
          <button disabled={disabled} onClick={()=>pick([])}>{tr('取消选择')}</button>
        </div>
        <div className="layoutList">
          {report.rows.map(row=><label key={row.page} className={row.key?'':'layoutSkip'}>
            {row.key?<input type="checkbox" disabled={disabled} aria-label={'P'+row.page+' · #'+row.key} checked={picks.includes(row.page)}
              onChange={e=>pick(e.target.checked?[...picks,row.page]:picks.filter(p=>p!==row.page))}/>:<i>–</i>}
            <b>P{row.page}</b>
            {row.key?<><Diagram row={row} rule={rule}/><span><b>#{row.key}</b><br/>{distance(row.before)} → {distance(row.after)}</span></>:<span>{reason(row.why)}</span>}
          </label>)}
        </div>
        <div className="rLine"><button disabled={disabled||!picks.length} onClick={preview}>{tr('核对所选修改')} · {picks.length}</button></div>
      </>}
    </div>}
  </section>
}
