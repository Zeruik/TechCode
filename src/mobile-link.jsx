import {useEffect,useRef,useState} from 'react'
import {Smartphone,RefreshCw,ShieldCheck,FolderPlus,Settings2,ChevronDown,QrCode,Check,Link2,Cloud} from 'lucide-react'
import {call} from './widgets.jsx'
import {tr} from './i18n.mjs'
import {preferredRelay} from './mobile-preference.mjs'

export function MobileLink(){
  const [link,L]=useState({state:'off'}),[project,P]=useState(''),[projects,setProjects]=useState([]),[origin,O]=useState(''),[error,E]=useState('')
  const [identity,I]=useState(''),[saved,S]=useState(''),[remember,R]=useState(true),[custom,customize]=useState(false)
  const [busy,B]=useState(''),[selected,A]=useState([]),[expanded,expand]=useState(false)
  const revision=useRef(0),ready=useRef(false)
  const connections=link.connections||[],usable=connections.filter(c=>c.selectable)
  const enabled=usable.filter(c=>selected.includes(c.token)),local=enabled.find(c=>c.id==='local')
  const all=usable.length>0&&enabled.length===usable.length,cloud=enabled.filter(c=>c.id!=='local').map(c=>c.token)
  const automatic=!custom
  const address=origin.trim().replace(/\/$/,'')
  const blocked=!project?'请选择一个项目，或新建接力项目。':custom&&!address?'请填写专属地址，或切换为自动连接。':''
  useEffect(()=>{
    let here=true
    call('init').then(s=>{
      if(!here)return
      const options=(s.projects||[]).filter(v=>v&&v!==s.defaultProject)
      setProjects(options)
      if(!s.standalone&&options.includes(s.project))P(s.project)
      const {address,custom}=preferredRelay(s)
      if(address){S(address);O(address);customize(custom)}
      ready.current=true
    }).catch(e=>{if(here)E(e.message)})
    let checking=false
    async function poll(){
      if(checking)return
      checking=true
      const seq=revision.current
      try{
        const r=await call('mobileStatus')
        if(here&&revision.current===seq){
          L(r)
          if(r.state==='off')A(values=>values.filter(k=>r.connections?.some(c=>c.token===k&&c.selectable)))
        }
      }catch{if(here&&revision.current===seq)E('连接状态读取失败，请重新打开。')}
      finally{checking=false}
    }
    poll()
    const timer=setInterval(poll,1200)
    return ()=>{here=false;clearInterval(timer)}
  },[])
  async function run(op){
    if(busy)return
    revision.current++;E('');B(op)
    try{
      if(op==='mobileNewProject'){
        const dir=await call(op)
        setProjects(v=>[...v,dir]);P(dir)
      }else if(op==='mobileForget'){
        await call(op);S('');O('');R(false);customize(false)
      }else if(op==='mobileIdentity')I(await call(op))
      else{
        const response=await call(op,{automatic,origin:automatic?undefined:address,control:!!local,localToken:local?.token,
          cloud,project,code:link.code,remember})
        L(response)
        if(op==='mobileConfirm'&&!response.automatic)S(remember?response.origin:'')
        if(op==='mobileRefresh')A(v=>v.filter(k=>response.connections?.some(c=>c.token===k&&c.selectable)))
        else A([])
      }
    }
    catch(e){E(e.message)}finally{revision.current++;B('')}
  }
  return <section className="accountBox" data-service="companion">
    <div className="split"><h3><Smartphone size={17}/> 手机接力 · Beta</h3>
      {link.state!=='off'?<button className="btn danger" disabled={!!busy} onClick={()=>run('mobileRevoke')}>断开并撤销</button>
        :<button className="link relayChoice" aria-expanded={expanded} onClick={()=>expand(v=>!v)}><Settings2 size={14}/>{custom?'专属中继':'自动连接'}<ChevronDown size={14}/></button>}</div>
    {link.state==='off'?<>
      {expanded&&<section className="relayAdvanced">
        <div className="relayMode">
          <button aria-pressed={!custom} disabled={!!busy} onClick={()=>customize(false)}><Cloud size={15}/>自动连接</button>
          <button aria-pressed={custom} disabled={!!busy} onClick={()=>customize(true)}><Link2 size={15}/>专属中继</button>
        </div>
        {!custom?<p className="fine">无需配置地址或开放端口。每次扫码创建独立加密通道，关闭电脑端后失效。</p>:<>
          <input className="formText relayAddress" autoComplete="off" spellCheck={false} aria-label="中继地址" value={origin} placeholder="https://techcode-link.example.workers.dev" onChange={e=>O(e.target.value)}/>
          <div className="split"><label className="toggle"><input type="checkbox" checked={remember} onChange={e=>R(e.target.checked)}/>记住已确认的中继地址</label>
            {saved&&<button className="link" disabled={!!busy} onClick={()=>run('mobileForget')}>清除地址</button>}</div>
          <button className="link" onClick={()=>run('mobileIdentity')}>查看部署用电脑公钥</button>
          {identity&&<code style={{display:'block',userSelect:'all',overflowWrap:'anywhere'}}>{identity}</code>}
        </>}
      </section>}
      <div className="split"><b>共享项目</b><button disabled={!!busy} className="link relayChoice" onClick={()=>run('mobileNewProject')}><FolderPlus size={14}/>新建接力项目</button></div>
      {projects.length>0&&<select className="relayProject" aria-label="共享项目" disabled={!!busy} value={project} onChange={e=>P(e.target.value)}>
        {!project&&<option value="">选择项目</option>}{projects.map(p=><option key={p} value={p}>{p}</option>)}
      </select>}
      <p className="fine">手机可查看所选项目的对话和归档。默认仅查看，模型密钥留在电脑。</p>
      <div className="mobileGrants">
        <div className="split"><b>允许手机使用的模型连接</b>
          <div className="relayActions">
            <button className="link" disabled={!!busy} onClick={()=>run('mobileRefresh')}><RefreshCw className={busy==='mobileRefresh'?'spin':''} size={13}/>{busy==='mobileRefresh'?'刷新中…':'刷新'}</button>
            <button className="link" disabled={!!busy||!usable.length} onClick={()=>A(all?[]:usable.map(c=>c.token))}>{all?'取消全选':'全选'}</button>
          </div>
        </div>
        <div className="mobileProviders">
          {connections.map(c=><label key={c.token} className="toggle">
            <input type="checkbox" disabled={!!busy||!c.selectable} checked={enabled.includes(c)}
              aria-label={c.id==='local'?tr('允许使用本地模型')+' · '+c.name:c.name+' API'}
              onChange={e=>A(e.target.checked?[...enabled.map(c=>c.token),c.token]:enabled.filter(r=>r.token!==c.token).map(c=>c.token))}/>
            <span><b>{c.name}{c.id!=='local'?' API':''}</b>
              <small>{!c.selectable?'请先设置模型':c.verified?<>{c.count} {tr('个模型')}</>:c.cached?'缓存 · 待验证':'手动配置 · 待验证'}</small>
            </span>
          </label>)}
        </div>
        {!connections.length&&<small className="fine">暂无已配置的连接。请先在「模型连接」中保存 API，或启动本地模型服务。</small>}
        {cloud.length>0&&<small className="fine">手机可使用所选 API 的额度。发送前会再次提示，跨服务商将新建对话。</small>}
      </div>
      <div className="relaySummary"><ShieldCheck size={16}/><small>{enabled.length?<>{tr('已选')} {enabled.length} / {usable.length} · {tr('普通文件写入需确认')}</>:tr('仅查看')}</small></div>
      {(blocked||link.blocked||link.issue)&&<p role="alert">{blocked?tr(blocked):link.issue==='busy'?'连接请求过多，请稍后重试。':link.issue==='expired'?'配对码已过期，请重新生成。':custom?'中继拒绝连接，请核对部署地址与电脑公钥。':'无法建立通道，请检查电脑时间和网络。'}</p>}
      <button className="btn primary" disabled={!!blocked||!!busy||!ready.current} onClick={()=>run('mobilePair')}><QrCode size={15}/>{busy==='mobilePair'?'正在连接…':'生成配对码'}</button></>:<>
      <p className="pathLine">{link.root||project}</p>
      <small>{link.automatic?tr('自动连接'):link.origin} · {link.control?tr('可用连接 · ')+link.allowed?.join('、'):tr('只读')}</small>
      {link.state==='offline'?<p>连接中断，正在重试…</p>:link.state==='online'?<p className="relaySummary"><Check size={15}/>手机已连接</p>:link.state==='pending'?<>
        <p>请核对手机上的六位数字</p><h2 style={{letterSpacing:5}}>{link.code}</h2>
        <button className="btn primary" disabled={!!busy} onClick={()=>run('mobileConfirm')}>数字一致，允许连接</button>
      </>:link.state==='scan'?<><div className="pairQr" dangerouslySetInnerHTML={{__html:link.qr}}/><p className="fine">用 TechCode 手机 App 扫码，二维码两分钟内有效。</p><small className="fine">{Math.max(0,Math.ceil((link.expires-Date.now())/1000))} s</small></>:<p>正在连接…</p>}
      <small className="fine">连接期间自动续期。离线过久需重新配对。锁屏、睡眠、退出或撤销会停止手机任务。</small>
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
