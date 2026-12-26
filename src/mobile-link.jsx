import {useEffect,useRef,useState} from 'react'
import {Smartphone,RefreshCw,ShieldCheck,FolderPlus,Settings2,ChevronDown,QrCode,Check,Link2,Cloud} from 'lucide-react'
import {call} from './widgets.jsx'
import {tr} from './i18n.mjs'
import {preferredRelay} from './mobile-preference.mjs'
import {privateRelay,validRelay} from './link-wire.mjs'

const validName=/^[a-z0-9][a-z0-9-]{5,23}$/

function Invitation({link,busy,run}){
  const remaining=Math.max(0,Math.ceil((link.expires-Date.now())/1000))
  const request=link.nameRequest, pin=link.pin
  if(!remaining)return <p role="alert">配对码已过期，请重新生成。</p>
  return <div className="relayInvite">
    <div className="relayInvitationName">
      {!link.automatic?<small>专属中继仅支持扫码。要用配对名，请在生成邀请前选择「自动连接」。</small>
        :link.nameError==='declined'?<small role="status">已拒绝申请，二维码仍有效。要再次使用配对名，请点「断开并撤销」，再生成新邀请。</small>
        :link.nameError?<p role="alert">配对名暂不可用。可扫码连接或更换配对名。</p>
        :!link.name?<small role="status">正在等待配对名，也可以直接扫码。</small>:<>
        <span className="fine">配对名</span>
        <b translate="no" dir="ltr">{link.name}</b>
        {pin?<div className="relayRequest" role="status">
          <span>在自己的手机上输入配对码。请勿转发。</span>
          <strong translate="no" dir="ltr">{pin}</strong>
        </div>:request?<div className="relayRequest" key={request} role="alert">
          <b>有手机请求配对</b>
          <small>仅当你刚在手机输入了这个配对名时，才显示配对码。</small>
          <div>
            <button className="btn" disabled={busy} onClick={()=>run('mobileRejectName')}>拒绝</button>
            <button className="btn primary" disabled={busy} onClick={()=>run('mobileAllowName')}>显示配对码</button>
          </div>
        </div>:<small>在手机点「用配对名连接」，输入上方名称并发起申请。收到申请后，点「显示配对码」查看 8 位码。</small>}
      </>}
    </div>
    {link.qr&&<div className="pairQr" dangerouslySetInnerHTML={{__html:link.qr}}/>}
    <small className="fine">{tr('用 TechCode 手机 App 扫码，二维码两分钟内有效。')} · {remaining} s</small>
  </div>
}

export function MobileLink(){
  const [link,L]=useState({state:'off'}),[project,P]=useState(''),[projects,setProjects]=useState([]),[origin,O]=useState(''),[error,E]=useState('')
  const [identity,I]=useState(''),[saved,S]=useState(''),[remember,R]=useState(true),[custom,customize]=useState(false)
  const [busy,B]=useState(''),[selected,A]=useState([]),[expanded,expand]=useState(false)
  const [trustedPhone,trustPhone]=useState(false),[adding,addPhone]=useState('')
  const addingPhone=!!adding&&adding===link.key&&!link.pending
  const resetForm=()=>{
    A([]);trustPhone(false);setNameInput('');setDays(0);setLocalHub(false);expand(false)
  }
  const [shareAll,share]=useState(false),[days,setDays]=useState(0),[nameInput,setNameInput]=useState(''),[ready,prepared]=useState(false)
  const revision=useRef(0),inFlight=useRef(false),panel=useRef()
  const name=nameInput.trim().toLowerCase()
  const badName=!custom&&!!name&&!validName.test(name)
  const connections=link.connections||[],usable=connections.filter(c=>c.selectable)
  const enabled=usable.filter(c=>selected.includes(c.token)),local=enabled.find(c=>c.id==='local')
  const all=usable.length>0&&enabled.length===usable.length,cloud=enabled.filter(c=>c.id!=='local').map(c=>c.token)
  const [localHub,setLocalHub]=useState(false)
  const automatic=!custom
  const legacyLease=link.automatic&&days>0&&link.state==='online'&&!link.leaseUntil
  const address=origin.trim().replace(/\/$/,'')
  const canHost=custom&&privateRelay(address)
  const blocked=badName?'配对名需 6–24 位，只用英文字母、数字和连字符，首位不能是连字符。':!shareAll&&!project?'请选择一个项目，或新建接力项目。':custom&&!address?'请填写专属地址，或切换为自动连接。':custom&&!validRelay(address)?'请输入受支持的 HTTPS 中继地址，不含端口或路径。':''
  useEffect(()=>{
    let here=true
    call('init').then(s=>{
      if(!here)return
      const options=(s.projects||[]).filter(v=>v&&v!==s.defaultProject)
      setProjects(options)
      if(!s.standalone&&options.includes(s.project))P(s.project)
      const {address,custom}=preferredRelay(s)
      if(address){S(address);O(address);customize(custom)}
      prepared(true)
    }).catch(e=>{if(here)E(e.message)})
    let checking=false
    async function poll(){
      if(checking||inFlight.current)return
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
  useEffect(()=>{
    if(['scan','pending','proof','online'].includes(link.state))
      panel.current?.scrollIntoView({block:'start'})
  },[link.state,link.nameRequest,link.pin])
  async function run(op,key){
    if(inFlight.current)return
    inFlight.current=true
    revision.current++;E('');B(op)
    try{
      if(op==='mobileNewProject'){
        const dir=await call(op)
        setProjects(v=>[...v,dir]);P(dir);share(false)
      }else if(op==='mobileForget'){
        await call(op);S('');O('');R(false);setLocalHub(false);customize(false)
      }else if(op==='mobileIdentity')I(await call(op))
      else if(op==='mobileWorkDecision'){
        await call(op,{id:link.work.id,revoke:true})
        L(await call('mobileStatus'))
      }else if(op==='mobileAllowName'||op==='mobileRejectName'){
        await call(op,{requestId:link.nameRequest})
        L(await call('mobileStatus'))
      }else{
        const args=op==='mobilePair'?{automatic,localHub:canHost&&localHub,origin:automatic?undefined:address,control:!!local,localToken:local?.token,trustedPhone:trustedPhone&&enabled.length>0,
          cloud,...(addingPhone?{add:true,previous:link.key}:{}),project:shareAll?undefined:project,all:shareAll,...(automatic?{name,days}:{days:0})}
          :op==='mobileConfirm'?{code:link.code,remember,key:link.key}:key?{key}:undefined
        const response=await call(op,args)
        L(response)
        if(op==='mobilePair'||op==='mobileRevoke'||op==='mobileFocus')addPhone('')
        if(op==='mobileRefresh')A(v=>v.filter(k=>response.connections?.some(c=>c.token===k&&c.selectable)))
        else A([])
      }
    }
    catch(e){E(e.message)}finally{revision.current++;inFlight.current=false;B('')}
  }
  return <section className="accountBox" data-service="companion" ref={panel}>
    {link?.work&&<div className="relayRequest">
      <b>{link.work.project} · {link.work.model}</b>
      {link.work.state==='requested'?<small>关闭设置以核对手机的申请。</small>:
        <button className="btn" onClick={()=>run('mobileWorkDecision')}>撤销本次手机授权</button>}
    </div>}
    <div className="split"><h3><Smartphone size={17}/> 手机接力 · Beta</h3>
      {link.state!=='off'&&!addingPhone?<button className="btn danger" disabled={!!busy} onClick={()=>run('mobileRevoke',link.key)}>断开并撤销</button>
        :<button className="link relayChoice" aria-expanded={expanded} onClick={()=>expand(v=>!v)}><Settings2 size={14}/>{custom?'专属中继':'自动连接'}<ChevronDown size={14}/></button>}</div>
    {link.key&&<div className="relayScope">
      {link.phones?.map(p=><div key={p.key} className="split">
        <span><Smartphone size={14}/> <b translate="no">{p.code}</b> · {p.state==='online'?tr('已连接'):p.state==='offline'?tr('离线'):tr('正在配对')}</span>
        {p.selected?<small>{tr('当前设备')}</small>:!link.pending&&!addingPhone&&<button className="link" disabled={!!busy} onClick={()=>run('mobileFocus',p.key)}>选为当前设备</button>}
      </div>)}
      {link.phones?.length>1&&<small className="fine">只有当前设备接收主动分享。各手机使用各自的连接授权。</small>}
      {!link.pending&&<div className="split">
        <button className="btn" disabled={!!busy} onClick={()=>{
          resetForm();share(!!link.all);P(link.all?'':link.root||'');addPhone(addingPhone?'':link.key)
        }}>{addingPhone?tr('取消添加'):tr('再连一部手机')}</button>
        {link.phones?.length>1&&!addingPhone&&<button className="link" disabled={!!busy} onClick={()=>run('mobileRevoke')}>全部断开</button>}
      </div>}
    </div>}
    {link.state==='off'||addingPhone?<>
      {expanded&&<section className="relayAdvanced">
        <div className="relayMode">
          <button aria-pressed={!custom} disabled={!!busy} onClick={()=>{setLocalHub(false);customize(false)}}><Cloud size={15}/>自动连接</button>
          <button aria-pressed={custom} disabled={!!busy} onClick={()=>customize(true)}><Link2 size={15}/>专属中继</button>
        </div>
        {!custom?<p className="fine">自动连接时，也可在手机输入配对名。电脑确认请求后，在手机填入电脑显示的配对码。</p>:<>
          <input className="formText relayAddress" autoComplete="off" spellCheck={false} aria-label="中继地址" value={origin} placeholder="https://techcode-link.example.workers.dev" onChange={e=>{O(e.target.value);setLocalHub(false)}}/>
          <small className="fine">*.workers.dev · tc-link.example.org · computer.tailnet.ts.net</small>
          {canHost&&<>
            <label className="toggle"><input type="checkbox" disabled={!!busy} checked={localHub} onChange={e=>setLocalHub(e.target.checked)}/>本次启用本机接力</label>
            {localHub&&<p className="fine">仅监听本机。请先在私有网络配置受信的 HTTPS 反向代理，断开后停止。<br/><code>WSS 443 /link → 127.0.0.1:43278/link</code></p>}
          </>}
          <div className="split"><label className="toggle"><input type="checkbox" checked={remember} onChange={e=>R(e.target.checked)}/>记住已确认的中继地址</label>
            {saved&&<button className="link" disabled={!!busy} onClick={()=>run('mobileForget')}>清除地址</button>}</div>
          {!(canHost&&localHub)&&<button className="link" onClick={()=>run('mobileIdentity')}>查看部署用电脑公钥</button>}
          {!(canHost&&localHub)&&identity&&<code style={{display:'block',userSelect:'all',overflowWrap:'anywhere'}}>{identity}</code>}
        </>}
      </section>}
      <div className="relayScope">
        <div className="split"><b>共享项目</b><button disabled={!!busy||addingPhone} className="link relayChoice" onClick={()=>run('mobileNewProject')}><FolderPlus size={14}/>新建接力项目</button></div>
        <div className="relayMode" role="group" aria-label="共享范围">
          <button aria-pressed={shareAll} disabled={!!busy} onClick={()=>share(true)}>全部项目</button>
          <button aria-pressed={!shareAll} disabled={!!busy} onClick={()=>share(false)}>单个项目</button>
        </div>
        {shareAll?<p className="fine">包含配对时的全部项目、独立对话和归档。已授权的手机共用「手机端」，其他新项目不自动共享。</p>:<>
          {projects.length>0&&<select className="relayProject" aria-label="共享项目" disabled={!!busy} value={project} onChange={e=>P(e.target.value)}>
            {!project&&<option value="">选择项目</option>}{projects.map(p=><option key={p} value={p}>{p}</option>)}
          </select>}
          <p className="fine">手机可查看所选项目的对话和归档。默认仅查看，模型密钥留在电脑。</p>
        </>}
      </div>
      {automatic&&<div className="relaySetup">
        <label className="relayNameField">
          <b>配对名</b>
          <input className="formText" disabled={!!busy} placeholder="留空自动生成" autoCapitalize="none" autoComplete="off" spellCheck={false}
            aria-invalid={badName} value={nameInput} onChange={e=>setNameInput(e.target.value)}/>
        </label>
        <div className="relayLease">
          <b>允许重连</b>
          <div className="relayMode" role="group" aria-label="允许重连">
            <button aria-pressed={days===0} disabled={!!busy} onClick={()=>setDays(0)}>本次连接</button>
            <button aria-pressed={days===3} disabled={!!busy} onClick={()=>setDays(3)}>3 天</button>
            <button aria-pressed={days===7} disabled={!!busy} onClick={()=>setDays(7)}>7 天</button>
          </div>
        </div>
        {badName?<small role="alert">{tr(blocked)}</small>:<>
          <small className="fine">配对名仅用于本次连接，请勿使用真实姓名或账号。</small>
          {days>0&&<small className="fine">有效期内可在更新后重连。完全退出电脑端后需重新配对。</small>}
        </>}
      </div>}
      <div className="mobileGrants">
        <div className="split"><b>允许手机使用的模型连接</b>
          <div className="relayActions">
            <button className="link" disabled={!!busy||addingPhone} onClick={()=>run('mobileRefresh')}><RefreshCw className={busy==='mobileRefresh'?'spin':''} size={13}/>{busy==='mobileRefresh'?'刷新中…':'刷新'}</button>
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
        {enabled.length>0&&<label className="fine"><input type="checkbox" checked={trustedPhone} onChange={e=>trustPhone(e.target.checked)}/> 允许手机管理普通文档权限</label>}
        {enabled.length>0&&trustedPhone&&<small className="fine">允许在手机选择自动批准或记住单个文件。仅限共享项目中可预览的普通文本，电脑设为只读时不能写入。屏幕、终端和系统权限不开放。</small>}
        {enabled.length>0&&<small className="fine">共享对话的文字草稿会双向同步。请勿输入密钥等敏感内容。</small>}
        {cloud.length>0&&<small className="fine">手机可使用所选 API 的额度。切换服务商时，「手机端」保持原对话，最多交接最近 8 轮文字。</small>}
      </div>
      {(!badName&&(blocked||link.blocked||link.issue))&&<p role="alert">{blocked?tr(blocked):link.issue==='busy'?'连接请求过多，请稍后重试。':link.issue==='expired'?'配对码已过期，请重新生成。':
        link.issue==='attempts'?'四位确认码已连续输错 5 次，本次配对已取消。请重新生成。':
        link.issue==='upgradePhone'?'手机应用不支持四位确认码。请先更新手机端，再重新配对。':
        link.issue==='hub'?'本机接力不可用，请检查端口 43278。':
        link.issue==='linkVersion'?'接力协议不兼容。请更新电脑和手机，再重新配对。':
        custom?'中继拒绝连接，请核对部署地址与电脑公钥。':'无法建立通道，请检查电脑时间和网络。'}</p>}
      <div className="relaySubmit">
        <div className="relaySummary"><ShieldCheck size={16}/><small>{shareAll?tr('全部项目'):tr('单个项目')} · {enabled.length?<>{tr('已选')} {enabled.length} / {usable.length} · {trustedPhone?'手机可管理文档审批':tr('普通文件写入需确认')}</>:tr('仅查看')}</small></div>
        <button className="btn primary" disabled={!!blocked||!!busy||!ready} onClick={()=>run('mobilePair')}><QrCode size={15}/>{busy==='mobilePair'?'正在连接…':'生成配对码'}</button>
      </div></>:<>
      <div className="relayCurrent">
        <b className="pathLine">{link.all?tr('全部项目')+' · '+tr('独立对话'):link.root||project}</b>
        <small>{link.automatic?tr('自动连接'):link.origin} · {link.control?tr('可用连接 · ')+link.allowed?.join('、'):tr('只读')}</small>
        {link.localHub&&<small>本机接力 · WSS 443 /link</small>}
        {link.state==='online'&&<small>{tr('手机端')} {link.peerInfo?'v'+link.peerInfo.app:'· '+tr('未提供')} · {link.peerInfo&&tr('接力协议')+' '+link.peerInfo.wire+' · '}WSS 443</small>}
        {link.control&&<small>共享对话的文字草稿会双向同步。请勿输入密钥等敏感内容。</small>}
        {link.leaseUntil>0&&<small>{tr('允许重连至')} {new Date(link.leaseUntil).toLocaleString(document.documentElement.lang)}</small>}
      </div>
      {link.state==='offline'?<p>连接中断，正在重试…</p>:link.state==='online'?<>
        <p className="relaySummary"><Check size={15}/>手机已连接</p>
        {link.background&&<small className="fine">手机在后台，提醒取决于手机设置和系统权限。</small>}
      </>:link.state==='proof'?<div className="relayRequest" role="status">
        <b>请在自己的手机上输入四位确认码</b>
        <strong data-pair-proof="" translate="no" dir="ltr">{link.verificationCode}</strong>
        <small>{tr('尚未授权。请勿转发。剩余 {seconds} 秒，可尝试 {attempts} 次。')
          .replace('{seconds}',Math.max(0,Math.ceil((link.expires-Date.now())/1000))).replace('{attempts}',link.attemptsLeft)}</small>
      </div>:link.state==='pending'?<>
        <p>请核对手机上的六位数字</p><h2 style={{letterSpacing:5}}>{link.code}</h2>
        <p className="fine">允许后，电脑会显示新的四位确认码。在手机上输入正确后才会授权。</p>
        <button className="btn primary" disabled={!!busy} onClick={()=>run('mobileConfirm')}>数字一致，允许连接</button>
      </>:link.state==='scan'?<Invitation link={link} busy={!!busy} run={run}/>:<p>正在连接…</p>}
      {legacyLease?<small role="alert">当前手机仅支持本次连接。请更新手机应用后重新配对。</small>:
        <small className="fine">{link.leaseUntil>0||link.automatic&&days>0?'有效期内可在更新后重连。完全退出电脑端后需重新配对。':'连接期间自动续期。离线过久需重新配对。锁屏、睡眠、退出或撤销会停止手机任务。'}</small>}
    </>}
    {error&&<p role="alert">{tr(error)}</p>}
  </section>
}
