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
        <div><span>TechCode · {highlightsVersion}</span><h3>随时接上，安心交付</h3></div>
        <img src="./xiaohong.webp" width="72" height="62" alt="" draggable="false"/>
      </div>
      <Feature icon={Smartphone} title="扫码接力" onOpen={()=>go({type:'pref',tab:'accounts'})}>
        选项目，勾选模型，用手机扫码。自动连接无需填写地址。
      </Feature>
      <Feature icon={Continuous} title="持续模式" onOpen={openGoal}>
        在目标中持续推进，遇到阻碍会暂停。验收前再次核对文件。
      </Feature>
      <Feature icon={MonitorCheck} title="窗口操作" onOpen={()=>go(computer?{type:'computer'}:{type:'help',guide:true})}>
        核对授权窗口和操作状态，随时停止控制。
      </Feature>
      <p>修复目标继续次数未重置、刷新失败后已配置的 API 消失等问题。</p>
    </div>
    <footer><button className="link" onClick={()=>go({type:'help'})}>帮助与版权</button>
      <button className="btn primary" onClick={close} autoFocus><Check size={16}/>知道了</button>
    </footer>
  </Dialog>
}
