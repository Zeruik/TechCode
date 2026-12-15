import {useRef,useState,useEffect} from 'react'
import {ArrowRight,FileSpreadsheet,FolderOpen,Link2,RefreshCw} from 'lucide-react'
import {tr} from './i18n.mjs'
import {basename} from './widgets.jsx'

const reason=state=>({
  data:tr('数值或文字已变'),style:tr('格式有变，原值相同'),
  other:tr('工作簿有变，此格未变'),formula:tr('公式待核算'),
  same:tr('已核对'),unknown:tr('待核实'),slideChanged:tr('演示稿版本已变')
})[state]
const source=row=>basename(row.book)+' · '+row.cell

export function LinkedCells({invoke,scope,locate,disabled,revision}){
  const [rows,R]=useState([]),[open,O]=useState(false),[message,M]=useState(''),[remove,U]=useState('')
  const [checking,C]=useState(false),gen=useRef(0)
  async function fetchRows(op,version){
    const seq=++gen.current
    C(true);M('');U('')
    try{
      if(version)await invoke('unlinkCell',{...scope,version})
      const data=await invoke(op,scope)
      if(seq===gen.current)R(data.rows)
    }catch(e){if(seq===gen.current){M(e.message);R([])}}
    finally{if(seq===gen.current)C(false)}
  }
  useEffect(()=>{
    fetchRows('cellList')
    return ()=>{gen.current++}
  },[revision])
  if(!rows.length&&!message)return null
  return <div className="cellMap">
    {rows.length>0&&<>
      <button className="cellHead" aria-expanded={open} onClick={()=>O(!open)}>
        <FileSpreadsheet size={16}/><b>{tr('表格来源')}</b>
        <small>{rows.length}</small><span className="spacer"/>{open?'−':'+'}
      </button>
      {open&&<>
        <div className="rLine">
          <button disabled={disabled||checking} onClick={()=>fetchRows('checkCells')}><RefreshCw size={13}/>核对数据</button>
          <small>{tr('仅读取已关联的表格')}</small>
        </div>
        {rows.map(row=><div key={row.version} className="cellTrace" data-state={row.state}>
          <div className="rLine"><span title={row.book}>{source(row)}</span><ArrowRight size={13}/>
            <b>{tr('幻灯片')} {row.page} · #{row.key.split('/').at(-1)}</b></div>
          {!!row.state&&<div className="rLine"><strong>{reason(row.state)}</strong>
            <code>{row.source}{row.current&&row.current!==row.source?' → '+row.current:''}</code></div>}
          <div className="rLine">
            {remove===row.version?<><button onClick={()=>U('')}>取消</button>
              <button disabled={disabled||checking} onClick={()=>fetchRows('cellList',row.version)}>确认解除关联</button></>:
              <>
                <button disabled={disabled||checking||row.state==='slideChanged'} onClick={()=>locate(row)}>{row.state==='data'?tr('核对差异'):tr('定位对象')}</button>
                <button disabled={disabled||checking} onClick={()=>U(row.version)}>解除关联</button>
              </>}
          </div>
        </div>)}
      </>}
    </>}
    {message&&<small role="alert">{message}</small>}
  </div>
}

export function CellSource({invoke,scope,suggest,selected,disabled,preview,refresh}){
  const [book,B]=useState(suggest?.book||''),[cell,C]=useState(suggest?.cell||'')
  const [value,V]=useState(null),[busy,P]=useState(false),[message,M]=useState('')
  const block=disabled||busy,live=useRef(true)
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  function reset(){V(null);M('')}
  async function action(op){
    if(block)return
    P(true);M('')
    try{
      const out=await invoke(op,{...scope,key:selected.key,book,cell,version:value?.version})
      if(!live.current)return
      if(op==='chooseCellBook'){
        if(out){reset();B(out)}
      }else if(op==='cellValue')V(out)
      else{V(null);M(tr('已关联'));refresh()}
    }catch(e){if(live.current){M(e.message);V(null)}}
    finally{if(live.current)P(false)}
  }
  return <details className="cellSource" open={!!suggest}>
    <summary><Link2 size={14}/>{tr('从表格填入')}</summary>
    <div className="rLine">
      <button disabled={block} onClick={()=>action('chooseCellBook')}><FolderOpen size={15}/>选择表格</button>
      <input disabled={block} type="text" aria-label="项目内的表格" placeholder="示例.xlsx" value={book} maxLength={500}
        onChange={e=>{reset();B(e.target.value)}}/>
    </div>
    <div className="rLine">
      <input disabled={block} type="text" aria-label="单元格" placeholder="B2" value={cell} maxLength={10}
        onChange={e=>{reset();C(e.target.value.trim().toUpperCase())}}/>
      <button disabled={block||!book.trim()||!cell} onClick={()=>action('cellValue')}>读取单元格</button>
    </div>
    <small>{tr('只使用单元格原值，替换整个文本框。')}</small>
    {value&&<div className="cellSample">
      <div className="rLine"><b>{value.ref.cell}</b><code>{value.ref.source.slice(0,10)}</code></div>
      <strong>{value.text}</strong>
      <div className="rLine">
        {value.match?<button disabled={block} onClick={()=>action('bindCell')}>保留文字并关联</button>:
          <button disabled={block} onClick={()=>preview(value)}>预览表格替换</button>}
      </div>
    </div>}
    {message&&<div role="status">{message}</div>}
  </details>
}
