import {ArrowUpRight,Smartphone,Infinity as Continuous,MonitorCheck,Check} from 'lucide-react'
import {Dialog} from './widgets.jsx'
import {highlightsVersion} from './release-info.mjs'
import './whats-new.css'

function Feature({icon:Icon,title,children,onOpen}){
  return <button className="featureLink" type="button" onClick={onOpen}>
    <i><Icon size={20} strokeWidth={1.7}/></i>
    <span><b>{title}</b><small>{children}</small></span>
    <ArrowUpRight size={16} aria-hidden="true"/>
  </button>
}
export function WhatsNew({close,go,computer,openGoal}){
  return <Dialog title="本次更新" styleName="whatsNew" close={close}>
    <div className="featureScroll">
      <div className="featureIntro">
        <div><span>TechCode · {highlightsVersion}</span><h3>核对进度，留住草稿</h3></div>
        <img src="./xiaohong.webp" width="72" height="62" alt="" draggable="false"/>
      </div>
      <Feature icon={Smartphone} title="扫码接力" onOpen={()=>go({type:'pref',tab:'accounts'})}>
        多人共用官方入口，各自扫码配对。手机可查看本次核对用的本地模型。
      </Feature>
      <Feature icon={Continuous} title="持续模式" onOpen={openGoal}>
        手机只读核对会保留目标模式和累计次数。请在电脑上确认下一步。
      </Feature>
      <Feature icon={MonitorCheck} title="窗口操作" onOpen={()=>go(computer?{type:'computer'}:{type:'help',guide:true})}>
        核对授权窗口和操作状态，随时停止控制。
      </Feature>
      <p>修复手机核对后误报次数用完的问题。配套 Android 版可在重连后保留草稿和模型选择。</p>
    </div>
    <footer><button className="link" onClick={()=>go({type:'help'})}>帮助与版权</button>
      <button className="btn primary" onClick={close} autoFocus><Check size={16}/>知道了</button>
    </footer>
  </Dialog>
}
