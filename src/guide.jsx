import {useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,Search,X} from 'lucide-react'
import {Dialog,IconBtn} from './widgets.jsx'
import {tr} from './i18n.mjs'
import './guide.css'

const destinations={
  '扫码接力':{type:'pref',tab:'accounts'},'工作区壁纸':{type:'pref',tab:'wall'},'常规':{type:'pref',tab:'general'},'模型连接':{type:'connect'},'用量统计':{type:'pref',tab:'usage'},
  '创建项目':{type:'group'},'记忆与上下文':{type:'pref',tab:'memory'},'项目权限':{type:'pref',tab:'policy'},
  'Agent 协作':{type:'pref',tab:'team'},'任务队列':{type:'queue'},'定时任务':{type:'timed'},
  '插件与技能':{type:'ext'},'技能工坊':{type:'workshop'},'语音':{type:'pref',tab:'voice'}
}
const topics=[
  ['初次使用',['常规','模型连接','扫码接力','用量统计','工作区壁纸'],[
    ['切换语言','在「设置 → 常规」选择界面语言、主题和配色。'],
    ['连接模型','选择平台、本机服务或 HTTPS 兼容接口。使用该平台的专用密钥，刷新模型后再选择。'],
    ['发送任务','在输入框选择模型、思考强度和权限。描述目标与验收标准，按 Enter 发送。更换平台会另开对话。'],
    ['目标模式','用 /goal 设定目标和验收条件。可按次或持续推进。遇到阻碍时暂停，退出后需手动继续。'],
    ['扫码接力','点左下角手机图标，选自动连接与项目。勾选模型后可发任务，不选仅查看。用 App 扫码，两端数字一致再确认。'],
    ['核对用量','在「用量统计」查看每天的输入、输出和调用次数。云端对话、自动命名和 AI 审核可能产生费用。']
  ]],
  ['工作区壁纸',['工作区壁纸','插件与技能','软件更新'],[
    ['工作区壁纸','选择内置壁纸或本机图片。可单独调整用户消息、助手回复、输入框和左右面板的透明度。'],
    ['设置','可拖动标题。方向键移动，Home 居中。'],
    ['小红','点击桌宠打开快捷对话。可拖动位置，在常规设置中切换置顶、任务气泡或还原位置。'],
    ['离线翻译','只向本机 Ollama 发送少量公开正文。跳过个人标签、登录页和表单，译文只在内存中保留。'],
    ['所有对话可按需调用','跳过审核限当前项目、模型和版本。启用按需调用后，主模型可以读取技能全文。两者都不授权运行命令或插件。'],
    ['运行文件或项目','读取受支持的 VS Code 设置、启动配置和任务。不会导入环境变量，也不会自动安装依赖。'],
    ['软件更新','更新来自官方 GitHub Releases。安装前会核对发布签名和 SHA-256。可随时关闭空闲安装。']
  ]],
  ['项目与对话',['创建项目','常规'],[
    ['项目设置','右键项目设置关联目录。右键对话可创建分支或归档。拖动可排序。'],
    ['整理对话','右键对话可加入已有项目、创建项目或移出项目。变更工作目录不会搬动原文件，请重新选择附件。'],
    ['侧栏排序','按最近活动排序，也可在分组内拖动。置顶项目保留其对话。右键归档后，在侧栏「已归档」恢复。'],
    ['命名与分支','可根据第一条消息自动起标题。手动重命名后 AI 不再改名。点击回复下方的分支按钮，可从该轮另开对话。'],
    ['分支记忆','新分支只引用切点前可用的消息。可以在分支中选择「带回决定」，核对后将指定原文引用到同源对话。'],
    ['分享记录','点输入框下的双气泡，选择其他对话里的问答。核对、编辑后加入草稿，发送前确认接收平台。']
  ]],
  ['记忆与上下文',['记忆与上下文'],[
    ['长期记忆','项目共享记忆适用于同项目的对话。个人约束可设为「仅当前对话」。保存后从下一轮起发送给模型。'],
    ['查看容量','点输入框下的百分比查看当前模型的窗口和估算占用。附件与技能在发送时计入，实际用量以服务商为准。'],
    ['压缩与还原','接近容量时可自动压缩，也可手动压缩、查看摘录或还原完整历史。本机保留聊天原文，长期记忆仍有效。']
  ]],
  ['权限与隐私',['项目权限','模型连接','常规'],[
    ['文件与命令','只读模式用于检查与规划。完全访问允许主 Agent 直接修改文件和运行命令。命令与插件可能访问项目外的文件和网络。'],
    ['帮我批准','帮我批准仅在本机检查。本轮最多自动批准 8 次主目录内的小型 .txt 或 .md 笔记改动。工具记录可查看差异。本模式的单项授权单独保存。'],
    ['离开电脑时','方案有歧义时可等 3 分钟、不提问或等你回复。权限申请不会因超时获批。'],
    ['密钥与数据','模型密钥可仅本次使用，或用当前 Windows 账户加密保存。Data 保存聊天和操作记录，勿上传到公共仓库。'],
    ['云端可见内容','模型可收到提示、记忆、所选技能与工具读取的内容。分享前请核对私人信息，已泄露的密钥应及时撤销。']
  ]],
  ['协作与定时任务',['Agent 协作','任务队列','定时任务'],[
    ['分派工作','最多分派 10 个子 Agent，默认同平台。另选平台时，它会收到子任务及读取的资料。'],
    ['并发与排队','任务队列可调整并发上限。相同或嵌套目录仅允许只读任务并行。运行时可插入文字指令，或将消息排到下一轮。'],
    ['安排执行','可直接创建计划，也可让 AI 提议后由你确认。选择模型、时间和频率，可续接同平台、同项目的对话。'],
    ['错过计划','计划按本机时间运行。托盘驻留可继续执行。退出、休眠或上次任务仍在运行时可能跳过，不补跑。']
  ]],
  ['代码、文档与浏览器',[],[
    ['代码模式','从资源管理器打开文件，在同一窗口编辑、搜索和查看改动。点击标题栏「对话」返回。运行或编译前先安装相应工具链。'],
    ['文档预览','点项目文件可离线查看 Word、Excel、CSV、PDF 和图片。选中文字后点「摘录」加入草稿。复杂排版请用原软件核对。'],
    ['附件','粘贴文件、图片或长文本。超过 5000 字会转成文本附件。发送前检查内容和接收平台。'],
    ['共享窗口','用加号菜单选择 Windows 窗口。截图按需发送。可点停止或按 Ctrl + Alt + F8，状态栏显示 Esc 时也可按 Esc。'],
    ['登录协助','登录弹窗由你操作。Google 登录请用系统浏览器，登录后可在 Windows 连接该窗口。内置浏览器可使用网站的其他登录方式。'],
    ['浏览历史','点地址栏星标收藏网页。用 Ctrl + H 查看、搜索、暂停或清空历史。临时历史不会写入磁盘。'],
    ['右侧浏览器','收起右侧浏览器可保留标签页。模型只能操作临时页面，个人页面可保留登录。']
  ]],
  ['插件与技能',['插件与技能'],[
    ['查找与推荐','自动检索项目和用户目录，也可添加本机目录。技能推荐在本机匹配。点击加号引用到当前轮，选中的正文会发给模型。'],
    ['AI 审核','点盾牌可审核，也可开启引用前自动审核。当前模型会收到技能正文和 MCP 启动方式摘要。'],
    ['接入本地插件','选择「审核并接入本地插件」后选目录。审核不检查程序、依赖或附属文件。启动 MCP 和调用工具仍需确认。']
  ]],
  ['验收与技能迭代',['技能工坊','插件与技能'],[
    ['验收与复用','核对结果和测试后，在回复下方点击「验收与复用」。可以自行编写技能，或选择「AI 提炼」生成草稿。'],
    ['核对发送内容','先预览脱敏材料，再决定是否发给该轮使用的模型。自动过滤可能遗漏私人信息，有疑虑时请手动编写。'],
    ['保存新版本','补充反馈，检查适用条件、步骤和验证方法。修改已有技能时，核对差异后再保存。草稿不会自动执行。'],
    ['恢复旧版本','打开「技能工坊 → 版本记录」，选择旧版并点击「恢复为新版本」。历史记录保留。']
  ],'自进化 回滚 工作流 Skill'],
  ['语音、桌宠与托盘',['语音','常规'],[
    ['语音输入与朗读','点麦克风录音，点回复下的喇叭朗读。云端语音复用对应平台的密钥，会发送录音或回复并计费。本机朗读可选 Windows 语音。'],
    ['桌宠','点击桌宠打开快捷对话。可拖动位置，在常规设置中切换置顶、任务气泡或还原位置。'],
    ['回复此任务','用气泡的箭头切换任务，点气泡可插入或排队。展开按钮收起后，点桌宠下方的阴影即可恢复。'],
    ['关闭与退出','开启托盘驻留后，关闭主窗口仍可继续任务。右键桌宠或托盘图标可打开或退出 TechCode。']
  ],'TTS ASR'],
  ['更新与故障排查',['快速修复','软件更新','模型连接','常规'],[
    ['代码修复','在「帮助与版权 → 快速修复」选择函数和本机模型，填写出错的样例与预期结果。查看测试和代码差异后再同意应用。回到同一处可一键回滚。'],
    ['软件升级',!navigator.platform.includes('Win')?'请在系统安装器中确认授权。取消后可以重试。':'默认每天检查。可在「帮助与版权」开启自动下载和空闲五分钟后安装。'],
    ['无法更新','先保存文件，结束任务和终端。检查网络与磁盘空间。校验失败时停止安装，从「发布记录」核对版本后重试。'],
    ['模型不可用','检查服务商、密钥、额度和网络，再刷新模型列表。本机模型需先启动 Ollama 或兼容服务。'],
    ['任务停住','查看任务队列和待确认项。命令工具不可用时，检查 Git Bash，再到常规设置重新检查运行环境。']
  ]],
  ['快捷键',[],[
    ['对话模式',[
      ['F1','使用指南'],['Ctrl + N','新对话'],['Ctrl + K','搜索对话'],['Ctrl + O','打开文件夹'],['Ctrl + ,','设置'],
      ['Ctrl + J','切换右侧面板'],['Shift + Enter','换行'],['Ctrl + Q','退出']
    ]],
    ['代码模式',[
      ['Ctrl + P','转到文件'],['Ctrl + Shift + P','命令面板'],['Ctrl + S','保存'],['Ctrl + Shift + F','项目搜索'],
      ['Ctrl + J','切换底部面板'],['F5','运行文件或项目'],['Ctrl + Shift + B','编译或检查']
    ]]
  ]]
]
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\s+]+/g,'')
export function Guide({back,close,go,repair}){
  const [q,Q]=useState(''),[key,K]=useState(topics[0][0])
  const search=useRef(null)
  const needle=normalize(q)
  const hits=needle?topics.filter(p=>p.flat(Infinity).some(s=>normalize(tr(s)).includes(needle)||normalize(s).includes(needle))):topics
  const [title,links,entries]=hits.find(([t])=>t===key)||hits[0]||[]
  const clear=()=>{Q('');search.current.focus()}
  return <Dialog title="使用指南" styleName="plans helpGuide" close={close}>
    <div className="guideFrame" onKeyDown={e=>{if(e.ctrlKey&&e.key==='f'){e.preventDefault();search.current.select()}}}>
      <div className="guideBar">
        <button className="link" onClick={back}><ArrowLeft size={16}/>帮助与版权</button>
        <div className="inputField"><Search size={16}/><input autoFocus ref={search} aria-label="搜索指南" placeholder="搜索指南" value={q} onChange={e=>Q(e.target.value)}/>
          {q&&<IconBtn icon={X} label="清空搜索" onClick={clear}/>}
        </div>
      </div>
      {title?<div className="guidePage">
        <nav aria-label="指南目录">{hits.map(([t])=><button key={t} onClick={()=>K(t)} aria-current={title===t?'page':undefined}>{tr(t)}</button>)}</nav>
        <select value={title} aria-label="选择章节" onChange={e=>K(e.target.value)}>{hits.map(([t])=><option value={t} key={t}>{tr(t)}</option>)}</select>
        <article key={title} aria-label={tr(title)} tabIndex={0}>
          <h2>{tr(title)}</h2>
          {links.length>0&&<div className="guideLinks">{links.map(k=><button key={k} className="link" onClick={()=>k==='快速修复'&&repair?repair('repair'):destinations[k]?go(destinations[k]):back()}>{tr(k)}<ArrowRight size={14}/></button>)}</div>}
          {entries.map(([head,body])=><section key={head}><h3>{tr(head)}</h3>{Array.isArray(body)?
            <dl>{body.map(([keys,action])=><div key={keys}><dt>{tr(action)}</dt><dd><kbd>{keys}</kbd></dd></div>)}</dl>:<p>{tr(body)}</p>}</section>)}
        </article>
      </div>:<div className="guideEmpty" role="status"><p>没有匹配的章节</p><button className="btn" onClick={clear}>查看全部</button></div>}
    </div>
  </Dialog>
}
