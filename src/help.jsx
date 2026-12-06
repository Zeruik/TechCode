import {useState} from 'react'
import {Dialog} from './widgets.jsx'
import {ArrowUpRight,RefreshCw,Download,ShieldCheck,CircleHelp,ExternalLink} from 'lucide-react'
const how=[
  ['项目与对话','项目保存工作目录和共享记忆。用 /plan 起草只读方案，点击回复下的分支图标可以从该轮另开对话。新建项目、打开目录，或右键对话加入项目。输入框下方的双气泡用于引用其他对话，发出前请核对内容和接收平台。'],
  ['右侧浏览器','点击地球打开。收起只隐藏页面，点 × 关闭当前网页。主 Agent 在可修改模式下仍可操作隐藏的页面，每步都需确认。退出软件清除浏览会话。'],
  ['代码与文件','Ctrl P 找文件，Ctrl Shift P 搜命令，Ctrl S 保存。F5 运行，Ctrl Shift B 编译或检查，Ctrl J 切换底部面板。工具链需先安装。点标题栏「对话」可返回。'],
  ['Agent 和计划','在协作设置中预选同平台子模型，任务队列控制总并发。聊天中可交代定时执行，也可右键对话创建计划。托盘常驻期间可执行，错过的计划不补跑。'],
  ['文档预览','点击项目面板中的文件打开预览。支持离线查看 Word、XLSX、CSV、PDF 和图片。选中可复制的文字后点「摘录」放入草稿，复杂排版请用原软件核对。'],
  ['技能与验收','回复下方点击「验收与复用」。可自行完善工作流或请 Agent 提炼。审阅后保存到 Skills，后续按需启用。'],
  ['隐私与数据','密钥可在本机使用当前 Windows 账户加密保存。聊天、项目记忆、代码快照等在 Data 中以本地文件保存。使用云端时，提示和工具结果会发给所选平台。']
]
export function Help({s,close,act}){
  const [guide,G]=useState(false),u=s.update||{}
  const link=(id,label)=><button className="inline link" onClick={()=>act('helpLink',{id})}>{label}<ArrowUpRight size={14}/></button>
  return <Dialog title="帮助与版权" close={close} styleName="plans helpPage">
    <div className="aboutBody">
      <header><img src="xiaoju.webp" width={58} alt="小橘"/><div><h2>TechCode <small>v{s.version}</small></h2><span>中文 AI 编程工作台　·　Windows x64</span></div></header>
      <div className="split"><b>TechABJ</b>{link('profile','GitHub @Zeruik')}</div>
      <p className="fine">工程 · 机器人 · AI · 嵌入式开发</p>
      <section className="aboutUpdate">
        <div className="split"><b>软件更新</b>{link('releases','发布记录')}</div>
        <p>{u.busy?'正在连接或下载，请稍候…':u.error|| (u.available?'可升级至 v'+u.v:u.time?'无需升级 · 最新发布 v'+u.v:'当前安装 v'+s.version)}</p>
        <label className="toggle"><input type="checkbox" checked={!!u.auto} onChange={e=>act('updateAuto',{value:e.target.checked})}/>启动时和每天检查更新，有新版时提醒</label>
        <p className="fine">直接连接公开的 GitHub Releases，无需登录。校验发布签名和 SHA-256 后，需你确认才会安装。模型目录在「设置」中单独管理。</p>
        <div className="inline">
          <button className="btn" disabled={u.busy} onClick={()=>act('updateCheck')}><RefreshCw size={14}/>检查更新</button>
          {u.available&&<UpgradeAction u={u} act={act}/>}
        </div>
      </section>
      <button className="inline link" onClick={()=>G(!guide)}><CircleHelp size={15}/>{guide?'收起':'展开'}使用指南</button>
      {guide&&how.map(([title,v])=><div className="how" key={title}><b>{title}</b><p>{v}</p></div>)}
      <div className="copyright">
        <b>Copyright © 2026 TechABJ (@Zeruik)</b>
        <p className="fine">TechCode 原创部分保留所有权利。Monaco Editor 和 Codicons 来自 Microsoft。各第三方组件、商标及素材归相应权利人所有，适用各自的许可。</p>
        <div className="inline">{link('source','项目仓库')}{link('issues','反馈问题')}<button className="inline link" onClick={()=>act('notices')}>第三方许可 <ExternalLink size={14}/></button></div>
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
      {u.busy?u.progress==null?'正在校验…':u.progress+'%':u.ready?'安装已验证的更新':'下载并安装'}
    </button>
  </span>
}
export function Upgrade({s,close,act}){
  const u=s.update
  return <Dialog title="TechCode 有新版本" close={close} styleName="choice">
    <div className="split"><b>v{s.version}　→　v{u.v}</b><button className="inline link" onClick={()=>act('helpLink',{id:'releases'})}>查看更新说明<ArrowUpRight size={15}/></button></div>
    <p>校验签名与文件完整性后，由你确认退出并安装。会保留工作目录、聊天、密钥和设置，完成后自动重新打开。</p>
    {u.error&&<p className="warm">{u.error}</p>}
    <div className="actionrow"><button className="btn" autoFocus onClick={close}>稍后</button><UpgradeAction u={u} act={act}/></div>
  </Dialog>
}
