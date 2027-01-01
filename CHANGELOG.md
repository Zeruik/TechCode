# TechCode 版本记录 · Changelog

[3.x](docs/releases/3.x.md) · [2.x](docs/releases/2.x.md) · [1.x](docs/releases/1.x.md) · [English archive](docs/releases/3.x.en.md)

## 3.2.5 · 更快处理待发消息 / Faster queue controls

[桌面与手机操作图解](docs/releases/3.x.md) · [Desktop and Android guide](docs/releases/3.x.en.md)

## 3.2.4 · 离线历史审阅 / Offline history

[使用与核对凭证](docs/releases/3.x.md) · [Review saved evidence](docs/releases/3.x.en.md)

## 3.2.0 · 一条对话，接着做 / Pick up the conversation

- 电脑和 Android 升级后，打开手机默认回到对话。多部获准手机在同一共享范围沿用一条主对话。换模型保留对话，原有记录仍可查。普通消息按当前授权直接发，自动判断日常问答、公开查询或项目工作。旧消息支持复制、编辑后重发和重试。
- 可取回、插队或暂停手机队列，停止后能在原对话发新消息。关闭软件或撤权会结束连接。设置了期限的授权在前后台按相同截止时间失效。
- Android 可在通知中查看新回复、定时结果、待确认事项及更新提醒。系统允许时可保持后台接力，随时能关。更新时本次使用移动网络的选项跟随应用主题。通知实时性受系统、网络和电脑在线状态影响。
- Windows 语音对话改进连续转写、插话停播与摘要选择。Skymouse 优先寻找目标，操作前再次检查，停止后不派发后续输入。Office 支持回看素材变化、复用已批准的版式和继续交接。
- [图文实测](docs/construction-3.x.md) · [手机与队列](docs/phone-queue.md) · [定时天气](docs/scheduled-weather.md) · [语音对话](docs/voice-call.md)

Update the desktop and Android app together. Authorized phones with the same shared scope continue one primary thread across model changes. Send directly, copy or revise old messages, bring a queued item back to the composer, or stop and send something new. Tool choice follows the request and the current computer grant. You can still inspect older threads.

Android can notify you about replies, scheduled results, pending decisions and releases. Delivery depends on notification permission, device power policy, network access and host availability. The mobile data option now follows your theme. Windows improves live transcription, interruptions, memory choices and target checks across displays. [Illustrated roadmap and test scope](docs/construction-3.x.en.md)

## 3.1.7 · 窗口变动复核、连续听写与手机记录 / Moving windows, live dictation and mobile history

- Windows 上的 Skymouse 在支持的普通控件移动后重新定位，遇重名、遮挡或目标更换会停止。复选框已经是指定状态时不再反向点击。连接全部显示器后，询问各屏打开的应用可在本机直接列出清单。
- 输入框和已有会话的语音对话支持本机连续听写。允许每轮朗读时插话后，单纯附和不会占掉本轮唯一的打断机会。可随时手动停止，识别文字需要核对。
- 手机与桌面按项目归拢手机对话，保留独立历史。Windows 可在本轮授权受信手机请求停止协作。电脑确认停止不会撤销已发出的操作。
- 改善恢复时对同名副本的核验，以及小上下文里明确点名技能的选择。[操作步骤](docs/handoff-3.1.md) · [OpenMouse](https://github.com/Zeruik/OpenMouse)

On Windows, Skymouse rechecks moving controls and stops on an ambiguous or replaced target. Dictate a draft continuously or interrupt a spoken reply with headphones. Desktop and Android group mobile conversations by project without merging their contents. A trusted phone can request a stop for the current Windows session with the desktop user's consent. Check the host receipt before retrying. Recovery now checks file identity, and explicitly requested skills take priority in small contexts. [Walkthrough](docs/handoff-3.1.md#english)

## 3.1.6 · 跨屏共驾与本机语音 / Cross-display control and local voice

在 Windows 工作对话的左下角单击 Skymouse，右键可手选。各屏幕显示编号，顶部可听写到草稿。语音对话支持耳机插话试验，应用声音和环境提示可独立控制。Android 保持 3.1.4。

Click Skymouse to connect displays on Windows or right-click to select windows. Dictate from the top bar and try headphone interruptions in Chinese or English. Android stays at 3.1.4.

## 3.1.5 · Skymouse

Windows 支持在对话中直接说出应用和按钮，自动审批或完全访问下可直接点击唯一匹配的普通按钮。支持按显示器选取窗口，任务结束释放控制。保留手选、仅指引与急停。Android 继续使用 3.1.4。

On Windows, name apps and buttons in chat, then use auto approval or full access for unique ordinary button clicks. Select eligible windows by display or keep manual guidance. Control ends with the turn. Android remains on 3.1.4.


[简体中文使用说明](README.md) · [English guide](README.en.md) · [GitHub Releases](https://github.com/Zeruik/TechCode/releases)

## 3.1.4 · 手机确认计划 / Confirm schedules on Android

电脑和手机都更新后，可在已授权的工作对话确认计划。电脑执行并把天气发回原对话。

Update both devices to confirm a schedule in an authorized work chat and receive forecasts there.

## 3.1.3 · 手机管理计划 / Manage schedules on Android

在手机提出计划，电脑确认后可用手机修改、暂停或继续。

Propose a schedule on Android. After desktop confirmation, edit, pause or resume it on the phone.

## 3.1.2 · 计划权限与 Skymouse / Schedule permissions and Skymouse

- 在电脑上请模型提出定时计划，核对时间、目标对话和权限后确认。明确创建请求以保存回执为准。展开「权限详情」查看已保存的授权和当前生效范围。执行前复核，撤权后停止自动写入。
- Windows 侧栏左下角的 Skymouse 打开窗口连接面板。先选择共享范围，连接后可在原处停止。
- Ask the desktop model to propose a schedule. Review the time, destination and access before confirming. Inspect saved and effective permissions. Explicit creation requests require a scheduler receipt.
- On Windows, open Skymouse at the foot of the sidebar to select a window. Use the same button to stop sharing.

## 3.1.1 · 定时天气 / Scheduled forecasts

- 桌面端支持「每天早上8点查下上海天气，附上穿衣和出行建议」。确认城市和 Open-Meteo 后，按计划查询，无需逐次打开浏览器。旧计划请在「定时任务」中编辑并保存一次。电脑需保持唤醒且应用运行。
- 定时消息显示计划状态。普通文档自动写入沿用已有授权，执行时重新检查。敏感操作仍需确认。
- Confirm a city and Open-Meteo once for daily forecasts. Edit and save legacy schedules once. Keep the computer awake and TechCode running. The Chinese example above also requests clothing and travel tips.
- Scheduled messages show plan status. Ordinary project document writes recheck existing consent. Sensitive actions still require confirmation. Android remains on 3.1.0.

## 3.1.0 · 双端接力 / Continue across devices

[桌面版 / Desktop](https://github.com/Zeruik/TechCode/releases/tag/v3.1.0) · [Android 预览版 / Android preview](https://github.com/Zeruik/TechCode/releases/tag/mobile-v3.1.0) · [操作说明 / Guide](docs/handoff-3.1.md)

- 手机重新连接后回到上次的对话。核对设备和任务后停止本轮，旧的停止确认不会带到另一台电脑。
- 桌面与手机可以对比同一张图片的两种位置。切换模型或权限后，旧批准失效。桌面预演支持核对表格来源与项目排版规则。
- 电脑停止共享或更换底稿后，手机保留结束提示并移除旧确认按钮，防止误触。
- 手机纯对话会判断是否需要公开资料。问“你能做啥呀”直接介绍可用能力。问“明早会下雨吗”时，先问城市，回复“上海”后再给出当地早上的逐小时预报。你可以关闭自动查询。天气和新闻分别注明来源。
- 分章撰写 Word 时，合并前提示相似度最高的几组段落，供你决定是否修改。声音标记改进了分块解码时的时间对齐。
- 对话分支可以预览并引用所选结论。桌面检索打开结果时再次验证来源。
- 同一项目切换服务商或自定义接口时，自动摘要按原连接隔离。手写项目记忆仍共享。
- Compare picture positions across devices, check the latest proposal before saving a separate copy and reauthorize after a model change.
- If sharing ends or the source changes, the phone shows what happened and discards the old review controls.
- Reopen a conversation on the correct computer. Check the device before stopping a task and verify pending actions after a disconnect.
- Chat on Android chooses when to look up public information. Ask what it can do for a direct answer. Ask whether it will rain tomorrow morning and reply with a city to get hourly forecasts in local time. You can disable automatic lookup. Weather and news cite their own sources.
- When you draft a Word document in chapters, you can review similar passages before merging. Audio markers now align more reliably across decoding blocks. Branch citations and source checks help you revisit the original decision.
- Automatic project summaries stay on their original model connection. Handwritten project notes remain shared.

## 3.0.1 · 按需联网 / Automatic lookup

[桌面版 / Desktop](https://github.com/Zeruik/TechCode/releases/tag/v3.0.1) · [安卓预览版 / Android preview](https://github.com/Zeruik/TechCode/releases/tag/mobile-v3.0.1)

- 手机纯对话逐条判断是否需要公开资料。问助手身份或能力直接回答，天气按需查询。可[单条拒绝或关闭自动查询](docs/phone-queue.md)。
- 电脑在工作对话中识别指定页、图片和位移，生成意图锁预览。修正核对依据重复显示，继续保留原稿。
- Android 更新遇到短暂切网会重新检查 Wi-Fi，保留暂停和取消选择。

Chat checks each message independently. The desktop offers a preview for targeted slide moves before saving a copy. Wi-Fi-only downloads on Android recover after a network change unless you pause or cancel.

## 3.0.0 · 革新

[桌面版 / Desktop](https://github.com/Zeruik/TechCode/releases/tag/v3.0.0) · [安卓预览版 / Android preview](https://github.com/Zeruik/TechCode/releases/tag/mobile-v3.0.0)

- 在电脑选择演示文稿的一张图片，手机核对修改范围、移动距离和副本，再确认另存。原稿变化后需重新核对。[操作示例](docs/review-3.0.md)
- 电脑和 Android 可双向收发 24 MiB 以内的视频。手机播放缓存会自动清理，需要长期保留时请点「保存到文件」。[双端步骤](docs/transfer-3.0.md)
- 发送前可选「本轮不计入记忆」。本轮仍会发给所选模型，电脑保留聊天记录，后续自动摘要和模型上下文跳过这一轮。[记忆与清除](docs/memory-3.0.md)
- 工作图分别标出收到回执、已验证和结果待核对。切换模型时可以先看交接轮数和回执数量，原始工具记录和操作授权留在原对话。
- Windows 的窗口连接默认仅指引。需要代操作时，可以明确选择允许操作。
- Review an individual slide object on Android and save a verified copy on the desktop. If the source changes, review it again. [Walkthrough](docs/review-3.0.md#english-walkthrough)
- Share videos up to 24 MiB between Android and the desktop. Use Save to file to keep a copy after the playback cache clears. [Video steps](docs/transfer-3.0.md#english)
- Skip memory for one turn. The selected model still receives this request and the computer keeps its history. Future context and automatic summaries exclude this turn. [Memory controls](docs/memory-3.0.md)
- Follow the task map to distinguish a tool receipt from a verified output. Review the handoff scope before switching providers. Previous approvals stay with the original thread.
- Windows starts in Guide only. Choose Allow control to authorize input for selected windows.

## 2.11.2

- 手机停止任务后可在原对话继续发消息。旧队列保留为暂停，可以逐条取回、插队或继续。修改暂停中的定时任务后仍保持暂停。
- 在手机工作对话提出定时天气计划，电脑确认后才创建。电脑需保持运行，且天气来源可用。
- Send again in the same thread after stopping. Retrieve, promote or resume queued messages explicitly. Editing a paused schedule keeps it paused.
- Propose a scheduled forecast from a mobile work thread. Creation requires desktop approval. The desktop must be running and the forecast source available.

[Desktop 2.11.2](https://github.com/Zeruik/TechCode/releases/tag/v2.11.2) · [Android 2.11.2](https://github.com/Zeruik/TechCode/releases/tag/mobile-v2.11.2)

## 2.11.1

- 手机接力支持最大 64 MiB 的 PDF 和 16 MiB 的 Office 文档。选好 PDF 页码，电脑分块接收并提取所选文字。大文件请两端一起更新。
- 切回 Android 优先核实原连接。对话里的「更多」原位展开，减少软键盘收起和输入框跳动。
- Update both apps to send PDFs up to 64 MiB or Office files up to 16 MiB. Android checks the existing connection on return and keeps the composer in place when opening More.

## 2.11.0

- 手机接力在扫码和配对名两条路径增加电脑显示、手机填写的四位确认码。两端均需更新。
- 手机端专用对话、联网查资料、排队发送、模型交接、工作权限和更多文档格式。草稿同步按回执核对，安装受阻时按实际原因提示。
- Desktop and Android now require an additional four-digit check for new pairings. Continue your phone thread on the computer, queue messages, review text handoffs, request a public lookup and attach Office documents or selected PDF pages. Update both clients before pairing.

## 2.10.1

- **桌面配对**　电脑选「自动连接」后，手机可扫码或凭配对名发起申请。电脑收到申请才显示「显示配对码」按钮。拒绝申请后仍可扫码，再次使用配对名需重新生成邀请。[配对帮助](https://zeruik.top/#pairing-help)
- **指定 PDF 页**　通过应用内搜索、重试或继续目标时，保留附件的选页范围。范围冲突时提示重新选择。终端和其他应用访问独立原件仍按各自权限处理。[验证范围](docs/210-pdf-and-phone-verification.md)
- **分章写 Word**　重复段落只重写出错的编号，保留同批其他有效内容。重试前核对已保存的草稿，改动或丢失时停止。合并另行确认。[续写示例](docs/210-word-verification.md)
- **Android**　复用已发布的 2.10.1 手机预览版。修复系统文件选择器短暂断线后原对话附件丢失的问题。

The desktop patch adds pairing instructions, keeps PDF page selections during search and recovery, and repairs duplicate Word paragraphs without regenerating valid entries. Retry checks the saved draft before continuing. Confirm the final merge separately. Android 2.10.1 was released independently and does not need to be reinstalled.

## 2.10.0

- **配对与重连**　自动连接可扫码，或凭配对名发起请求。电脑批准后才显示 8 位配对码，两种方式最后都要核对 6 位数字。可选本次、3 天或 7 天。多日连接支持手机重开后重连。电脑需运行并解锁，锁屏或睡眠会中断手机任务。官方应用内升级满足条件时可在 15 分钟内尝试恢复。手动断开、退出电脑端、撤销或到期后需重新配对。
- **共享范围与草稿**　配对时默认包括现有项目、独立对话和归档，可缩小到单个项目。新项目不会自动共享。默认只读。允许手机发任务后，未发送的文字草稿默认双向同步，电脑侧栏新增「草稿」。附件只随消息发送。[配对与隐私](docs/companion-2.9.md)
- **Android 预览版**　新增纯对话与工作模式切换、逐轮模型与思考档位、相册和文档附件，每次一份，最大 1 MiB。支持 7 张壁纸、5 种主题色和字号设置。改进断线后的原任务回执核对与长回复、预览恢复。
- **PDF**　修复英文、重复页码和排除其他页时可能误发全文的问题。每份附件独立确认页码或整份，电脑可预览提取文字。重试保留原选页。[验证范围](docs/210-pdf-and-phone-verification.md)
- **长 Word**　电脑输入 `/word` 可用本机 Ollama 分章撰写中文稿。中断后按原清单复用已核验的批次。可校验章节、段号与重复内容，再确认合并为新 DOCX。[清单示例与实测](docs/210-word-verification.md)

**English**

- Pair by QR or name. Name pairing requires desktop approval before an eight-digit code appears. Both routes finish with a six-digit comparison. Choose session-only access or three or seven days of reconnection. Reopen the phone app while the computer is running and unlocked. Lock and sleep interrupt phone tasks. Eligible in-app desktop upgrades allow a single 15-minute restoration window. Pair again after manual disconnect, desktop exit, revocation or expiry.
- Review sharing before pairing. Existing projects, independent chats and archives are included by default. You can choose one project. New projects stay private. Read-only access is the default. Enabling tasks also enables two-way sync of unsent text. Find synced drafts in the desktop sidebar. Attachments transfer only on send. [Pairing and privacy](docs/companion-2.9.md#english-quick-start)
- The Android preview adds chat and work modes, per-turn model and reasoning settings, one photo or document up to 1 MiB per message, seven wallpapers, five accents and text sizing. Reconnects recheck task receipts and try to restore previews and long replies.
- Each PDF now requires an explicit page selection or whole-document choice. This fixes accidental full-text inclusion with English, repeated or excluded page references. Review extracted text on desktop. Retries retain the original scope. [PDF checks](docs/210-pdf-and-phone-verification.md#english-quick-guide)
- Use `/word` on desktop to write Chinese chapters with local Ollama. Resubmit the identical list to reuse verified batches after interruption. Review paragraph numbering, structure and duplicate warnings before merging into a new DOCX. [Word workflow](docs/210-word-verification.md#quick-start)

## 2.9.3

- 修复手机只读核对后误报「自动继续次数已用完」。保留原目标的模式和累计次数，部分读取失败或受阻时提示继续核实。
- 修复「本次更新」功能卡文字遮住箭头、需要横向滚动的问题。
- 配套 Android 版显示核对所用的本地模型。切换对话和短暂断网后保留各自的草稿、模型与思考档位。多条网络切换时复查连接状态。
- 手机核对不会自动推进电脑上的目标。断开配对会清除手机内存中的草稿。请同时更新电脑端和手机端。

**English**

- Read-only phone checks now retain the desktop goal mode and continuation count. Failed reads and blocked checks stay unresolved.
- Release highlights wrap long text without covering the navigation arrows.
- The Android preview identifies the local verification model, preserves draft choices per conversation during reconnection and checks the active network during handovers.
- Continue execution on the computer. Disconnecting clears in-memory phone drafts. Update both apps for the full fix.

## 2.9.2

- 手机接力默认自动连接，每次配对独立加密。可直接新建共享项目，刷新或全选电脑已配置的模型。保留原有专属中继。
- Android 配套预览版新增标题搜索、任务筛选和断线回执核对。退出电脑端后旧连接失效。iOS 暂无公开安装包。
- 目标支持持续推进。遇到重复写入、状态不明或缺少进展会暂停，验收前复核文件。新增按页读取项目 PDF，改善网页与 PDF 合写 Word 时的来源核对。
- Windows 共享窗口期间可通过状态条停止，支持 Esc 快捷键及冲突提示，修复迟到状态覆盖审批。升级后可查看本版功能介绍。

**English**

- Pair the native Android preview without typing a relay address. Each connection has an independent encrypted channel. Create a project, refresh the model list or select all available connections. Existing private relays remain optional.
- Search conversations, filter tasks and check receipts after reconnecting. Quitting on the desktop ends the link. The iOS app is not publicly distributed.
- Continuous goals pause on duplicate writes, uncertain results or repeated lack of progress. Files are rechecked before acceptance. Read project PDFs by page and verify sources in two-source Word briefs.
- The Windows sharing indicator offers Stop and shows Esc when available. Late status events no longer override pending approvals. Upgrade highlights guide users to new features.

## 2.9.1

- 手机接力预览支持空项目首条任务、按电脑授权选择服务商与思考强度、手机确认普通文本写入、执行凭证与 SHA-256 核验。连接期间自动续期，退出后重新配对。Android 独立更新，iOS 尚未提供公开安装包。
- 修复切换模型关闭协作时全局人数丢失、手机写入重复创建项目目录的情形。完全访问下，模型自行选择的本机和内网网页仍须核对。服务商不接受思考配置时明确提示。
- [许可范围](LICENSE.scope.md)涵盖原创桌面核心。移动、网站和托管服务分开发行。
- Native phone pairing can start a first turn, select an approved desktop model, review text changes and verify receipts. Live connections renew until revoked. Android updates independently.
- Fixed team settings, duplicate project prefixes and local-network approval handling. Unsupported reasoning options now report a clear error. See the [guide](docs/companion-2.9.md).
- Earlier versions and platform-specific notes are preserved in [GitHub Releases](https://github.com/Zeruik/TechCode/releases).

## 2.5.0

- Windows 桌面操作支持多选窗口、双屏总览、可见指针和遮挡检查。可用 Ctrl+Alt+F8 停止共享。
- 完全访问对话可以查找项目外的具体目录，主 Agent 可以委派已定位的外部文件，子 Agent 将实际写入记录交回。
- 修复本地模型翻页参数差异导致跨软件任务提前结束的问题。
- Windows agents can inspect selected windows across displays, show their pointer and check for occlusion. Full-access agents can discover and delegate specific files outside the primary project.

## 2.4.4

- 十六张壁纸全部使用原创插画，保留原有设置及每天轮换。
- 完全访问对话中，公开网页常规操作可连续执行；普通新窗口链接在内置标签页中打开。改进用户指定填写内容的空格保真。
- PDF 和演示稿附件文字保留页号，演示稿附带文本对象编号。已验证按页读取与侧栏预览。
- Illustrated wallpapers, uninterrupted authorized browsing, and page-aware PDF and presentation attachments.

## 2.4.3

- 通过输入框的 /联网 或 /research 使用公开搜索、网页阅读及已启用的技能。缺少检索结果时显示失败原因。
- 修复对话正文被执行记录折叠、部分中文加粗残留和窗口按钮点击无响应。改进视频预览、选帧、项目外文件引用及只读搜索。
- New research command, visible browser clicks, video frame attachments, cross-folder references and more reliable Windows button activation.

## 2.4.2

- 修复部分演示文稿无法打开及预览页序错误。PPT 参数校验失败时允许在写入前纠正一次。聊天支持按明确清单合并 Word 分章草稿。
- 聊天支持保存本地二进制附件并导出到项目，预览 SVG，保留继续目标时未发送的草稿和已用次数。浏览器填写后回读当前值。
- Fixed PowerPoint relationships and slide order. Added one bounded retry for invalid slide content, explicit Word chapter merging, local binary attachments, SVG previews and draft-safe goal continuation.

## 2.4.1

### 简体中文

- **长任务恢复**：崩溃后保留已做检查点的正文，手动重试保留未完成片段。8K 上下文压缩不再因长文件清单阻断下一条消息。
- **协作交接**：子 Agent 已落盘、后续收尾中断时保留写入记录；重开后手动重试不强制重新分派已有成果，不改变批准范围。
- **思考界面**：低、中、高、超高、最高使用不同动效，默认/关闭静止，并支持系统减少动态效果设置。
- **壁纸**：内置壁纸增至 16 款，新增七款渐变壁纸；自定义图片在体积允许时使用无损存储。
- **构建与文档**：修正两项开发依赖的锁定元数据并加入构建前校验；中英文 README 不再写死旧版本号。

### English

- **Long-task recovery:** Restore checkpointed text after an unexpected exit. Manual retries carry incomplete text. Long lists of file names no longer block the verified next message in an 8K context.
- **Sub-agent handoff:** Preserve successful writes when a worker's final response is interrupted. Retrying after reopening no longer forces redispatch when work was already recorded. Approval boundaries are unchanged.
- **Thinking controls:** Active levels have distinct motion effects, from a light sheen to a double halo. Default and off remain still, and the UI respects reduced motion.
- **Wallpapers:** 16 built-in backgrounds, including seven new gradient designs; use lossless storage for custom images when the size limit permits.
- **Build and docs:** Correct two development dependency records and check the lockfile before packaging. The bilingual README no longer displays a stale fixed version.

## 2.4.0

### 简体中文

- **更新通道**　清单缺少部分平台时回退到 GitHub API 的单平台签名路径；手动检查不再被退避闸门挡住，限流且当天恢复时不再吞掉当日唯一一次检查。更新失败区分网络、限流与签名问题，限流时可以在界面直接重试。
- **子 Agent**　本地模型的重复失败阈值放宽并附带替代做法；拒绝甲、乙、丙、子任务一这类占位名；同名子 Agent 按职能跨轮聚合，展开可查看每一轮记录。
- **强制工具**　用户明确要求 Word、Excel 或 PowerPoint 时，即使云端模型也可能被要求实际调用 CreateOffice，并附带参数示例；模型声称无法访问文件时，自动附上真实工作目录与顶层条目。
- **权限**　完全访问不再因为切换模型而要求重新勾选；跨对话批准和切换对话后的待确认列表以当前真实请求为准，失效卡片不再弹出。任务队列的串行原因可在悬停与队列面板中看到。
- **界面**　表面透明度不再依赖壁纸，毛玻璃拥有独立的模糊与面板强度控制；浏览器操作显示可见光标、目标框和点击涟漪；手动展开的执行记录会被记住；排队消息条常驻显示。窗口控制区与顶栏使用同一材质。
- **上下文**　压缩历史时固定保留目标、最近三次进度、未完成子 Agent 与已修改的关键文件；小窗口模型选用的技能正文改为按需加载。
- **修复**　快速修复的显示调整可由任意已连接模型推荐；扩展信任按内容摘要绑定，同一项目内切换模型无需再次信任。
- **发布说明**　未使用官方私钥签名的构建无法通过应用内更新安装，需要在发布页面手动下载安装。

### English

- **Updates**　A manifest that lacks a platform falls back to the per-target signed GitHub API path. Manual checks are no longer blocked by a stored back-off, and a rate limit that resets later the same day no longer consumes the single daily check. Failures are classified as network, rate-limit or signature problems, and rate limits offer an immediate retry.
- **Sub-agents**　Local models get a higher repeated-failure threshold with concrete alternative guidance; placeholder names such as 甲/乙/丙 or 子任务一 are rejected; the same role is grouped across turns and each round can be inspected.
- **Forced tools**　An explicit Word, Excel or PowerPoint request now requires an actual CreateOffice call even on cloud models, with argument examples. When a model claims it cannot read files, the real work directory and its top entries are supplied.
- **Permissions**　Full access no longer needs to be reconfirmed after switching models. Approvals from another conversation and the pending list after switching use the live requests, so expired cards no longer appear. The serialization reason for queued tasks is visible in the tooltip and queue panel.
- **Interface**　Surface opacity no longer depends on the wallpaper; glass has independent blur and surface-strength controls; browser actions show a visible pointer, target frame and click ripple; expanded execution logs are remembered; the queued-message strip stays visible. Window controls share the top bar material.
- **Context**　Compression always keeps the goal, the latest progress, unfinished sub-agents and modified files. On small windows, selected skill bodies load on demand.
- **Repairs**　Display adjustments can be recommended by any connected model. Extension trust is bound to the content digest, so switching models inside one project does not ask again.
- **Release note**　Builds not signed with the official private key cannot install through in-app updates and must be downloaded from the release page.

## 2.3.1

- 移除对话和子 Agent 每次模型生成的七分钟截止时间。用户仍可停止任务，Ollama 超时、内存不足与推理进程中断分别提示原因。
- 失败或已停止的消息可直接重试，或就地编辑再重试。最近一轮保留以往尝试、附件和工具记录；较早的消息在当前对话末尾继续，保留后续历史。
- Windows 桌宠跨屏拖动跟随指针所在显示器。透明区允许鼠标穿透，角色、通知和工具条在负坐标与不同缩放的显示器上使用完整窗口绘制。

## 2.3.0

- macOS、Linux x64、统信 UOS V20 x64 和银河麒麟 V10 SP1 x64 可在「关于」下载、验证并启动系统安装。系统负责授权，安装结束后检查实际版本，再重新打开 TechCode。
- 保留旧版更新清单，另为国产 Linux 桌面提供按发行版签名的更新清单。2.2.1 用户可使用客户端已下载的文件完成首次过渡。
- Mac 磁盘映像内提供 TechCode.pkg，安装位置为 /Applications/TechCode.app。

## 2.2.1

- 修复编程模式下顶栏菜单被编辑器、终端或右侧面板遮挡的问题。
- 壁纸默认不透明度为 60%，输入框与卡片 80%，左侧栏 60%，右侧栏 80%。欢迎页标题、用户消息、助手回复和操作按钮在壁纸上更易辨认。编辑器与终端支持独立调节。
- 增加统信 UOS 和银河麒麟桌面 x64 的 Debian 安装包，降低 Linux 内置终端的运行库要求。
- Fixed IDE menu layering and wallpaper readability. Added separate chat, editor and terminal surface controls, plus x64 desktop packages for UOS and Kylin.

## 2.2.0

### 简体中文

- **网站登录**　登录弹窗保留原标签页的会话与回传通道，支持先开空白窗口再跳转。验证时由用户接手，AI 暂停操作。交回后需重新核实页面。
- **Google 与可画**　遇到 Google 登录可打开系统浏览器中的原网站。显示 Canva 国际版与可画中国版的区别。两种浏览器不交换登录信息。Windows 可在登录后单独连接应用窗口。
- **收藏和浏览历史**　地址栏新增星标，支持搜索、单项删除、暂停和清空历史。收藏与个人历史加密保存在本机，临时历史随最后一个临时页关闭而清除。常见授权链接不会写入记录。

### English

- Sign-in pop-ups retain their opening page and session, including blank-window redirects. The agent pauses for verification and checks the page again after the user returns control.
- Google sign-in can continue on the original site in your default browser. Canva China and Canva International are distinguished. Sessions are separate. On Windows you can share the selected browser window after signing in.
- Star and search bookmarks, revisit pages, pause recording or clear browsing history. Bookmarks and personal history use local encrypted storage. Temporary visits stay in memory and clear when all temporary tabs close.

## 2.1.0

### 简体中文

- **本机代码修复**　用本机 Ollama 在函数副本上修复聊天搜索、IDE 文件名和命令搜索、CSV 列分隔与代码块语言识别。可填写 1 至 4 个样例。原版必须能复现问题。补丁需通过样例和内置测试，你看过差异并同意后才生效。
- **回滚与升级**　补丁和样例加密保存在本机。可单独撤销，重启时重新测试，升级后自动停用。安装包、密钥、权限和更新程序不向补丁开放。原有 8 个选项保留在「显示调整」。
- **Windows 图标**　安装器根据图标内容生成文件名并刷新桌面和开始菜单快捷方式，避免升级后一直显示旧图标。

### English

- **Local code repair** uses a downloaded Ollama model to fix chat search, IDE file and command search, CSV delimiters or code block language detection. Supply up to four examples. At least one must reproduce the issue. Approve the diff only after your examples and the built-in tests pass.
- **Rollback and upgrades** keep approved patches and examples encrypted on this device. Each patch can be rolled back independently. Launching the app reruns the checks. Upgrading disables old patches. Patches cannot access the installer, keys, permissions or updater. All eight display options remain available.
- **Windows icons** now use filenames derived from the icon contents. Setup refreshes the selected desktop and Start menu shortcuts on upgrade.

## 2.0.0

### 简体中文

- **对话图片**　发出的图片直接显示在聊天记录中，点击可放大。缩略图按需从本机加载。Ollama 需要已安装且声明支持视觉的模型，普通文本模型不会收到图片。
- **编辑器与桌宠**　打开代码文件时才加载 Monaco。回到对话后可释放空闲语言服务，保留标签、未保存内容、撤销记录与光标。折叠桌宠也能在没有草稿时释放快捷窗口。退出会列出受影响的终端、任务和未保存文件。同机三次测量中，编辑后回到对话空闲时的私有内存中位数减少约 39 MiB（8.2%），见[测量方法](docs/performance.md)。
- **快速修复**　关于页提供 8 个可预览、可撤销的显示调整。可请本机模型推荐。升级后旧调整停用。反馈先预览，确认后可向官方仓库提交。
- **对话回收站**　删除会收起专属记忆和附件，可恢复。仅自动清理能验证归属、没有其他引用且为空的独立工作目录，保留用户文件。
- **连接账号**　可从应用发起 GitHub 或 Google 的官方授权。内置 MCP 只提供限定的只读操作，详细配置见[连接账号](docs/accounts.md)。

### English

- Images now have inline thumbnails in chat history. Installed Ollama vision models receive image pixels in the current turn.
- Load Monaco on demand and release idle language workers while keeping edits and undo history. Exit confirmation lists running tasks, terminals and unsaved files.
- Preview and undo version-specific display fixes, optionally with local model advice. Review public bug reports before submitting them to GitHub.
- Recover deleted chats with their private notes and attachments. Only verified, unreferenced, empty workspaces qualify for cleanup.
- Connect GitHub and Google accounts for limited, user-approved, read-only MCP queries. See the account guide for setup requirements.

安装包附 TechCode 的 SHA-256 摘要和 Ed25519 签名。Windows 未签 Authenticode，macOS 未公证。macOS 和 Linux 需在校验后手动安装。

## 1.9.0

### 简体中文

- **外观**　默认图标和桌宠改为小红。已有自定义名称和头像保留，仍可选择经典小橘。工作区可使用内置插画、渐变壁纸或自己的图片，分别调整壁纸、卡片和两侧面板的不透明度。拖动弹窗标题即可移动，双击居中。
- **工具与权限**　在「插件与技能」为可信技能启用跨对话按需调用。主模型可读取所选技能的全文，命令与插件仍受权限控制。可设置新对话的默认权限。桌宠快捷窗口可处理待确认的请求。
- **代码与网页**　从近期 VS Code 文件夹进入项目。运行前核对解释器、执行命令和终端。浏览器用本机 Ollama 翻译公开正文，切回原文时保留页面状态。
- **更新**　默认每天检查签名版本清单。可选择自动下载，Windows 还可在空闲五分钟后覆盖安装并重新打开。活动任务、未保存内容或打开的终端会阻止自动安装。

### English

- **Appearance**　The red Xiaohong mascot is the default. Existing custom names and avatars are preserved, and the original orange cat remains available. Choose from built-in illustrations and gradient backgrounds or a local image. Adjust wallpaper, card and sidebar opacity independently. Drag a dialog title to move it or double-click to center it.
- **Tools and permissions**　Enable trusted skills on demand across chats. The lead model can see the full text of skills it loads. Commands and plugins still require their own permissions. Set default permissions for new chats and respond to approval requests from the companion.
- **Editor and browser**　Open recent VS Code folders and inspect runtimes, commands and terminals before running a project. Translate public web pages with local Ollama and switch back without losing page state.
- **Updates**　Daily checks use signed release metadata. Opt into automatic downloads and, on Windows, in-place installation and relaunch after five idle minutes. Active tasks, unsaved work and open terminals block automatic installation.

## 1.8.0

### 简体中文

- **模型连接与分工**　新增智谱、Kimi、MiniMax、MiMo、Claude、Grok 及 HTTPS 兼容接口。中转站按地址隔离密钥。默认在同平台分工，可指定另一平台承接子任务。新增语音适配和可关闭的 Ollama 调优。未检测到本机模型时不再显示虚构的可用型号。
- **附件与文档**　粘贴文件和图片，长于 5,000 字的粘贴自动转为文本附件。发送前可预览。对话支持公式与代码的折叠和复制。主 Agent 可新建简单的 DOCX 和单工作表 XLSX，点击文件卡在右侧查看。
- **网页和窗口**　右侧支持多标签页、宽度适配和个人登录。模型只能操作临时页。Windows 可连接指定窗口，按需截图并操作，有红框、光标标记和 Ctrl + Alt + F8 急停。登录与验证码由用户处理。
- **对话与技能**　任务中可直接切换权限、编辑排队消息或插入本轮。分支复制当前对话记忆，后续各自更新。新的独立工作目录在 Project 下按日期命名。五项内置技能随版本更新，个人技能单独保留。
- **外观与更新**　可选昵称、背景偏好、毛玻璃和桌宠形象。更新页标明当前版本和最近成功检查的结果。红色 Windows 安装向导支持直接覆盖升级，卸载默认保留个人资料。

上传和共享前请检查内容。截图不会自动遮挡隐私。跨平台子任务、云端模型与语音可能另行计费。安装包有 TechCode 的 Ed25519 签名和 SHA-256 校验值。Windows 未签 Authenticode，macOS 未公证。

### English

- Connect six more providers and HTTPS relays. Use separate relay credentials and opt into cross-provider delegation. New speech adapters and optional Ollama tuning are available.
- Paste files, images and long text. Review attachments, fold or copy formulas and code, and create and preview basic Word documents and single-sheet Excel files.
- Separate temporary AI browser tabs from personal sign-ins. Windows can share a selected window on demand. Press Ctrl + Alt + F8 to stop.
- Change permissions during work, edit queued messages or steer the active turn. Branches copy chat memory. Five built-in skills update separately from personal skills.
- Customize your profile, companion and frosted glass theme. Update checks label cached results. Windows allows in-place upgrades and retains personal records by default.

Check screenshots and attached content before sharing. Cross-provider tasks and cloud services may incur additional charges. Packages have detached TechCode signatures and SHA-256 digests. Windows packages lack Authenticode signatures and macOS builds are not notarized.

## 1.7.0

### 简体中文

- **编辑器对话跟随工作目录。** 切换文件夹后，可在右侧选回该目录的对话或新建对话。发送时默认附带当前文件的相对路径和保存状态，可随时关闭。未保存的正文不会自动发送。
- **新增 9 款插画壁纸。** 图库现有 12 款离线壁纸，支持固定或每天轮换。拖动滑块可预览 1%–100% 的不透明度，对话页和编辑器的 Agent 面板共用设置。
- **思考强度支持滑块和方向键。** 可一键选择快速档位或恢复默认，档位随模型变化。
- **方案选项支持「自行填写」。** 编辑回答时暂停倒计时，返回选项会保留草稿并继续计时。回答不会批准工具操作。
- **新增「帮我批准」。** 本机规则仅为交互任务的主 Agent 自动批准主目录内的小型笔记改动，每轮最多 8 次。工具记录保留差异。此模式单独管理单项授权，不沿用其他模式的授权。

### English

- **Editor chats follow the working folder.** After switching folders, reopen a chat in that folder or start one from the Agent panel. Messages include the active file's relative path and save status by default. You can turn this off. Unsaved text is never included automatically.
- **Nine new illustrated wallpapers** bring the offline gallery to 12 designs. Choose a fixed image or daily rotation. Preview opacity from 1% to 100% and use the same settings in chat and the editor's Agent panel.
- **Adjust reasoning effort** with a slider or arrow keys. Jump to the fastest setting or reset to the default. Levels depend on the model.
- **Write your own answer** to a multiple-choice question. The timer pauses while you write. Returning to the choices keeps the draft and resumes the countdown. Replies cannot authorize tool calls.
- **Approve for me** uses local rules for small note changes by the lead in the primary folder, up to eight per interactive turn. Review diffs in the tool history. This mode keeps separate exact grants and ignores those from other modes.

## 1.6.0

### 简体中文

- **平台与更新** 扩展至 macOS Apple 芯片及 Intel、Linux x64 DEB。稳定版校验发行者 Ed25519 签名和 SHA-256。Windows x64 支持原位置更新，macOS 和 Linux 校验后显示安装包供用户手动升级。Windows 安装包未做 Authenticode 签名。macOS 应用仅临时签名，未经 Apple 公证。
- **本机模型** 新增兼容 OpenAI Chat Completions 的回环服务、模型检测、上下文设置和纯聊天选项。保留 Ollama 支持，按服务地址隔离模型配置和历史。
- **工作区** 左栏支持显示导航名称、折叠分组、整项目置顶、手动排序、未读、归档与恢复。右键可创建对话分支。项目可关联额外目录，关联目录的文件写入需逐次确认。
- **任务与权限** 新增有继续次数上限的目标模式，保留进度和证据，暂停后可继续，由用户验收。可记住和撤销当前对话的单项操作授权。右栏列出活跃和历史子 Agent 的分派、工具、用时及结果，可单独停止。
- **复用与记忆** 通过验收的任务可提炼为技能，可先查看拟发送的内容，再核对草稿差异。技能工坊支持版本比较和恢复。输入时可显示本机推荐，记忆面板可查看、执行或还原上下文压缩。
- **界面与工具** 增加十种离线语言、可搜索的 F1 指南、每日轮换壁纸。桌宠显示任务用时，可切换目标、插入指令和排队。代码编辑器可导入 Open VSX 静态配色，微软 Marketplace 扩展由 VS Code 运行。

### English

- **Platforms and updates** Added macOS packages for Apple silicon and Intel, and a Linux x64 DEB. Stable releases use Ed25519 publisher signatures and SHA-256. Windows x64 updates in place. macOS and Linux reveal the verified package for manual installation. Windows lacks Authenticode signing. macOS uses ad-hoc signing without Apple notarization.
- **Local models** Added loopback servers compatible with OpenAI Chat Completions, model detection, context settings and chat-only mode. Ollama remains supported. Model settings and chat history are scoped to the local endpoint.
- **Workspace** Added navigation labels, collapsible groups, project pinning, manual ordering, unread status, archiving and restoration. Branch from the chat menu. Link extra folders to a project with confirmation for every file write there.
- **Tasks and permissions** Goal mode has a continuation limit, records evidence, can pause and resume, and leaves acceptance to the user. Remember or revoke exact operations per chat. Inspect active and past worker assignments, tools, durations and results in the right panel. Stop individual workers.
- **Reuse and memory** Turn accepted work into skills, preview the outgoing request, review a draft diff, compare revisions and restore an earlier version. Get local skill suggestions while typing. Inspect, run or undo context compaction.
- **Interface and tools** Added ten offline interface languages, searchable F1 help and daily wallpaper rotation. The companion shows elapsed time and lets you switch tasks, steer a running turn or queue a reply. Import static editor colors from Open VSX. Microsoft Marketplace extensions run in VS Code.

## 1.5.0

独立对话与项目记忆分开管理。增加插件与技能审核、公开仓库的匿名更新检查与安装包校验。

Separated independent chats and project memory. Added extension and skill reviews, anonymous public release checks and package verification.

## 1.4.0

整合 Monaco 编辑器、项目对话、定时任务和签名更新。

Integrated Monaco, project chats, schedules and signed updates.

## 1.3.0

提供简体中文桌面工作台、Agent 协作与 Windows 安装向导。

Introduced the Simplified Chinese desktop workspace, agent collaboration and Windows setup wizard.
