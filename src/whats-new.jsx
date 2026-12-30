import {Presentation,Smartphone,FileSearch,Clock3,FilePenLine,Check,Scan,AudioLines} from 'lucide-react'
import {Dialog} from './widgets.jsx'
import {highlightsVersion} from './release-info.mjs'
import './whats-new.css'

function Feature({icon:Icon,title,children}){
  return <li className="releaseFeature">
    <i aria-hidden="true"><Icon size={20} strokeWidth={1.7}/></i>
    <span><b>{title}</b><small>{children}</small></span>
  </li>
}
export function WhatsNew({close,go,computer,startDesktop}){
  return <Dialog title="本次更新" styleName="whatsNew" close={close}>
    <div className="featureScroll" tabIndex={0}>
      <div className="featureIntro">
        <div><span>TechCode · {highlightsVersion}</span><h3>一条对话，接着做</h3></div>
        <img src="./xiaohong.webp" width="72" height="62" alt="" draggable="false"/>
      </div>
      <ul>
        <Feature icon={FilePenLine} title="取回消息">
          单条消息直接取回，接在现有草稿后。通话中点「停止任务」即可停止本轮，不会挂断通话。
        </Feature>
        <Feature icon={FileSearch} title="离线历史审阅">
          完全退出后，使用 --offline-history 启动。只读历史，不连接模型，不执行定时任务。
        </Feature>
        <Feature icon={FileSearch} title="核对进度">
          只核对原任务，不会重复执行。
        </Feature>
        <Feature icon={Presentation} title="一份稿，两种成品">
          拖入短稿做 PPT，再说“配个竖屏视频”。要改某页标题，直接说页码和新标题，原稿会保留。
        </Feature>
        {computer&&<>
          <Feature icon={Scan} title="Skymouse · 跨屏定位">
            点左下角 Skymouse，说出目标应用和按钮。跨屏自动找窗口，目标不明确就停下。
          </Feature>
          <Feature icon={AudioLines} title="连续听写与通话">
            麦克风可以边说边转。在输入框下方点「通话」开始连续对话，插话时会暂停播报。
          </Feature>
        </>}
        <Feature icon={Smartphone} title="手机接力">
          同一台电脑的已授权手机共用「手机端」对话。换模型不另开聊天，可找回早先记录。
        </Feature>
        <Feature icon={Scan} title="意图锁">
          在手机上比较两种图片位置。核对后另存副本，保留原稿。授权变化时需要重新确认。
        </Feature>
        <Feature icon={FileSearch} title="需要时才用工具">
          本地模型按需精简工具列表，保留未读回执。插件断线后，先核对结果再继续排队任务。
        </Feature>
        <Feature icon={Clock3} title="定时任务与通知">
          在手机右上角点时钟管理计划。安卓可在后台接收结果通知，电脑需保持运行。
        </Feature>
      </ul>
      <details className="releaseHistory">
        <summary>从旧版升级</summary>
        <ul>
          <Feature icon={FileSearch} title="自动查询，无需逐次确认">
            请指定城市，例如「查询上海今天的天气」。
          </Feature>
          <Feature icon={FilePenLine} title="定时任务">
            在手机说「每天早上 8 点查上海天气」，点「核对计划」后确认。电脑运行时，结果会发回本对话。
          </Feature>
          <Feature icon={Smartphone} title="手机接力">
            在「任务」里查看进度，核对并停止手机发起的任务。
          </Feature>
          <Feature icon={FileSearch} title="需要时才用工具">
            问“小红能做什么”直接回答，问“上海今天几度”查询天气。手机设置里可关闭按需联网。
          </Feature>
          <Feature icon={Scan} title="意图锁">
            说“把示例.pptx 第 2 页第一张图片右移 5 毫米”。核对预览后另存副本，原稿保留。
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
    <footer>{computer?<button type="button" className="link" onClick={startDesktop}><Scan size={15}/>Skymouse</button>:<button type="button" className="link" onClick={()=>go({type:'pref',tab:'accounts'})}><Smartphone size={15} aria-hidden="true"/>设置手机接力</button>}
      <button type="button" className="btn primary" onClick={close} autoFocus><Check size={16} aria-hidden="true"/>知道了</button>
    </footer>
  </Dialog>
}
