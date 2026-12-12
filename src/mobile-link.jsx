import {useEffect,useState} from 'react'
import {Smartphone} from 'lucide-react'
import {call} from './widgets.jsx'

export function MobileLink(){
  const [link,L]=useState({state:'off'}),[project,P]=useState(''),[origin,O]=useState(''),[control,C]=useState(false),[error,E]=useState('')
  const [identity,I]=useState('')
  const [busy,B]=useState(false)
  useEffect(()=>{
    let here=true
    call('init').then(s=>{if(here&&!s.standalone&&s.project!==s.defaultProject)P(s.project)}).catch(()=>{})
    const poll=()=>call('mobileStatus').then(r=>{if(here)L(r)}).catch(()=>{})
    poll()
    const timer=setInterval(poll,1200)
    return ()=>{here=false;clearInterval(timer)}
  },[])
  async function run(op){
    E('');B(true)
    try{L(await call(op,{origin:origin.trim().replace(/\/$/,''),control,project,code:link.code}))}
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
      <input className="formText" aria-label="中继地址" value={origin} placeholder="https://techcode-link.example.workers.dev" onChange={e=>O(e.target.value)}/>
      <label className="toggle"><input type="checkbox" checked={control} onChange={e=>C(e.target.checked)}/>允许使用本地模型接续任务并逐次确认普通文档写入</label>
      <button className="btn primary" disabled={!project||!origin||busy} onClick={()=>run('mobilePair')}>生成配对码</button></>:<>
      <small>{link.origin} · {link.control?'可推进任务':'只读'}</small>
      {link.state==='offline'?<p>连接中断，正在重试…</p>:link.state==='online'?<p>手机已连接</p>:link.state==='pending'?<>
        <p>请核对手机上的六位数字</p><h2 style={{letterSpacing:5}}>{link.code}</h2>
        <button className="btn primary" disabled={busy} onClick={()=>run('mobileConfirm')}>数字一致，允许连接</button>
      </>:link.state==='scan'?<><div style={{margin:'auto',width:210}} dangerouslySetInnerHTML={{__html:link.qr}}/><p className="fine">用手机相机扫码，二维码两分钟内有效。</p></>:<p>正在连接…</p>}
      <small className="fine">单次连接最多 8 小时。锁屏、睡眠或退出会撤销访问并停止手机发起的任务。</small>
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
