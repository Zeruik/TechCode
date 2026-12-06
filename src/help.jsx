import {useState} from 'react'
import {Dialog} from './widgets.jsx'
import {ArrowUpRight,RefreshCw,Download,ShieldCheck,CircleHelp,ExternalLink} from 'lucide-react'
import {Guide} from './guide.jsx'
import {tr} from './i18n.mjs'
export function Help({s,close,act,go,initial=false}){
  const [guide,G]=useState(initial),u=s.update||{}
  if(guide)return <Guide close={close} go={go} back={()=>G(false)}/>
  const link=(id,label)=><button className="inline link" onClick={()=>act('helpLink',{id})}>{tr(label)}<ArrowUpRight size={14}/></button>
  return <Dialog title="关于 TechCode" close={close} styleName="plans helpPage">
    <div className="aboutBody">
      <header><img src="xiaoju.webp" width={58} alt="小橘"/><div><h2>TechCode <small>v{s.version}</small></h2><span>TechCode · {s.os} {s.arch}</span></div>
        <button className="btn" onClick={()=>G(true)}><CircleHelp size={16}/>使用指南</button></header>
      <div className="split"><b>TechABJ</b>{link('profile','GitHub @Zeruik')}</div>
      <p className="fine">工程 · 机器人 · AI · 嵌入式开发</p>
      <section className="aboutUpdate">
        <div className="split"><b>软件更新</b>{link('releases','发布记录')}</div>
        <p>{u.busy?tr('正在连接或下载，请稍候…'):u.error?tr(u.error):u.cached?tr('当前安装 v')+s.version:u.available?tr('可升级至 v')+u.v:u.time?tr('无需升级 · 最新发布 v')+u.v:tr('当前安装 v')+s.version}</p>
        {u.cached&&<p className="fine">{tr('上次成功检查')} · v{u.v} · {new Date(u.verifiedAt).toLocaleString()}</p>}
        <label className="toggle"><input type="checkbox" checked={!!u.auto} onChange={e=>act('updateAuto',{value:e.target.checked})}/>启动时和每天检查更新，有新版时提醒</label>
        <p className="fine">直接连接公开的 GitHub Releases，无需登录。校验发布签名和 SHA-256 后，需你确认才会安装。模型目录在「设置」中单独管理。</p>
        <div className="inline">
          <button className="btn" disabled={u.busy} onClick={()=>act('updateCheck')}><RefreshCw size={14}/>检查更新</button>
          {u.available&&<UpgradeAction u={u} act={act}/>}
        </div>
      </section>
      <div className="copyright">
        <div className="contactRow"><span>欢迎反馈问题</span><button className="link" onClick={()=>act('copy',{text:'zeruik@qq.com'})} title="复制">zeruik@qq.com</button></div>
        <b>Copyright © 2026 TechABJ (@Zeruik)</b>
        <p className="fine">TechCode 原创部分保留所有权利。Monaco Editor 和 Codicons 来自 Microsoft。各第三方组件、商标及素材归相应权利人所有，适用各自的许可。</p>
        <div className="inline">{link('source','项目仓库')}{link('issues','反馈问题')}{link('privacy','隐私与使用说明')}<button className="inline link" onClick={()=>act('notices')}>第三方许可 <ExternalLink size={14}/></button></div>
      </div>
    </div>
  </Dialog>
}

function UpgradeAction({u,act}){
  const start=async()=>{
    const latest=u.ready?u:await act('updateDownload')
    if(latest?.ready)await act('updateInstall')
  }
  return <span className="upgradeButton">
    {u.busy&&u.progress!=null&&<progress max={100} value={u.progress} aria-label="下载进度"/>}
    <button className="btn primary" disabled={u.busy||!u.available} onClick={start}>
      {u.ready?<ShieldCheck size={15}/>:<Download size={15}/>}
      {u.busy?u.progress==null?tr('正在校验…'):u.progress+'%':u.manual?tr('下载并显示安装包'):u.ready?tr('安装已验证的更新'):tr('下载并安装')}
    </button>
  </span>
}
export function Upgrade({s,close,act}){
  const u=s.update
  return <Dialog title="TechCode 有新版本" close={close} styleName="choice">
    <div className="split"><b>v{s.version}　→　v{u.v}</b><button className="inline link" onClick={()=>act('helpLink',{id:'releases'})}>查看更新说明<ArrowUpRight size={15}/></button></div>
    {u.manual?<p>验证后打开所在文件夹。请退出应用，再手动替换程序。</p>:<p>校验签名与文件完整性后，由你确认退出并安装。会保留工作目录、聊天、密钥和设置，完成后自动重新打开。</p>}
    {u.error&&<p className="warm">{tr(u.error)}</p>}
    <div className="actionrow"><button className="btn" autoFocus onClick={close}>稍后</button><UpgradeAction u={u} act={act}/></div>
  </Dialog>
}
