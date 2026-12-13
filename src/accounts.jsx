import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,ShieldCheck,Mail,CodeXml,Unlink,Link as LinkIcon} from 'lucide-react'
import {call,CopyBtn} from './widgets.jsx'
import {tr} from './i18n.mjs'
import './accounts.css'
import {MobileLink} from './mobile-link.jsx'

export function AccountSettings(){
  const [status,S]=useState(null),[busy,B]=useState(''),[code,C]=useState(null),[error,E]=useState(''),[confirm,F]=useState('')
  const serial=useRef(0)
  function cancel(){
    serial.current++;B('');C(null);E('');F('')
    call('accountCancel').catch(()=>{})
  }
  useEffect(()=>{
    call('accountStatus').then(S).catch(e=>E(tr(e.message)))
    return ()=>{serial.current++;call('accountCancel').catch(()=>{})}
  },[])
  async function run(id,op,args){
    const n=++serial.current
    E('');F('');B(id)
    try{
      const r=await call(op,{id,...args})
      if(n!==serial.current)return
      if(r.code)C(r)
      else{C(null);S(await call('accountStatus'))}
    }catch(e){if(n===serial.current){C(null);E(tr(e.message))}}
    finally{if(n===serial.current)B('')}
  }
  function submit(event,id){
    event.preventDefault()
    const f=event.currentTarget,secret=f.elements.secret?.value.trim()
    if(f.elements.secret)f.elements.secret.value=''
    run(id,'accountStart',{method:'oauth',client:f.elements.client.value.trim(),secret})
  }
  const disabled=!!busy||!!code||!status
  const page=(id,settings)=>call('accountPage',{id,settings}).catch(e=>E(tr(e.message)))
  return <div className="linkedAccounts">
    <div className="accountNote"><ShieldCheck size={18}/><small>手机扫码连接需在电脑确认。登录 GitHub 或 Gmail 仅用于对应工具。</small></div>
    <MobileLink/>
    <div className="split"><h3>关联账号</h3>
      <button className="link inline" onClick={()=>call('helpLink',{id:'accounts'}).catch(e=>E(tr(e.message)))}>使用指南<ArrowUpRight size={14}/></button>
    </div>
    <div className="accountNote"><ShieldCheck size={18}/><small>凭据在本机加密。内置 MCP 每次读取前都要你确认，外部插件不会获得凭据。</small></div>
    {error&&<p role="alert">{error}</p>}
    {['github','google'].map(id=>{
      const github=id==='github',row=status?.[id],active=busy===id||github&&!!code,Icon=github?CodeXml:Mail
      return <section key={id} className="accountBox" data-service={id}>
        <header><Icon size={19}/><b>{github?'GitHub':'Gmail'}</b>
          {row?.login&&<small translate="no">{row.login}</small>}
          <button className="link inline" disabled={disabled} onClick={()=>page(id,false)}>管理平台授权<ArrowUpRight size={14}/></button>
        </header>
        <p>{tr(github?'只查看本人近期公有仓库和公开问题标题。提交软件反馈要单独确认。':'申请 Gmail 元数据权限，仅核对邮箱并查询收件箱总数和未读数。不会读信或发信。')}</p>
        {active?<div className="accountFlow">
          {github&&code&&<>
            <code translate="no">{code.code}</code><CopyBtn text={code.code} label="复制"/>
            {!busy&&<button className="btn primary" onClick={()=>run(id,'accountFinish',{nonce:code.nonce})}>打开 GitHub 输入设备码</button>}
          </>}
          {busy&&<small role="status">请保持此页打开，等待授权完成。</small>}
          <button className="btn" onClick={cancel}>取消</button>
        </div>:row?<div className="accountFlow">
          {row.invalid&&<small>系统加密存储不可用，未保存账号。</small>}
          {confirm===id?<><p>断开只清除本机绑定。要撤销平台授权，请打开授权管理页。</p>
            <button className="btn" onClick={()=>F('')}>取消</button>
            <button className="btn primary" onClick={()=>run(id,'accountUnlink',{confirmed:true})}>确认断开</button></>:
            <button className="btn inline" disabled={disabled} onClick={()=>F(id)}><Unlink size={15}/>断开绑定</button>}
        </div>:<>
          {github&&status?.cli&&<button className="btn" disabled={disabled} onClick={()=>run(id,'accountStart',{method:'cli'})}>绑定已登录的 GitHub CLI</button>}
          <p className="fine">{tr(github?'OAuth App 需开启设备授权，仅申请 read:user。':'请启用 Gmail API，创建桌面 OAuth 客户端，将邮箱列为测试用户。')}
            <button className="link inline" disabled={disabled} onClick={()=>page(id,true)}>配置客户端<ArrowUpRight size={13}/></button>
          </p>
          <form className="accountForm" onSubmit={e=>submit(e,id)} autoComplete="off">
            <input name="client" aria-label="Client ID" placeholder="Client ID" maxLength={180} required autoComplete="off" spellCheck={false}/>
            {!github&&<input name="secret" aria-label="Client secret" placeholder="Client secret" type="password" maxLength={128} autoComplete="off"/>}
            <button className="btn inline" type="submit" disabled={disabled}><LinkIcon size={15}/>登录并绑定</button>
          </form>
        </>}
      </section>
    })}
  </div>
}
