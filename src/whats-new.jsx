import {Smartphone,FileSearch,FilePenLine,Check} from 'lucide-react'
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
        <div><span>TechCode · {highlightsVersion}</span><h3>手机接力，接着聊</h3></div>
        <img src="./xiaohong.webp" width="72" height="62" alt="" draggable="false"/>
      </div>
      <ul>
        <Feature icon={Smartphone} title="多一步确认，防止误连">
          扫码或用配对名连接。核对两端数字后，请在 5 分钟内把电脑新显示的 4 位码填入手机。
        </Feature>
        <Feature icon={FileSearch} title="手机端专用对话">
          接着聊、排队发送或交接近期文字。查天气时选「联网」，核对本次查询后再发送。
        </Feature>
        <Feature icon={FilePenLine} title="从手机发送文档">
          从手机选择 Word、Excel 或 PDF，交给电脑提取文字。PDF 可指定页码。
        </Feature>
      </ul>
      <p>首次连接前，请将电脑和手机都更新到 2.11.0 或更高版本。</p>
    </div>
    <footer><button type="button" className="link" onClick={()=>go({type:'pref',tab:'accounts'})}><Smartphone size={15} aria-hidden="true"/>设置手机接力</button>
      <button type="button" className="btn primary" onClick={close} autoFocus><Check size={16} aria-hidden="true"/>知道了</button>
    </footer>
  </Dialog>
}
