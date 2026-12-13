# TechCode 手机接力 · 原生 App 预览版

[官网](https://zeruik.top/) · [桌面 2.9.3](https://github.com/Zeruik/TechCode/releases/tag/v2.9.3) · [Android 2.9.3](https://github.com/Zeruik/TechCode/releases/tag/mobile-v2.9.3)

**使用桌面 2.9.3 的「自动连接」，首次配对不用填网址。** 大家共用中继入口，每次配对临时开一条独立通道。电脑和手机主动连接，不需要公网 IP、路由器端口或对外展示电脑桌面。打开面板不会自动共享项目。

## 版本与安装

| 客户端 | 使用方式 |
| --- | --- |
| Android | 下载 `TechCode-Mobile-2.9.3-android.apk`，核对发布页 SHA-256 后安装。支持 arm64-v8a 和 x86_64。保留官方签名的旧版，按系统提示覆盖更新。 |
| iOS | 已在模拟器构建运行。尚无对外分发的 iPhone 安装包。 |
| 桌面 2.9.2 及以上 | 默认自动连接。配对后，临时票据在线续期，不设八小时总时长。 |
| 桌面 2.9.1 | 需要预先登记的专属中继。没有地址时请先在「帮助与版权」检查桌面更新。 |
| 桌面 2.9.0 | 旧格式的二维码仅可在兼容的个人中继上使用。原桌面八小时限制仍然有效。建议先升级。 |

## 两分钟内扫码连接

1. **打开手机接力。** 点击电脑左下角的手机图标，也可从「设置 → 关联账号 → 手机接力」进入。保留「自动连接」。如果升级后仍显示「专属中继」，点开它就能切换。两端核对成功后记住选择。
2. **选项目。** 找到要共享的文件夹。首次尝试可以直接点「新建接力项目」，空项目也能发第一条任务，电脑当前对话不会被切走。
3. **选模型。** 整个授权项目中的会话和归档摘要可见。不勾选时仅查看。想让手机发任务，就选电脑已检测到的本地模型或已配置的 API。点「刷新」更新清单，「全选」会授权所有可选项，含可能产生费用的 API。保存过的 API 会保留在列表中，能否使用取决于对应服务、模型和额度。
4. **扫码。** 点「生成配对码」，两分钟内用 App 点「扫码连接电脑」，将二维码对准摄像头。只扫描自己电脑上的配对码，不要截图分享。
5. **确认。** 核对手机和电脑显示的六位数字。完全一致时在电脑上确认。不一致时立即撤销，换新码。登录不需要把 API 密钥输入手机。
6. **第一条任务。** 点「＋ 新建对话」，从输入框下方选择服务商、模型和支持的思考强度。例如输入「请在项目中创建 hello.txt，内容为 你好」。先查看手机上的目标路径和修改内容，再点「允许一次」。执行后点击文件预览并查看核验记录。

## 发送任务、审批与撤销

- 手机可以搜索对话标题、筛选归档与待办、查看持续目标的进展和暂停原因。切换手机上的对话不会切走电脑窗口。每页返回最多四轮摘录。输入区可选已授权的服务商、模型和思考强度，点「跟随电脑」恢复电脑选项。正在运行的任务不能切换模型。
- 同一服务商沿用原对话。跨服务商会在同项目新建对话，不转发原聊天。手机无法更改接口或密钥。云端消息、插入要求和排队任务均需确认，相关内容会发给你选择的模型提供商，可能产生费用。
- 手机只可为本次连接发起的任务插入要求、排队、停止和审批。一次批准只针对展示的普通文本修改。电脑的完全访问权限不会授予手机。手机无权操作终端、屏幕、浏览器、安装插件、发布软件或访问其他项目。
- 手机只能预览已核验、内容未发生变化且不超过 128 KiB 的普通文本成果，最多显示 12,000 个字符。不支持的格式请在电脑核对。停止或撤销不会删除已写入的文件。
- 2.9.3 中，暂停的本地目标在符合条件时可从手机「继续核对」。看清按钮上方展示的本机模型。核对只读，不发送输入框的草稿，不增加累计继续次数。文件读取失败或遇到阻碍时，请回电脑检查。实际继续执行仍需在电脑上确认。
- 同一次配对中，未发送的草稿、模型和思考档位按对话保留。原选项不可用时需要重新选择。主动断开或 App 进程结束后清除。
- 短暂断网时电脑继续运行。重连时手机按请求编号查询原操作的回执。无法确定结果时，请先核对任务和文件，手机不会自动重放写入。从 2.9.2 起，电脑每次提供约一小时有效的重连票据，在连接期间提前更新。长时间离线或手机进程被系统回收后，请重新配对。
- 手机点「断开」会清除临时会话和手机草稿。连接丢失时请在电脑点「断开并撤销」确认结束。锁屏、睡眠、完全退出或撤销授权均会停止该连接发起的任务。最小化到托盘仍会运行。

## 分别检查手机和电脑更新

手机在 **扫码首页 → 检查更新** 读取 [官网手机版本信息](https://zeruik.top/mobile.json)。发现新版后点「查看更新」进入对应的 GitHub 手机发布页，核对版本与 APK，再按系统提示安装。检查更新本身不会自动覆盖应用。已连接时请先核对任务、处理未发送的手机草稿，完成任务后再断开。

桌面端使用「帮助与版权 → 检查更新」。手机预发布标签以 `mobile-v` 开头，桌面正式版标签以 `v` 开头。手机端的版本号不代表电脑已升级。

## 排查连接

- 「生成配对码」不可用时，先选一个共享项目。若仍无法生成，核对电脑时间、网络和系统提示。码过期后在电脑重新生成。不要把二维码、配对数字或资料目录发给任何人。
- 一台电脑当前只能保留一次有效接力。需要换手机时先「断开并撤销」。另一位用户使用公共入口不会占用你的通道。专属部署只需登记电脑公钥，别使用陌生人提供的地址。
- 中继只提供加密传输。直接在浏览器打开根地址出现 404 属于正常行为。官网不提供网页遥控。旧个人中继需由其管理者升级到原生 App 版本。
- 没有可用模型时，请在电脑「模型连接」中检查对应服务，再重新授权。列表反映电脑当前发现并允许使用的模型，选择云 API 时应留意计费提示。
- 手机失联时，电脑可能继续已提交的工作。重连后请核对执行凭证和磁盘文件。如未收到写入结果，先检查再决定是否重试。
- 电脑完全退出后旧连接无效。重开后在电脑重新配对。撤销不能撤回已经完成的文件写入。
- 回退前请退出客户端并备份本地资料。勿向反馈渠道发送私密资料、数据目录或二维码。Android 降级可能需要卸载新版，未发送的草稿会丢失。

## 数据与加密

- 自动连接每次新建临时签名身份与通道标识，另生成通信密钥。专属部署沿用电脑登记的签名身份。中继验证 Ed25519 票据，票据绑定地址、房间、角色和截止时间。每个房间同时接受一台电脑和一台手机。连接续期后旧的重连票据失效。
- 两端每次配对生成临时密钥，通过 WSS 连接并用 TweetNaCl box 端到端认证加密。每个包校验对端、房间、方向和递增序号。配对协议尚未经过独立安全审计。
- 中继不持久化聊天、文件、修改差异或模型密钥。平台仍可见 IP、连接时间、房间标识和流量大小。手机检查更新会单独访问官网。用户自己放进对话的敏感内容无法保证全部识别。仅选择愿意共享的项目。
- 模型密钥只在电脑读取。选择云模型并确认发送后，电脑将消息、必要历史及项目资料发送给该服务商。兼容接口还可能转发请求。
- 本机 SQLite 保存设备编号、事件序列和请求回执，对话文件保留原始记录。断电后未确认的写入会标记为结果未知，不自动重放。手机临时连接不提供永久账号、跨电脑调度、离线发送或后台推送。

## English quick start

1. Install desktop 2.9.3 and the [native Android preview](https://github.com/Zeruik/TechCode/releases/tag/mobile-v2.9.3). Verify the APK checksum. There is no public iPhone package yet.
2. Click the phone icon in the desktop sidebar. Select **Automatic** and choose or create a project. Everyone can use the same relay entry point. Every pair has a separate encrypted channel. No registration or inbound port is needed. If you previously enrolled a dedicated relay, expand its selector to switch.
3. Leave all connections unchecked for read-only access. Refresh or select individual connections, or use **Select all** to include every available connection. API keys stay on the desktop. Scan with the native app within two minutes and compare both six-digit codes before confirming on the desktop.
4. Create a chat even in an empty project, choose a model and reasoning level, then send a task. Cloud usage may cost money. Switching providers starts a separate chat. Check the target and approve each ordinary text edit once. Verify the file receipt.
5. After a network interruption, check the original task before resending. Locking, quitting, sleeping or revoking access ends the link. Start a fresh pairing to resume. Use the app’s own update button for Android and the desktop About dialog for desktop updates.

For eligible paused local goals, the phone can request a single read-only check. The model shown above the check button runs on the computer. This leaves your unsent draft, its model selection, and the continuation counter intact. Resume execution on the computer. Draft choices live in memory per conversation until pairing ends or the app process closes.

## 协议与测试

桌面采用 v1 的项目、任务、事件及回执接口。每次修改绑定指定项目、对话、轮次、版本及请求编号。开放的桌面端代码位于 `src/task-port.mjs`、`src/companion-host.mjs` 和 `companion/channel.mjs`。运行 `npm ci` 后通过 `npm test` 验证离线边界。中继集成用例需要单独提供服务端测试环境，缺失时会明确跳过。桌面构建不依赖该环境。

## 历史验收

以下保留 2.9.0 当时的实测记录。网页入口已停止服务。文中旧发布包、旧域名状态与旧测试步骤仅供历史核对。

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
