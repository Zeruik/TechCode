import {Smartphone,FolderCheck,MessageSquareText,Check} from 'lucide-react'
import {Dialog} from './widgets.jsx'
import {highlightsVersion} from './release-info.mjs'
import './whats-new.css'

function Feature({icon:Icon,title,children}){
  return <li className="releaseFeature">
    <i aria-hidden="true"><Icon size={20} strokeWidth={1.7}/></i>
    <span><b>{title}</b><small>{children}</small></span>
  </li>
}
export function WhatsNew({close,go}){
  return <Dialog title="本次更新" styleName="whatsNew" close={close}>
    <div className="featureScroll" tabIndex={0}>
      <div className="featureIntro">
        <div><span>TechCode · {highlightsVersion}</span><h3>在手机上接着聊</h3></div>
        <img src="./xiaohong.webp" width="72" height="62" alt="" draggable="false"/>
      </div>
      <ul>
        <Feature icon={Smartphone} title="扫码或输入配对名">
          自动连接时，也可在手机输入配对名。电脑确认请求后，在手机填入电脑显示的配对码。
        </Feature>
        <Feature icon={FolderCheck} title="选择项目和重连期限">
          可共享一个或全部项目，允许手机在 3 天或 7 天内重连。完全退出电脑端后需重新配对。
        </Feature>
        <Feature icon={MessageSquareText} title="纯聊天和工作模式">
          在手机上从相册选照片或添加文件。切到工作模式，让电脑继续处理任务。
        </Feature>
      </ul>
      <p>两端可同步文字草稿。模型密钥留在电脑。</p>
    </div>
    <footer><button type="button" className="link" onClick={()=>go({type:'pref',tab:'accounts'})}><Smartphone size={15} aria-hidden="true"/>设置手机接力</button>
      <button type="button" className="btn primary" onClick={close} autoFocus><Check size={16} aria-hidden="true"/>知道了</button>
    </footer>
  </Dialog>
}
