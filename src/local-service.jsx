import {useEffect,useState} from 'react'
import {RefreshCw} from 'lucide-react'
import {endpointKey,localContextKey,localPresets,localProfile} from './local-profile.mjs'
import {tr} from './i18n.mjs'
import {call,I} from './widgets.jsx'
import './local-service.css'

function key(service){try{return endpointKey(service)}catch{return ''}}
export function LocalService({s,close,sync,busy,setBusy}){
  const [profile,P]=useState(()=>localProfile(s.localService,s.models.local))
  const [list,L]=useState(s.catalog.local?.items||[]),[found,F]=useState([]),[error,E]=useState('')
  const [searching,S]=useState(false)
  const {url,kind,model,manual,chatOnly,context}=profile
  const active=list.find(m=>m.id===model)
  const [reported,R]=useState(null)
  const endpoint=key(profile)
  useEffect(()=>{
    let current=true
    R(null)
    if(model&&endpoint)call('localModelInfo',{service:{url,kind,model},model})
      .then(meta=>{if(current)R({endpoint,model,meta})}).catch(()=>{})
    return ()=>{current=false}
  },[endpoint,model])
  const meta=reported?.endpoint===endpoint&&reported.model===model?reported.meta:active
  const max=meta?.maxContext
  function selectProfile(service,id){
    if(!key(service)){P({...service,model:id,context:0});return}
    const next=localProfile(service,id)
    next.context=s.localContexts?.[localContextKey(service,id)]??next.context
    P(next)
  }
  async function discover(){
    S(true)
    try{F(await call('localDiscover'))}catch(e){E(e.message)}finally{S(false)}
  }
  useEffect(()=>{discover()},[])
  function edit(service,items=[]){
    L(items);E('')
    selectProfile(service,items[0]?.id||'')
  }
  async function submit(use){
    setBusy(true);E('')
    try{
      if(use){
        sync(await call('localSelect',{service:localProfile(profile),model}));close()
      }else{
        const items=await call('localProbe',{service:localProfile(profile)})
        L(items)
        if(!items.length)throw Error(tr('没有可用的本机模型。'))
        if(!items.some(m=>m.id===model))edit(profile,items)
      }
    }catch(e){E(e.message)}finally{setBusy(false)}
  }
  return <div className="service localService">
    <div className="fieldTitle"><b>本机接口</b><button className="link" disabled={busy||searching} onClick={discover}>
      <I icon={RefreshCw} size={14} className={searching?'spin':''}/>检测服务</button></div>
    <fieldset disabled={busy}>
      <div className="localPresets">{localPresets.map(v=>{
        const online=found.find(i=>key(i)===key(v))
        return <button className="btn" key={v.name} title={v.url} aria-pressed={key(v)===key(profile)} onClick={()=>{if(key(v)!==endpoint)edit(v,online?.items)}}>
          {v.name}{online&&<span title={tr('本机可用')}>●</span>}
        </button>
      })}</div>
      <label className="fieldTitle" htmlFor="localUrl">接口地址</label>
      <div className="localFields">
        <select value={kind} aria-label="接口类型" onChange={e=>edit({url,kind:e.target.value})}>
          <option value="ollama">Ollama</option><option value="compatible">OpenAI 兼容</option>
        </select>
        <div className="inputField"><input id="localUrl" value={url} maxLength={240} spellCheck={false} autoComplete="off"
          onKeyDown={e=>{if(e.key==='Enter')submit(false)}} onChange={e=>edit({url:e.target.value.trim(),kind})}/></div>
      </div>
      <div className="fieldTitle"><label htmlFor="localModel">模型名称</label>
        <button className="link" onClick={()=>submit(false)}>刷新列表</button></div>
      <select id="localModel" value={active?model:''} onChange={e=>selectProfile(profile,e.target.value)}>
        <option value="" disabled>{list.length?'选择模型':'请先刷新列表'}</option>
        {list.map(m=><option key={m.id} value={m.id}>{m.id}</option>)}
      </select>
      <div className="fieldTitle"><label htmlFor="localContext">上下文上限</label>
        <input id="localContext" type="number" min="4096" max="2097152" step="1"
          placeholder={tr('自动')}
          value={context||''} onChange={e=>P({...profile,context:Number(e.target.value)})}/>
      </div>
      <div className="contextPresets" role="group" aria-label="上下文快捷设置">
        {[0,32768,131072,262144,983040,1048576].map(n=><button type="button" key={n}
          aria-pressed={context===n} disabled={!!max&&n>max} onClick={()=>P({...profile,context:n})}>
          {n?n/1024+'K':tr('自动')}</button>)}
      </div>
      <p className="fine">可直接输入 Token 数。{max?'模型或服务报告上限 '+max.toLocaleString()+' Token。':'服务尚未报告上限。'}
        {kind==='ollama'?'手动值将在下次推理时传给 Ollama。':'客户端按此值计算预算，实际窗口由本地服务配置。'}</p>
      {kind==='ollama'&&<>
        <label className="toggle"><input type="checkbox" checked={!!profile.tune} onChange={e=>P({...profile,tune:e.target.checked})}/>按内存与 CPU 自动调优</label>
        {profile.tune&&<>
          <div className="fieldTitle"><label htmlFor="localLayers">GPU 层数</label>
            <input id="localLayers" type="number" min="0" max="512" step="1" placeholder={tr('自动')} value={profile.layers??''}
              onChange={e=>P({...profile,layers:e.target.value===''?undefined:Number(e.target.value)})}/>
          </div>
          <p className="fine">自动调整批量、线程和默认上下文。留空由 Ollama 分配显存与内存，0 仅用 CPU。速度和可加载大小取决于硬件。</p>
        </>}
      </>}
      {kind==='compatible'&&<>
        <label className="toggle"><input type="checkbox" checked={!!profile.vision} onChange={e=>P({...profile,vision:e.target.checked})}/>此模型支持图片</label>
        <label className="toggle"><input type="checkbox" checked={manual} onChange={e=>P({...profile,manual:e.target.checked})}/>手动指定思考强度</label>
        <label className="toggle"><input type="checkbox" checked={chatOnly} onChange={e=>P({...profile,chatOnly:e.target.checked})}/>仅聊天，不发送工具</label>
      </>}
    </fieldset>
    <p className="fine">仅连接回环地址，不发送密钥。请确认服务不会转发数据。更换接口会新建对话。子 Agent 需要模型明确支持推理。</p>
    {error&&<p role="alert" className="fine danger">{tr(error)}</p>}
    <div className="actionrow">
      <button className="btn" disabled={busy} onClick={()=>submit(false)}>检查连接</button>
      <button className="btn primary" disabled={busy||!active} onClick={()=>submit(true)}>使用此模型</button>
    </div>
  </div>
}
