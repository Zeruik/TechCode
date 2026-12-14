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
        <div><span>TechCode · {highlightsVersion}</span><h3>手机接力更顺手</h3></div>
        <img src="./xiaohong.webp" width="72" height="62" alt="" draggable="false"/>
      </div>
      <p>停止后可以直接再发，之前的消息保留在暂停队列。</p>
      <p>手机工作模式可请本地模型制定每日天气计划。请在电脑确认。</p>
      <ul>
        <Feature icon={Smartphone} title="从手机发送大文件">
          PDF 最大 64 MB，Word 和 Excel 最大 16 MB。可指定页码，分块加密传输。
        </Feature>
        <Feature icon={FileSearch} title="切回手机更快">
          优先复用原连接。断线后核对状态，不重复发送消息。
        </Feature>
        <Feature icon={FilePenLine} title="输入框留在原位">
          手机对话中的「更多」在原位展开，减少键盘跳动。
        </Feature>
      </ul>
      <p>发送大文件前，请将两端都升级到 2.11.1 或更高版本。</p>
    </div>
    <footer><button type="button" className="link" onClick={()=>go({type:'pref',tab:'accounts'})}><Smartphone size={15} aria-hidden="true"/>设置手机接力</button>
      <button type="button" className="btn primary" onClick={close} autoFocus><Check size={16} aria-hidden="true"/>知道了</button>
    </footer>
  </Dialog>
}
