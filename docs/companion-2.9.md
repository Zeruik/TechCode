# TechCode 手机接力 · 原生 App 预览版

**电脑端和 Android 3.2.0** 直接进入「对话」。从这里看[怎么接着聊、取回队列或停止](phone-queue.md)、[手机定时任务](scheduled-weather.md)与[通知和权限范围](construction-3.x.md)。下文保留旧版本安装及配对步骤。

**Desktop and Android 3.2.0** open in the conversation. Read the [current guide to messages, schedules and notifications](construction-3.x.en.md). Earlier installation and pairing instructions remain below.

[官网](https://zeruik.top/) · [桌面稳定版](https://github.com/Zeruik/TechCode/releases/latest) · [Android 下载](https://zeruik.top/#download) · [English quick start](#english-quick-start)

本页介绍 2.x 配对和更新。3.0 候选用户还可以查看[两端版本和连接权限](connection-3.0.md)与[意图锁示例](review-3.0.md)。

**先更新电脑和手机，再配对。** 电脑负责运行模型和处理文件，手机用来查看进度、发送任务和核对结果。连接手机无需注册账号、向公网开放端口或登录网站。手机与电脑主动连接同一中继，每次配对使用独立的加密通道。

[首次使用电脑端](quick-start.md) · [手机端更新](#安卓应用内更新) · [扫码或配对名](#用配对名连接电脑) · [草稿和附件](#草稿和附件) · [断线后怎么办](#重连暂停和退出) · [连接排错](#排查连接)

## 安装与首次使用

- **首次安装或升级旧手机版**　用手机点 [从官网下载 Android APK](https://zeruik.top/#download)，核对[对应版本发布页](https://github.com/Zeruik/TechCode/releases)的 SHA-256 后打开。支持 arm64-v8a 和 x86_64。已有官方版本时按系统提示覆盖安装，**不要先卸载**。如果系统提示签名冲突或摘要不符，请停止并检查来源。
- **为什么需要手动安装一次？** [Android 2.10.1](https://github.com/Zeruik/TechCode/releases/tag/mobile-v2.10.1) 的更新入口只能跳转到发布页，安装包也缺少相机权限声明（`android.permission.CAMERA`）。重装同一版本或修改系统设置都无法开启扫码。已在用 2.10.2 时可直接在 App 内更新。装好后，在「更多」核对实际版本。
- **iPhone**　目前没有公开安装包。官网提供介绍和下载指引，不提供网页登录或远程控制。
- **电脑单独更新**　在「帮助与版权 → 检查更新」升级。新配对至少需要 2.11.0，发送大文件请把两端都更新到 2.11.1 或以上版本。已连接手机不会阻止安装。若有草稿、正在运行的任务或终端，先按界面提示保存或处理。
- **新用户**　先在电脑「模型连接」配置服务。若只想查看进度，可以不勾选任何模型。首次试用可建一个空的「接力项目」，配对时只共享该项目。

## 安卓应用内更新

从 Android 2.10.2 起，后续手机版更新在 App 内完成，无需连接电脑或自己查找 APK。手机单独查询[官网版本索引](https://zeruik.top/mobile.json)，安装包来自 TechCode 的 GitHub 手机发行页。

1. **检查版本。** 已配对时，打开「更多」，在「更新与帮助」里点版本旁的「检查更新」。也可在应用的「设置」顶部检查。已有更新时入口可能显示「有新版本」或当前进度。进入「手机端更新」后，若显示「已是最新版本」，无需操作。
2. **下载到手机。** 点「下载更新 · 仅 Wi-Fi」。默认使用非计费 Wi-Fi。显示「等待 Wi-Fi」时，接入合适的网络后会继续。若愿承担流量费用，点「本次允许使用移动网络」，再点「允许本次下载」。这只适用于本次下载。
3. **管理进度。** 点「暂停下载」保留进度，之后点「继续下载 · 仅 Wi-Fi」。下载失败时先检查网络，点「重试下载 · 仅 Wi-Fi」。想清除进度可点「取消下载」并确认「删除更新」。默认开启「自动检查更新」，关闭「Wi-Fi 下自动下载」。如需自动下载，在此页保持自动检查开启，再打开自动下载。
4. **检查安装包。** App 会核对 SHA-256、应用标识、版本和签名。校验失败会停止安装，保留当前版本。不要改用文件管理器强行安装。可删除有问题的下载，再检查更新。
5. **确认安装。** 显示「可以安装」后先核对手头任务，安装会重启 App。若出现「前往系统设置」，由你决定是否允许 TechCode 安装应用。返回后点「安装更新」，复核通过后在 Android 系统窗口确认。取消系统安装会保留当前版本，可重新点「安装更新」或「删除安装包」。更新后在「设置」顶部核对版本，并确认原连接和任务状态。

<a id="两分钟内扫码或输入配对名"></a>
## 用配对名连接电脑

1. 点电脑左下角的手机图标，或进入「设置 → 关联账号 → 手机接力」。保留「自动连接」，无需填写地址。已配置「专属中继」时可展开切换。仅打开面板不会共享数据。
2. **检查范围。**「全部项目」默认包含配对时已有的可用项目、独立对话及归档。手机能看到这个范围内的对话摘录、任务状态与可预览成果。以后新建的项目不会自动加入。若只想开放一个文件夹，请选「单个项目」。目录不存在、被替换或已失去授权时请先在电脑核对。
3. **选择是否允许发任务。** 默认仅查看。勾选电脑的本地模型或已配置 API 后，手机可发任务，共享对话的**未发送文字草稿**也会双向同步。「刷新」重新读取连接，「全选」包括所有可选 API。保存过的连接可能没有可用模型或额度。请先核对费用和共享范围。
4. 在「允许重连」选「本次连接」、3 天或 7 天。配对名留空可自动生成，也可填 6–24 位英文字母、数字或连字符，首位不能是连字符。请勿使用真实姓名、邮箱或账号。点击「生成配对码」。
5. **两分钟内在手机选一种方式连接。**
   - **扫码**　在 Android 2.11.1 点「扫码连接电脑」，按系统提示允许相机，用后置相机对准电脑上的二维码。扫码后直接核对 6 位数字，无需输入 8 位码。
   - **配对名**　无需相机。点「用配对名连接」，输入电脑显示的名称，点「向电脑请求连接」。电脑收到申请后才会出现「显示配对码」。确认申请来自自己，在电脑点这个按钮，把显示的 8 位码填回手机，包括开头的 0，再点「核对配对码」。申请期间请让 App 保持在前台。
6. **在两端核对 6 位数字。** 完全一致时，在电脑点「数字一致，允许连接」。陌生请求或不一致的数字应立即拒绝或撤销。请勿分享配对名、二维码、配对数字或截图。
7. **在手机上输入新出现的 4 位确认码。** 电脑点同意时尚未开放数据。请保留开头的 0，5 分钟内在自己的手机完成输入。连续输错 5 次、超时或取消后请重新生成邀请。已有有效的重连授权无需反复输码。

| 看到什么 | 手机上做什么 | 电脑上做什么 |
| --- | --- | --- |
| 二维码 | 点「扫码连接电脑」。也可「取消扫码」后选「用配对名连接」。 | 保持邀请可见，核对手机发起的请求。 |
| 配对名 | 原样输入名称并发送申请。 | 等待自己手机发出的请求。 |
| 8 位一次性配对码 | 输入 8 位码并核对。 | 确认申请来自自己后，点「显示配对码」。 |
| 4 位确认码 | 填入电脑刚显示的数字，点「确认配对」。 | 等待手机输入，陌生请求点「断开并撤销」。 |
| 6 位确认数字 | 对照电脑上的数字，不必再输入。 | 两端完全一致才点「数字一致，允许连接」。 |

配对名只用于当前邀请。若名称暂不可用，请换名或留空自动生成。其他人使用相同中继地址也需要自己的配对授权。同一台电脑可以再连一部手机。每部手机单独确认范围和期限。丢失设备时，在电脑上选中那部手机断开并撤销。

## 从手机接手任务
- 两端升级到 3.2 后，连接会回到「手机端」。同一台电脑、同一共享范围里的手机共用这条主对话。新消息、切换模型或重新配对会接着已有内容。旧对话仍可查看，归档保持只读。选择其他项目会切到它自己的对话范围。
- 直接发送，助手会区分问答、按需查询和处理文件。不想查询时可写“不要联网”，或在「更多 → 设置 → 对话 · 按需联网」关闭。受信手机可在盾牌图标下查看、收紧电脑给的权限。只读请求即便在可写的项目里也会限制本轮工具。终端和系统设置不随手机连接开放。
- 配对时电脑决定能否管理普通文件权限。允许修改时，符合范围的普通项目文本可以不再逐次询问。可逐项处理的审批仍能拒绝或允许一次。撤销或切模型后，旧批准不再生效。
- 在模型选择中点「跟随电脑」可用电脑刚选好的已授权模型。切换服务商仍在同一对话，模型可能收到最近最多 8 轮可交接的文字摘录。附件、工具、许可不自动转交。若不希望旧上下文发给新服务商，请先核对使用范围。正在执行的消息不会被悄悄改派。
- 从左上角历史入口查看当前范围内的项目、独立对话和归档。手机切换不会改变电脑正在查看的窗口。每轮保留原模型和执行凭证，旧消息可以复制、编辑后重发或重试。
- **第一次试做** 在测试项目里发送“请在项目中创建 hello.txt，内容为你好”。核对文件和文本，再发送“只读 hello.txt，告诉我第一行”。只读授权下请从第二步开始。历史和可选的滚动摘要留在电脑。
- 成果预览支持已核验且未变化的 TXT、MD、CSV、TSV 和 RST 文件。文件不超过 128 KiB，最多显示 12,000 个字符。其余成果请在电脑打开。手机可对符合条件的已暂停本地目标做一次「继续核对」。这一步只读，不发送草稿，不增加继续计数。实际续做仍由电脑端确认。
- 手机设置可选 7 张壁纸或纯色、5 种主题色、明暗模式、三档字号和四档壁纸浓度。外观保留在手机，不改电脑设置。

## 草稿和附件

**文字草稿会在发送前同步。** 授权手机发任务后，电脑侧栏「草稿」可打开已有的同步草稿，包括还没发第一条消息的新对话。每条最多 4,000 个字符。两端同时修改时，出现「两端草稿不同」请先核对，再选择保留哪一端。看到「已同步到电脑」后再切走。过长、疑似包含密钥或连接异常的内容可能无法同步。不要依赖过滤器屏蔽所有私人信息。

只有文字随草稿同步。附件、模型选择、工具和权限设置不随草稿同步。电脑有可用系统安全存储时会加密保存同步草稿，否则仅在内存保留。手机端断开不会删除已经同步到电脑的文字。清理时请在电脑检查「草稿」，清空对应内容并核对状态。

**手机发附件**　在空闲的对话中添加文件，并写下希望模型做什么。每次限一份。PDF 最大 64 MiB，Office 文档最大 16 MiB，照片和文本最大 1 MiB。传输大文件时请保持前台，等电脑确认。切回 App 会先检查原连接，系统回收应用或网络中断时仍可能需要重连。手机在运行中的同一配对里暂存一份待发附件。断线后恢复到原对话、授权和任务状态未变时，先核对文件和页码，再点发送。切换对话、退出应用、撤销授权或原任务变化后需重选。若发送结果不明，先点「查回执」或到电脑核对，避免重复执行。文件名最多 128 个字符，提取后的文字最多 400,000 个字符。PDF 解析、文档结构和模型上下文可能更早达到限制，过长请拆分。
| 内容 | 发送前确认 |
| --- | --- |
| 相册照片 | App 缩小图片并转 JPEG，长边不超过 1,536 像素。模型须声明支持图片输入。 |
| 文本 | 仅 UTF-8 编码的 TXT、MD、MARKDOWN、CSV、TSV、JSON、LOG 或 RST。 |
| Word | DOC、DOCX 正文。请在电脑核对排版和图片。 |
| Excel | XLS、XLSX 可提取的单元格文字和数值。公式请先在电脑重新计算并保存。 |
| 演示文稿 | PPTX 文字，请在电脑核对版式。 |
| PDF | 明确选择页码或整份。文档最多 300 页，一次可选最多 50 页。整份限 50 页以内。示例 `2,4-6` 选第 2、4、5、6 页。无可提取文字的扫描件请先做文字识别。 |

点发送后，手机才通过加密通道把文档原件或压缩照片传给电脑。电脑在内存中解析文档，在对话中保留提取的正文、所选页文字或压缩照片。页码限制针对本次附件。此前已发送的历史和工具对项目原件、其他副本的权限需分别检查。请查阅 [PDF 选页与附件验证](210-pdf-and-phone-verification.md) 及 [电脑端分章 Word 指南](210-word-verification.md)。

## 重连、暂停和退出

**3 天或 7 天是允许重连的期限。** 电脑仍需运行 TechCode、联网并解锁。这个期限不延长两分钟的配对邀请，也不会让已中断的任务自动重跑。

**配对申请中**切到后台会取消配对名请求。**已经配对后**短暂离开再回来，若原连接状态不明，手机会先向原电脑确认。系统休眠、清理进程或网络限制仍可能使连接中断。看到「立即重连」时可尝试恢复连接。任务或审批不会自动重发，结果不明时不要手动重发。

| 情况 | 实际行为 |
| --- | --- |
| 本次连接 | 在线时维持连接。手机进程关闭、长时间断网或电脑锁屏、睡眠后可能需要重新配对。 |
| 3 天或 7 天 | 仅「自动连接」提供。两端保留重连凭据，在有效期内可重开手机 App 尝试重连。电脑面板显示截止时间。 |
| 电脑最小化到托盘 | 应用仍在运行，连接和任务可继续。 |
| 电脑锁屏或睡眠 | 手机发起的任务会中断。多日连接暂停，恢复并解锁后可尝试重连。请先核对任务和文件。 |
| 电脑端官方应用内升级 | 仅对有效的多日连接尝试一次恢复。要求电脑系统安全存储可用，升级交接后 15 分钟内启动指定目标版本，且资料索引、项目目录和模型授权仍可核对。失败时请重新配对。 |
| 手动退出电脑端、手动断开、撤销或到期 | 原连接失效，需重新配对。手动退出再安装新包不属于应用内升级交接。 |

断网时电脑可能仍在执行。重连后 App 会查询原操作回执，尝试恢复长回复和文本预览。结果不确定时先检查电脑上的任务与磁盘文件。恢复阅读不会自动重发写入或批准操作。手机失联或遗失时，请在电脑点「断开并撤销」。已完成的写入和已传到另一端的内容不会因此消失。

## 排查连接

| 现象 | 下一步 |
| --- | --- |
| 电脑只显示二维码，找不到 8 位码 | 扫码先核对 6 位数字，再把电脑新显示的 4 位码输入手机。使用配对名时，请先从手机发送申请，电脑收到请求才显示按钮。 |
| 电脑已显示 8 位码，手机仍在「等待电脑确认」 | 保持联网。等待约 10 秒仍无输入框，点「取消并重新配对」。在电脑点「断开并撤销」，生成新邀请再试，勿用旧码。配对途中切到后台也要换新邀请。 |
| 电脑没有配对名，或刚拒绝了请求 | 专属中继或被拒绝的邀请可能只剩扫码入口。需要配对名时，在电脑点「断开并撤销」，切回「自动连接」重新生成邀请。 |
| 扫码提示权限不足 | 先核对手机版本。2.10.2 可点「重新申请」。系统不再弹窗时可点「打开应用设置」，允许使用相机，再回来点「扫码连接电脑」。也可改用配对名。 |
| 手机只看见扫码入口 | 退出扫描页，向下滚动到「扫码连接电脑」下方，找「用配对名连接」。 |
| 能看任务，却不能提交 | 在电脑核对本次授权的项目与模型。未勾选模型时只读。只开放你准备使用的模型，再重新配对。 |
| 点发送后断线 | 恢复连接后先点「查回执」，或在电脑查看任务与成果。未确认结果前不要重复发送。 |

- 生成失败时，查看是否有不可用的项目、配对名或连接。核对网络和系统时间。邀请过期后重新生成。没有模型时，可先只读配对，或在「模型连接」配置后刷新。
- 自动连接无需打开中继网址。浏览器访问中继根地址可能返回 404。旧专属部署需要管理员确认支持原生 App。勿使用陌生人提供的地址。
- 清理或回退前请备份电脑本地资料，核对已同步的草稿。Android 降级可能需要卸载，未同步内容可能丢失。提交问题时请删去二维码、配对信息、路径及私密材料。

## 数据与加密

- 自动连接使用 Cloudflare 入口，每次配对有独立的临时身份与通道。专属中继沿用已登记的电脑身份。中继验证签名票据，设备通过 WSS 连接，使用 TweetNaCl box 对消息端到端认证加密，并检查方向和递增序号。配对协议尚未经过独立安全审计。
- 中继不持久化聊天、文件、修改差异或模型密钥。服务商仍可能处理配对名、房间标识、IP、连接时间及流量大小。海外节点可能在境外处理这些信息。检查手机更新会单独访问官网。电脑以本机 SQLite 记录设备编号、事件序列与操作回执。
- API 密钥只在电脑读取。使用云模型时，电脑会将消息、所需历史、附件内容和必要项目资料发送给指定服务商，可能收费。兼容接口可能继续转发。普通聊天也可能使用云模型。
- 手机配对与应用内可选账号分开。邮箱验证由 Cloudflare Access 处理。另行同意后，账号服务才会加密保存邮箱、昵称、可选称呼与同意记录，并保留账号索引和更新时间。服务在提交时短暂处理明文。管理员查看需通过邮箱验证并持有独立的本地解密密钥。账号资料库不收集对话、项目文件、模型密钥或浏览器 Cookie。可在账号页删除资料，本机项目与既有导出副本不随之删除。访问和备份记录按服务配置保留。

## English quick start

[Your first desktop project](quick-start.md#english-walkthrough) · [Android updates](#android-in-app-updates) · [Pairing troubleshooting](#pairing-troubleshooting) · [Reconnect and update](#reconnect-and-update)

> **First install or upgrading from [Android 2.10.1](https://github.com/Zeruik/TechCode/releases/tag/mobile-v2.10.1)?** On your phone, [download the Android APK from the website](https://zeruik.top/#download) and check its SHA-256 against the [matching Android release](https://github.com/Zeruik/TechCode/releases). Install over the existing app without uninstalling it. Stop if the hash or signing identity differs. Version 2.10.1 only links to a release page and lacks the `android.permission.CAMERA` declaration. Update both clients before pairing.

1. Check the [desktop and Android versions](https://zeruik.top/#download) first. See [connections in 3.0](connection-3.0.md) for newer builds. Check the version at the top of **设置** (Settings) on your phone. The two apps receive independent patches. Android supports arm64-v8a and x86_64. There is no public iPhone package or web control panel. Pairing needs no account or inbound port.
2. Click the phone icon in the desktop sidebar and keep **Automatic**. The default scope includes projects available at pairing time, independent chats and archives. New projects stay out of scope. Choose **Single project** to limit the phone to one project. Opening the panel alone shares nothing.
3. Leave model connections unchecked for read-only access. Check a local model or configured API to allow tasks and two-way text draft sync. **Select all** includes all available paid connections. Check your provider, quota and scope first.
4. Choose this connection only, three days or seven days. Leave the pairing name blank to generate one or enter 6–24 letters, digits or hyphens, without a leading hyphen. Avoid real names or account identifiers. Generate an invitation and use it within two minutes.
5. On Android 2.11.1, tap **扫码连接电脑**, allow camera access when prompted and scan the QR code with the rear camera. Alternatively, choose **用配对名连接** (pair by name) without using the camera. Enter the name and tap **向电脑请求连接** (request connection). Keep the phone app in the foreground. When your computer receives your request, click **Show pairing code**. Enter all eight digits on the phone, including any leading zero, and tap **核对配对码** (verify). **Both methods end with a six-digit check.** Click **Codes match, connect** on the computer only if the numbers on both devices match. Reject unexpected requests. The computer now displays **four new digits**. Enter them on your own phone within five minutes. Five wrong attempts cancel the request. Neither scanning nor clicking Allow on the desktop grants access by itself.
6. Choose a project or independent chat. Search titles, check progress, filter waiting tasks or read archives. Each history page contains up to four turn excerpts with the recorded model, reasoning level, mode and attachment names. Your phone's selection leaves the desktop window in place.

### Android in-app updates

Starting with Android 2.10.2, get future updates directly in the phone app. It checks [the website index](https://zeruik.top/mobile.json) and downloads the APK from TechCode’s GitHub mobile releases. You can leave your computer offline.

1. On a paired phone, open **更多** (More) and scroll to **更新与帮助** (Updates and help). Tap **检查更新** (Check for updates) beside the version. The same button appears at the top of the app settings. You may see **有新版本** (New version) or the current progress instead. **已是最新版本** means you are up to date.
2. Tap **下载更新 · 仅 Wi-Fi** to download over unmetered Wi-Fi. **等待 Wi-Fi** means the download will continue when a suitable network is available. To use mobile data for this download only, tap **本次允许使用移动网络** and confirm **允许本次下载**. Data charges may apply.
3. **暂停下载** pauses and keeps progress. Choose **继续下载** to resume or **重试下载** to retry after a failure. To discard the download, select **取消下载** and confirm **删除更新**. Automatic checks are on by default. To opt into automatic downloads, keep **自动检查更新** on and enable **Wi-Fi 下自动下载**.
4. The app verifies the SHA-256, application ID, version and signature. A failed check stops installation and leaves the current version in place. Discard the failed download and check again.
5. When you see **可以安装** (Ready to install), check your tasks first. Installation restarts the phone app. If prompted, use **前往系统设置** to decide whether to allow TechCode to install apps. Return, tap **安装更新** and confirm in Android after the package is checked again. If you cancel the system prompt, the existing version stays installed. You can retry or tap **删除安装包** to remove the download. Check the version, connection and task status after installing.

### Pairing troubleshooting

- **Only a QR code on the desktop?** Scanning skips the eight-digit step. If pairing by name, keep the phone app in the foreground. The computer shows the button for the eight-digit code after it receives your request.
- **Eight digits on the computer but no input field on the phone?** Stay online. After about ten seconds of waiting, tap **取消并重新配对** (Cancel and pair again) if the field is still missing. Revoke the invitation on the computer and generate a fresh one. Discard the old code. Switching to another app during a pairing name request cancels it.
- **No pairing name, or you declined a request?** A dedicated relay or declined invitation may offer only a QR code. Disconnect and revoke that invitation, switch to **Automatic** and generate a new one.
- **Camera access denied?** On 2.10.2 tap **重新申请** (Request again). If Android has stopped prompting, use **打开应用设置** to allow camera access and tap the scan button again. To skip the camera, cancel the scanner and scroll below the scan button to pair by name.
- **You can view tasks but cannot send one?** Check the project and model permissions on the computer. If no model is enabled, the connection is read-only.
- **The link dropped while sending?** Check the receipt or the task on the computer before sending again.

### Send and review

- Use 手机端 to return to the dedicated thread. Its history and optional rolling notes live on your computer. Send another message during a reply to queue it. With both clients at 3.0.1 or later, Chat decides when to check public information. A separate 联网 button may appear with an older desktop. Add “don’t search” to a message or disable automatic lookup in phone settings. [Open-Meteo](https://open-meteo.com/en/terms) receives the city and city coordinates for weather (non-commercial use). Other public search terms go to Bing. Files and history stay out of searches. With both ends at 3.2 or later the phone opens the conversation directly. Another authorized phone in the same scope can use it too. Changing providers keeps the thread. Check the destination before sending, since up to eight recent eligible text exchanges can follow the handoff.
- To try it in an empty test project, ask for a new `hello.txt` containing one line. If approval is needed, check the target and text before approving. A trusted scope may allow the change directly. Check the receipt and open the preview. Phone previews support verified, unchanged TXT, MD, CSV, TSV and RST files of up to 128 KiB. Up to 12,000 characters are shown.
- You may add instructions, queue text, stop or approve ordinary text changes only for tasks this link started. Desktop full access does not transfer. Terminal commands, screen control, browser actions, plugin installation, publishing and unrelated projects remain outside phone control.
- Eligible paused local goals offer a read-only check. It leaves unsent text and continuation counts intact. Resume execution on the computer. Check the original receipt and files before resending after a network interruption.
- The phone keeps its own appearance preferences. Choose seven wallpapers or a solid background, five accent colors, light or dark mode, three text sizes and four wallpaper strengths.

### Unsent drafts and files

**Your text may appear on the other device before you press Send.** When task submission is enabled, shared text drafts sync both ways by default, up to 4,000 characters each. Use **Drafts** in the desktop sidebar, including for a new conversation. Resolve concurrent edits by selecting which draft to keep. Wait for the synced indicator before switching. Do not enter secrets. The desktop encrypts saved synchronized drafts when secure system storage is available. Otherwise, it keeps them in memory only. Disconnecting the phone does not delete text already synced to the computer. Clear it there and check the status.

Draft sync excludes attachments, model settings, permissions and tools. Send one attachment per new message. Both apps need 2.11.1 or later for large files. PDFs can be up to 64 MiB, Office files up to 16 MiB and photos or text up to 1 MiB. Stay in the foreground while sending. Android checks the existing connection on return and reconnects when necessary. The app can retain an unsent attachment in memory after reconnecting to the same unchanged conversation. Review the file and PDF pages before sending. Changing conversations, quitting the app, revocation or a changed task discards it. Check the receipt before retrying if delivery is uncertain. Steer and queue take text only. File names have a 128-character limit. Extracted text has a 400,000-character ceiling. PDF extraction, document structure and model context can impose smaller limits.

- Photos are resized to a maximum long edge of 1,536 pixels and converted to JPEG. Select a model with image support.
- Choose a DOC, DOCX, XLS, XLSX or PPTX for local text extraction or UTF-8 TXT, MD, MARKDOWN, CSV, TSV, JSON, LOG and RST.
- For PDFs choose a single page, a range such as `2,4-6`, or the whole document. Select up to 50 pages from a document of up to 300 pages. Whole documents can have up to 50 pages. Scans need text recognition first. [Page selection and tests](210-pdf-and-phone-verification.md#english-quick-guide) · [Desktop Word guide](210-word-verification.md#quick-start)

The computer receives the original document or compressed photo over the encrypted channel only on send. It extracts text locally. The conversation can retain the selected text, document body or compressed photo. PDF selection applies to this attachment. Earlier context, other copies and separate tool permissions still matter.

### Reconnect and update

- **The computer must be online, running TechCode and unlocked.** Minimizing to the tray keeps it running. A session-only link may require a new pairing after a long outage, lock, sleep or phone app restart.
- **Returning to the phone app after pairing**　After a brief time in the background, the phone checks an uncertain connection with the original computer first. Power management, process shutdown or network restrictions can still interrupt the link. Use **立即重连** (Reconnect now) if offered. Tasks and approvals are never replayed automatically. Check **查回执** (receipt) or inspect the files on the computer. Do not resubmit a task with an unknown outcome.
- Automatic connections can keep reconnect credentials for three or seven days. Reopen the phone app within that period to try reconnecting. Lock or sleep pauses a multi-day link and interrupts phone tasks. Check progress after unlocking. A reconnect does not replay interrupted actions.
- For an official in-app desktop upgrade, a multi-day link can be restored once if secure storage is available and the expected version starts within 15 minutes of handoff. The lease, local index, authorized directories and model grants must still validate. Pair again if restoration fails.
- Manual disconnect, quitting the desktop app, revocation and expiry require a new pairing. If the phone is lost or offline, disconnect and revoke on the computer. This cannot undo completed edits or recall data already sent.
- Check desktop updates in **Help & copyright**. Use [Android in-app updates](#android-in-app-updates) for the phone. Back up data before rolling back. Android downgrade may require uninstalling, which can lose unsynced content.

### Data and privacy

Automatic pairing uses a Cloudflare relay and a distinct encrypted channel. The relay can process pairing names, connection identifiers, IP addresses, times and traffic volumes, including outside your country. It does not persist chat content, files, diffs or API keys. The pairing protocol has not had an independent security audit. The computer retains local receipts and event counters.

API keys stay on the computer. Once confirmed, cloud requests may send messages, necessary history, attachment content and relevant project material to the provider. Usage may cost money, including in chat mode. Compatible gateways may forward requests.

An optional account is independent of pairing. Cloudflare Access handles email verification. After separate consent, the account service encrypts the email address, nickname, optional form of address and consent record, and retains an index and update time. It briefly processes plaintext during submission. Administrative access requires email verification and a separate local decryption key. This profile store excludes chats, projects, model keys and browser cookies. Deleting profile data on the account page leaves local projects and prior exports intact. Access logs and backups follow the service configuration.

## 协议与测试

桌面采用 v1 的项目、任务、事件及回执接口。每次修改绑定指定项目、对话、轮次、版本及请求编号。开放的桌面端代码位于 `src/task-port.mjs`、`src/companion-host.mjs` 和 `companion/channel.mjs`。运行 `npm ci` 后通过 `npm test` 验证离线边界。中继集成用例需要单独提供服务端测试环境，缺失时会明确跳过。桌面构建不依赖该环境。

## 历史验收

以下保留 2.9.0 当时的实测记录。网页入口已停止服务。文中旧发布包、旧域名状态与旧测试步骤仅供历史核对。

<details>
<summary>查看旧版网页端验收记录</summary>

## 2.9.0 Beta 初版验收记录

- 基线 1900486。Windows 应用版本 2.9.0.0。测试实例使用隔离资料目录和测试开关。另一次正常模式启动独立 Windows 副本，验证了电脑公钥生成和预检绑定，未在现用版本执行安装或升级。
- app.asar SHA-256 为 EF03FAB1BBD96070FB505325E8A40B638C4D5DB7490D3680E00A115A33C7ECF2。部署预检产出的 Worker 模块 SHA-256 为 9A9C240E2E6D799940B200B3953E673E532125AC9686153735A4E7C1E5B1CD2B。身份通过环境绑定，未写入模块。
- 实际执行了 Edge 390×844 移动视口和本地 workerd，解码电脑端生成的二维码图像。伪造房间被拒。号码匹配后点击同意，手机从甲对话请求本机 qwen3.5:4b 回复，桌面仍为乙。第二次任务请求写入 handoff.txt，授权前文件不存在，手机批准后文件为预期文字，手机可读回。
- 强制断开 WebSocket 和手机浏览器网络 300 秒，检查没有新连接接收数据。网络恢复到重新显示已核验内容本次为 1875 毫秒。甲对话仅增加两轮，乙对话没有变化。电脑端撤销后移动页面清空。该单次耗时包含重新打开预览，不能推算公网 P95。离线窗口内没有新增长任务事件，批量补发尚待实测。
- 自动回归 320 项通过。未完成公网部署、实体手机、真实多电脑、安全审计及跨平台发布验收。

## 2026-12-13 手机网页版增量验收

- 电脑测试包 app.asar SHA-256 为 AC9A1C5CFAA18164358BB002A76884C3F373C0F8E2D43112DD9DFA9179C2F069。最终中继模块 SHA-256 为 CEFE36CCEC9166F23D2839243E5518E8BDC37D388850EA97B4F02EAEACBD2C52。部署后核对 Cloudflare 返回单版本 100% 流量。
- 本地 workerd 运行部署预检的完整模块。Windows 电脑端隔离项目配合真实 Ollama Qwen 3.5 4B，WebKit 模拟 iPhone 从图片进入，Chromium 模拟安卓粘贴链接。均验证六位数、跨项目隔离、手机与电脑选中对话独立、批准前未落盘、批准后原文读回、离线三秒、重连、撤销。WebKit 关闭测试连接后，Windows workerd 记录 WSARecv 64，业务断言通过。另测了拒绝异站链接、HTML 按原文显示、重复任务保护与超长消息。
- 已在线打开专属 HTTPS 首页，在 WebKit 和 Chromium 验证安装清单、图标与非法链接拒绝。Chromium 离线页恢复通过。公网未在本轮重新提交用户任务，模拟视口不能替代真机安装或蜂窝网络验收。
- 官网与中继分开部署。公开官网只包含产品介绍、演示和下载指引。公共网站不能连接访问者的私人电脑。主域名等待 GitHub Pages 证书，HTTPS 镜像只发布 site/ 内受版本控制的静态文件。

</details>
