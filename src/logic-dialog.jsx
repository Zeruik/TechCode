import {useEffect,useState,useRef} from 'react'
import {Braces,CheckCircle2,CircleAlert,FileDiff,Plus,RefreshCw,RotateCcw,ShieldCheck,X} from 'lucide-react'
import {diffLines} from 'diff'
import {points,separators,syntaxNames} from './logic-points.mjs'
import {call} from './widgets.jsx'
import {tr} from './i18n.mjs'

function output(value){
  if(value===null)return '—'
  if(typeof value==='boolean')return value?tr('匹配'):tr('不匹配')
  return JSON.stringify(value)
}

function Checks({plan}){
  const {checks,passed,original,code}=plan
  const parts=diffLines(original,code)
  const [all,A]=useState(false)
  return <div className="logicReview">
    <b className="inline"><FileDiff size={16}/>代码差异 <small translate="no">{points[plan.id].target}</small></b>
    <div className="logicDiff" aria-label="代码差异" translate="no">{parts.map((p,i)=>
      <pre className={p.added?'plus':p.removed?'minus':''} key={i}>{
        p.value.replace(/\n$/,'').split('\n').map((line,k)=><span key={k}><b>{p.added?'+':p.removed?'−':' '}</b><code>{line.split(/(?=\.\w+\()/).map((token,j)=><span key={j}>{!!j&&<wbr/>}{token}</span>)}</code></span>)}
      </pre>)}</div>
    <div className="split">
      <b className={'inline verdict '+(passed?'plus':'minus')}>{passed?<CheckCircle2 size={16}/>:<CircleAlert size={16}/>}
        {tr(passed?'测试通过':'测试未通过，未应用补丁。')} · {checks.filter(c=>c.after===c.expected).length}/{checks.length}</b>
      <button className="link" aria-expanded={all} onClick={()=>A(!all)}>{tr(all?'收起':'全部测试')}</button>
    </div>
    <table><thead><tr><th>样例</th><th>原版</th><th>补丁</th><th>预期结果</th></tr></thead>
      <tbody>{checks.filter(c=>all||c.user||c.after!==c.expected).map((c,i)=><tr key={i}>
        <td translate="no">{c.args.map(x=>JSON.stringify(x)).join(' · ')}</td>
        <td>{output(c.before)}</td><td className={c.after===c.expected?'plus':'minus'}>{output(c.after)}</td><td>{output(c.expected)}</td>
      </tr>)}</tbody>
    </table>
  </div>
}

function Example({id,row,n,update,remove}){
  const p=points[id],matching=p.kind==='match'
  const options=matching?[true,false]:id==='table'?separators:syntaxNames
  const select=(index,values)=> <select value={String(row[index])} onChange={e=>update(index,values.find(x=>String(x)===e.target.value))}>
    {values.map(v=><option key={String(v)} value={String(v)}>{typeof v==='boolean'?output(v):v==='\t'?'Tab':v}</option>)}
  </select>
  return <div className="logicCase">
    <span className="logicIndex">{n+1}</span>
    <label>{tr(matching?'待搜索文本':id==='code'?'代码块语言':'表格首行')}
      <input value={row[0]} spellCheck={false} maxLength={160} onChange={e=>update(0,e.target.value)}/></label>
    {matching&&<label>搜索词<input value={row[1]} spellCheck={false} maxLength={160} onChange={e=>update(1,e.target.value)}/></label>}
    {id==='table'&&<label>格式{select(1,['csv','tsv'])}</label>}
    <label>预期结果{select(row.length-1,options)}</label>
    {remove&&<button className="iconBtn" title="删除" onClick={remove}><X size={16}/></button>}
  </div>
}

export function LogicDialog({s,act}){
  const view=s.logicView||{},rows=view.rows||[]
  const [id,I]=useState(rows[0]?.id||'chats'),active=rows.some(r=>r.id===id)
  const [models,L]=useState(null),[model,H]=useState(''),[description,D]=useState('')
  const [apiModels,setApis]=useState([]),[apiId,setApi]=useState(''),[consent,setConsent]=useState(false)
  const api=apiModels.find(x=>x.id===apiId)
  const [samples,S]=useState([points[id].demo]),[plan,P]=useState(null)
  const [message,M]=useState(''),[busy,B]=useState(false)
  const serial=useRef(0),scroll=useRef()
  const reset=()=>{serial.current++;P(null);B(false);M('');call('logicCancel').catch(()=>{})}
  const refresh=async()=>{
    L(null)
    const [names,apis]=await Promise.all([call('logicModels').catch(()=>[]),call('logicApiModels').catch(()=>[])])
    L(names);setApis(apis)
    setApi(id=>apis.some(x=>x.id===id)?id:'')
    setConsent(false)
    H(prev=>[prev,s.repairView?.local,'qwen3.5:4b'].find(m=>names.includes(m))||names[0]||'')
  }
  useEffect(()=>{
    if(!view.disabled)refresh()
    return ()=>{serial.current++;call('logicCancel').catch(()=>{})}
  },[])
  useEffect(()=>{
    if(active){
      const n=serial.current
      call('logicInspect',{id}).then(v=>{if(serial.current===n)P(v)}).catch(()=>{})
    }
  },[id,active])
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=0},[id,!!plan])
  async function run(op){
    const n=++serial.current
    B(op);M('')
    try{
      const result=op==='logicPreview'?await call(op,{model:api?.model||model,id,samples,description,...(api?{apiProvider:api.id,confirmed:consent}:{})}):
        await act(op,op==='logicApply'?{nonce:plan.nonce,confirmed:true}:{id})
      if(n!==serial.current)return
      if(!result){if(!active)P(null);return}
      if(op==='logicPreview')P(result)
      else if(op==='logicRollback'){P(null);M(tr('已恢复官方逻辑'))}
      else M(tr('已应用'))
    }catch(e){if(n===serial.current){M(tr(e.message));if(!active)P(null)}}
    finally{if(n===serial.current)B(false)}
  }
  return <>
    <div className="repairBody logicBody" ref={scroll}>
      <aside className="repairNote"><ShieldCheck size={18}/><span>模型只改所选函数的副本。密钥、权限和更新程序不开放。补丁仅在本版生效，升级后停用。</span></aside>
      {view.notice&&<small>{tr(view.notice)}</small>}
      <label className="repairField"><b>修复范围</b>
        <select value={id} disabled={!!busy} onChange={e=>{
          const key=e.target.value;reset();I(key);D('');S([points[key].demo])
        }}>{Object.entries(points).map(([key,v])=><option key={key} value={key}>{tr(v.label)+(rows.some(r=>r.id===key)?' · '+tr('已应用'):'')}</option>)}</select>
      </label>
      {active||plan?plan&&<Checks plan={plan}/>:<fieldset disabled={!!busy||view.disabled}>
        {!!apiModels.length&&<div className="repairField"><b>模型来源</b>
          <select value={apiId} aria-label="模型来源" onChange={e=>{setApi(e.target.value);setConsent(false)}}>
            <option value="">Ollama</option>
            {apiModels.map(x=><option value={x.id} key={x.id}>{x.name+' · '+x.model}</option>)}
          </select>
          {api&&<label className="fine"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>同意向所选 API 发送修复样例和公开函数片段，可能计费。</label>}
        </div>}
        {!api&&<div className="repairField"><b>Ollama</b><div className="logicModels">
          <select aria-label="本机模型" value={model} onChange={e=>H(e.target.value)}>
            {models?.length?models.map(m=><option key={m}>{m}</option>):<option>{tr(models||view.disabled?'无可用模型':'检测中…')}</option>}
          </select>
          <button className="btn" disabled={!models} onClick={refresh} title="刷新列表"><RefreshCw size={15}/></button>
        </div></div>}
        {!api&&models&&!model&&<small>请启动本机 Ollama 并选择已下载的模型。</small>}
        <label className="logicDesc"><b>问题描述</b>
          <textarea maxLength={320} rows={2} value={description} onChange={e=>D(e.target.value)} placeholder="可选。描述你希望怎样处理这类输入。"/>
        </label>
        <div className="split"><b>复现样例</b><button disabled={samples.length>=4} className="link inline" onClick={()=>S([...samples,[...samples.at(-1)]])}><Plus size={14}/>添加样例</button></div>
        {samples.map((row,i)=><Example key={i} n={i} id={id} row={row}
          update={(index,x)=>S(samples.map((r,k)=>k===i?r.map((v,j)=>index===j?x:v):r))}
          remove={samples.length>1?()=>S(samples.filter((_,j)=>j!==i)):null}/>)}
        <small>可改写示例。至少一个样例须在原版失败。请勿输入隐私信息。</small>
      </fieldset>}
    </div>
    <div className="repairFooter">
      <span role="status">{message||tr(busy==='logicPreview'?'正在生成并测试…':active?'已应用':plan?'尚未应用':api?'使用所选 API':'仅在本机运行')}</span>
      {active?<button className="btn inline" disabled={!!busy} onClick={()=>run('logicRollback')}><RotateCcw size={15}/>一键回滚</button>:
        plan?<><button className="btn" disabled={!!busy} onClick={reset}>修改样例</button>
          <button className="btn primary" disabled={!!busy||!plan.nonce||!plan.passed} onClick={()=>run('logicApply')}>同意应用补丁</button></>:
        busy?<button className="btn" onClick={reset}>取消</button>:
        <button className="btn primary inline" disabled={view.disabled||(api?!consent:!models||!model)} onClick={()=>run('logicPreview')}><Braces size={16}/>生成并测试</button>}
    </div>
  </>
}
