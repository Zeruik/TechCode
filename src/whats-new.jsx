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
        <div><span>TechCode · {highlightsVersion}</span><h3>手机配对与文档续写</h3></div>
        <img src="./xiaohong.webp" width="72" height="62" alt="" draggable="false"/>
      </div>
      <ul>
        <Feature icon={Smartphone} title="按提示获取配对码">
          在手机上用配对名发起申请。确认是自己的请求后，在电脑点「显示配对码」，把 8 位码填回手机。
        </Feature>
        <Feature icon={FileSearch} title="PDF 保留选页范围">
          排队或重启后，读取同一份 PDF 仍限于已选页。文本搜索会跳过 PDF 原文。
        </Feature>
        <Feature icon={FilePenLine} title="分章续写 Word 文档">
          正文完全重复时，只重试重复段落。续写前会核对已保存的草稿，写入和合并分别确认。
        </Feature>
      </ul>
      <p>写作中断后，请在原对话用相同的本地模型和章节清单重试。</p>
    </div>
    <footer><button type="button" className="link" onClick={()=>go({type:'pref',tab:'accounts'})}><Smartphone size={15} aria-hidden="true"/>设置手机接力</button>
      <button type="button" className="btn primary" onClick={close} autoFocus><Check size={16} aria-hidden="true"/>知道了</button>
    </footer>
  </Dialog>
}
