import {Smartphone,FileSearch,FilePenLine,Check,Scan} from 'lucide-react'
import {Dialog} from './widgets.jsx'
import {highlightsVersion} from './release-info.mjs'
import './whats-new.css'

function Feature({icon:Icon,title,children}){
  return <li className="releaseFeature">
    <i aria-hidden="true"><Icon size={20} strokeWidth={1.7}/></i>
    <span><b>{title}</b><small>{children}</small></span>
  </li>
}
export function WhatsNew({close,go,computer}){
  return <Dialog title="本次更新" styleName="whatsNew" close={close}>
    <div className="featureScroll" tabIndex={0}>
      <div className="featureIntro">
        <div><span>TechCode · {highlightsVersion}</span><h3>Skymouse</h3></div>
        <img src="./xiaohong.webp" width="72" height="62" alt="" draggable="false"/>
      </div>
      <ul>
        <Feature icon={Scan} title="Windows · Skymouse">
          单击左下角连接全部显示器，右键手选窗口。说出应用和按钮，按提示键急停。
        </Feature>
        <Feature icon={Scan} title="本机语音与插话">
          顶部可听写到草稿。语音对话中启用本机朗读和耳机插话，可说「停一下」打断播报。
        </Feature>
        <Feature icon={FileSearch} title="自动查询，无需逐次确认">
          请指定城市，例如「查询上海今天的天气」。
        </Feature>
        <Feature icon={FilePenLine} title="定时任务">
          在手机工作模式说「每天早上 8 点查上海天气」，点「核对计划」确认创建。电脑运行时，天气会自动发回本对话。
        </Feature>

        <Feature icon={Smartphone} title="手机接力">
          重新连接后回到上次的对话。在「工作」查看进度，核对并停止手机发起的任务。
        </Feature>
        <Feature icon={Scan} title="意图锁">
          在手机上比较两种图片位置。核对后另存副本，保留原稿。授权变化时需要重新确认。
        </Feature>
        <Feature icon={FileSearch} title="手机纯对话自动判断">
          日常对话直接回答。查天气没说地点时先问城市，不读取手机位置。
        </Feature>
      </ul>
      <details className="releaseHistory">
        <summary>从旧版升级</summary>
        <ul>
          <Feature icon={FileSearch} title="手机纯对话自动判断">
            问“小红能做什么”直接回答，问“上海今天几度”查询天气。手机设置里可关闭按需联网。
          </Feature>
          <Feature icon={Scan} title="意图锁">
            在工作对话说“把示例.pptx 第 2 页第一张图片右移 5 毫米”。点预览核对目标，确认后另存副本，原稿保留。
          </Feature>
          <Feature icon={Smartphone} title="Android 更新续传">
            手机更新到本版后，仅 Wi-Fi 下载遇到短暂切网时会重新检查网络。手动暂停或取消仍然有效。
          </Feature>
        </ul>
        <p><b>双端收发视频</b></p>
        <p>视频最大 24 MB。原片不会发给模型。能播放时可选取单帧。分享到手机会使用流量。</p>
        <p><b>本轮不计入记忆</b></p>
        <p>发送前开启，跳过本轮自动摘要。对话记录仍保留在电脑上。</p>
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
      </details>
    </div>
    <footer>{computer?<button type="button" className="link" onClick={()=>go({type:'computer'})}><Scan size={15}/>Skymouse</button>:<button type="button" className="link" onClick={()=>go({type:'pref',tab:'accounts'})}><Smartphone size={15} aria-hidden="true"/>设置手机接力</button>}
      <button type="button" className="btn primary" onClick={close} autoFocus><Check size={16} aria-hidden="true"/>知道了</button>
    </footer>
  </Dialog>
}
