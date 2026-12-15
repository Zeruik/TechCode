import './upgrade.css'
import {RepairDialog} from './repair-dialog.jsx'
import {useState} from 'react'
import {Dialog} from './widgets.jsx'
import {ArrowUpRight,RefreshCw,Download,ShieldCheck,CircleHelp,ExternalLink,UserRound} from 'lucide-react'
import {Guide} from './guide.jsx'
import {tr} from './i18n.mjs'
export function Help({s,close,act,go,initial=false}){
  const [guide,G]=useState(initial),u=s.update||{}
  const [desk,repair]=useState(null)
  const errorText=u.errorKind==='signature'?'此版本不是官方签名包，无法在应用内安装，请手动下载。':u.error
  if(desk)return <RepairDialog s={s} close={close} act={act} mode={desk} back={()=>repair(null)}/>
  if(guide)return <Guide close={close} go={go} repair={repair} back={()=>G(false)}/>
  const link=(id,label)=><button className="inline link" onClick={()=>act('helpLink',{id})}>{tr(label)}<ArrowUpRight size={14}/></button>
  return <Dialog title="关于 TechCode" close={close} styleName="plans helpPage">
    <div className="aboutBody">
      <header><img src="xiaohong.webp" width={58} alt="小红"/><div><h2>TechCode <small>v{s.version}</small></h2><span>TechCode · {s.os} {s.arch}</span></div>
        <button className="btn" onClick={()=>G(true)}><CircleHelp size={16}/>使用指南</button></header>
      <div className="split"><b>TechABJ</b><button className="link" onClick={()=>repair("repair")}>快速修复</button>{link('profile','GitHub @Zeruik')}</div>
      <p className="fine">工程 · 机器人 · AI · 嵌入式开发</p>
      <div className="split">
        <button className="btn inline" onClick={()=>go({type:'pref',tab:'accounts'})}><UserRound size={15}/>登录与关联账号</button>
        {link('website','官网 · zeruik.top')}
      </div>
      <section className="aboutUpdate">
        <div className="split"><b>软件更新</b><button className="link" onClick={()=>go({type:'whatsNew'})}>本次更新</button>{link('releases','发布记录')}</div>
        <p>{u.restart?tr('更新已安装，请保存工作后重新打开 TechCode。'):u.installing?tr('正在安装…'):u.busy?tr('正在连接或下载，请稍候…'):u.error?tr(errorText):u.cached?tr('当前安装 v')+s.version:u.available?tr('可升级至 v')+u.v:u.time?tr('无需升级 · 最新发布 v')+u.v:tr('当前安装 v')+s.version}</p>
        {u.cached&&<p className="fine">{tr('上次成功检查')} · v{u.v} · {new Date(u.verifiedAt).toLocaleString()}</p>}
        <div className="releaseOptions"><label className="toggle"><input type="checkbox" checked={!!u.auto} onChange={e=>act('updateAuto',{value:e.target.checked})}/>每天首次启动时检查更新</label>
          <label className="toggle"><input type="checkbox" disabled={!u.auto} checked={!!u.autoDownload} onChange={e=>act('updateConfigure',{download:e.target.checked})}/>发现新版本后自动下载</label>
          {u.idleSupported&&<label className="toggle"><input type="checkbox" disabled={!u.auto||!u.autoDownload} checked={!!u.idleInstall} onChange={e=>act('updateConfigure',{idle:e.target.checked})}/>空闲五分钟后自动安装并重新打开</label>}</div>
        {u.idleInstall&&<p className="fine">仅在没有任务、终端、草稿和未保存文件时升级。选择稍后会跳过本次自动安装。</p>}
        <p className="fine">更新来自官方 GitHub Releases。安装前会核对发布签名和 SHA-256。可随时关闭空闲安装。</p>
        <div className="inline">
          <button className="btn" disabled={u.busy} onClick={()=>act('updateCheck')}><RefreshCw size={14}/>检查更新</button>
          {u.available&&<UpgradeAction s={s} act={act} go={()=>go({type:'upgrade',confirm:true})}/>}
          {u.error&&<button className="link" onClick={()=>act('helpLink',{id:'releases'})}>{tr('手动下载')}<ArrowUpRight size={14}/></button>}
          {u.errorKind==='limited'&&<button className="link" disabled={u.busy} onClick={()=>act('updateCheck')}><RefreshCw size={14}/>{tr('现在重试')}</button>}
        </div>
      </section>
      <div className="copyright">
        <div className="contactRow"><span>欢迎反馈问题</span><button className="link" onClick={()=>act('copy',{text:'zeruik@qq.com'})} title="复制">zeruik@qq.com</button><button className="inline link" onClick={()=>act('helpLink',{id:'feedback'})}>撰写邮件<ArrowUpRight size={14}/></button></div>
        <b>Copyright © 2026 TechABJ (@Zeruik)</b>
        <p className="fine">桌面核心源码采用 MPL-2.0。品牌与小红形象保留权利。Monaco Editor、Codicons 等第三方组件沿用各自许可。</p>
        <div className="inline">{link('source','项目仓库')}<button className="link" onClick={()=>repair("report")}>反馈问题</button>{link('privacy','隐私与使用说明')}<button className="inline link" onClick={()=>act('notices')}>第三方许可 <ExternalLink size={14}/></button></div>
      </div>
    </div>
  </Dialog>
}

function Track({u}){
  if(!u.busy||u.progress==null)return null
  return <div className="releaseTrack" aria-live="polite"><progress max={100} value={u.progress} aria-label="下载进度"/><small>{u.progress}% {u.size? ' · '+((u.received||0)/1048576).toFixed(1)+' / '+(u.size/1048576).toFixed(1)+' MiB':''}</small></div>
}
function UpgradeAction({s,act,go}){
  const u=s.update
  return <div className="upgradeButton"><Track u={u}/><button className="btn primary" disabled={u.busy||!u.available}
    onClick={()=>u.ready?go():act('updateDownload')}>
    {u.ready?<ShieldCheck size={15}/>:<Download size={15}/>}
    {u.restart?tr('重新打开 TechCode'):u.installing?tr('正在安装…'):u.busy?tr('正在校验…'):u.ready?tr('安装已验证的更新'):tr('下载安装包')}
  </button></div>
}
export function Upgrade({s,close,act,confirm=false,issue}){
  const u=s.update,[armed,A]=useState(confirm?u.v:'')
  const later=()=>{act('updateDefer');close()}
  const asking=!!armed&&armed===u.v&&u.ready
  return <Dialog title={asking?tr('准备重启升级'):tr('TechCode 有新版本')} close={later} styleName={'choice '+(asking?'installConfirm':'autoUpdateNotice')}>
    <div className="releaseCard"><div className="releaseNumbers"><img src="./xiaohong.webp" alt=""/><span>v{s.version}</span> → <b>v{u.v}</b></div>
      {asking?<><h3>{u.restart?tr('重新打开 TechCode'):tr('退出、安装并重新打开')}</h3><p>请先保存草稿和文件。安装会保留聊天、项目、技能和设置。</p></>:<button className="inline link" onClick={()=>act('helpLink',{id:'releases'})}>查看更新说明<ArrowUpRight size={15}/></button>}
    </div>
    {!u.idleSupported&&!u.restart&&<p>{tr('请在系统安装器中确认授权。取消后可以重试。')}</p>}
    {u.restart&&<p>{tr('更新已安装，请保存工作后重新打开 TechCode。')}</p>}
    {!asking&&<p>下载完成后可自行选择安装时间。</p>}
    {issue&&issue!==u.error&&<p role="alert" className="warm" style={{whiteSpace:'pre-line'}}>{issue.split('\n').map(line=>tr(line)).join('\n')}</p>}
    {u.error&&<p className="warm">{tr(u.errorKind==='signature'?'此版本不是官方签名包，无法在应用内安装，请手动下载。':u.error)} <button className="inline link" onClick={()=>act('helpLink',{id:'releases'})}>{tr('手动下载')}<ArrowUpRight size={14}/></button></p>}
    <div className="actionrow"><button className="btn" autoFocus onClick={later}>稍后</button>
      {asking?<button className="btn primary" disabled={u.busy} onClick={()=>act('updateInstall',{version:u.v,confirmed:true})}>{u.installing?tr('正在安装…'):u.restart?tr('重新打开 TechCode'):tr('安装已验证的更新')}</button>:<UpgradeAction {...{s,act}} go={()=>A(u.v)}/>}</div>
  </Dialog>
}
