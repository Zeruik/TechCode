import {useEffect,useState} from 'react'
import {Smartphone} from 'lucide-react'
import {call} from './widgets.jsx'

export function MobileLink(){
  const [link,L]=useState({state:'off'}),[project,P]=useState(''),[origin,O]=useState(''),[control,C]=useState(false),[error,E]=useState('')
  const [identity,I]=useState(''),[saved,S]=useState(''),[remember,R]=useState(true)
  const [busy,B]=useState(false),[cloud,A]=useState([])
  const connections=link.connections||[]
  const local=connections.some(c=>c.id==='local')
  const enabled=cloud.filter(t=>connections.some(c=>c.token===t))
  const apis=connections.filter(c=>c.id!=='local')

  useEffect(()=>{
    let here=true
    call('init').then(s=>{
      if(!here)return
      if(!s.standalone&&s.project!==s.defaultProject)P(s.project)
      if(s.mobileRelay){S(s.mobileRelay);O(value=>value||s.mobileRelay)}
    }).catch(()=>{})
    const poll=()=>call('mobileStatus').then(r=>{if(here)L(r)}).catch(()=>{})
    poll()
    const timer=setInterval(poll,1200)
    return ()=>{here=false;clearInterval(timer)}
  },[])
  async function run(op){
    E('');B(true)
    try{L(await call(op,{origin:origin.trim().replace(/\/$/,''),control:control&&local,cloud:enabled,project,code:link.code,remember}))
      if(op==='mobileConfirm'&&remember)S(link.origin)
      if(op!=='mobileConfirm'){A([]);C(false)}
    }
    catch(e){E(e.message)}finally{B(false)}
  }
  return <section className="accountBox" data-service="companion">
    <div className="split"><h3><Smartphone size={16}/> 手机接力 · Beta</h3>
      {link.state!=='off'&&<button className="btn danger" disabled={busy} onClick={()=>run('mobileRevoke')}>断开并撤销</button>}</div>
    <p className="pathLine">{link.root||project||'请先进入一个独立的项目文件夹。'}</p>
    {link.state==='off'?<>
      <p className="fine">只连接你信任的 Cloudflare Worker。扫码后需在电脑确认。此项目的历史与归档对话均可查看。</p>
      <button className="btn" onClick={()=>call('mobileIdentity').then(I).catch(e=>E(e.message))}>查看部署用电脑公钥</button>
      {identity&&<code style={{display:'block',userSelect:'all',overflowWrap:'anywhere'}}>{identity}</code>}
      {link.blocked&&<p role="alert">中继拒绝连接，请核对部署地址与电脑公钥。</p>}
      <input className="formText" autoComplete="off" spellCheck={false} aria-label="中继地址" value={origin} placeholder="https://techcode-link.example.workers.dev" onChange={e=>O(e.target.value)}/>
      <div className="split"><label className="toggle"><input type="checkbox" checked={remember} onChange={e=>R(e.target.checked)}/>记住已确认的中继地址</label>
        {saved&&<button className="link" onClick={async()=>{try{await call('mobileForget');S('');O('');R(false)}catch(e){E(e.message)}}}>清除地址</button>}</div>
      <div className="mobileGrants">
        <b>允许手机使用的模型连接</b>
        <small className="fine">不选时仅可查看。手机可调整模型与思考强度，普通文档写入仍需逐次确认。</small>
        <label className="toggle"><input type="checkbox" checked={control&&local} disabled={!local||busy} onChange={e=>C(e.target.checked)}/>允许使用本地模型{local?' · '+connections.find(c=>c.id==='local').name:''}{!local?'（未检测到可用模型）':''}</label>
        {apis.length>0?<><div className="mobileProviders">{apis.map(c=>
          <label key={c.token} className="toggle"><input type="checkbox" disabled={busy} checked={enabled.includes(c.token)}
            onChange={e=>A(e.target.checked?[...enabled,c.token]:enabled.filter(t=>t!==c.token))}/>{c.name} API</label>)}</div>
          <small className="fine">勾选后，手机可使用电脑的 API 额度。发送前手机会提示费用与共享范围，密钥只留在电脑。跨服务商将新建对话。</small></>:
          <small className="fine">在「模型连接」中验证 API 并刷新列表后，可在这里选择服务商。</small>}
      </div>
      <button className="btn primary" disabled={!project||!origin.trim()||busy} onClick={()=>run('mobilePair')}>生成配对码</button></>:<>
      <small>{link.origin} · {link.control?'可用连接 · '+link.allowed?.join('、'):'只读'}</small>
      {link.state==='offline'?<p>连接中断，正在重试…</p>:link.state==='online'?<p>手机已连接</p>:link.state==='pending'?<>
        <p>请核对手机上的六位数字</p><h2 style={{letterSpacing:5}}>{link.code}</h2>
        <button className="btn primary" disabled={busy} onClick={()=>run('mobileConfirm')}>数字一致，允许连接</button>
      </>:link.state==='scan'?<><div className="pairQr" dangerouslySetInnerHTML={{__html:link.qr}}/><p className="fine">用 TechCode 手机 App 扫码，二维码两分钟内有效。</p><small className="fine">{Math.max(0,Math.ceil((link.expires-Date.now())/1000))} s</small></>:<p>正在连接…</p>}
      <small className="fine">连接期间自动续期。离线过久需重新配对。锁屏、睡眠、退出或撤销会停止手机任务。</small>
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
