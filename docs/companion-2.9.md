# TechCode 2.9 手机接力 · 个人测试

## iPhone 与安卓快速开始

手机接力现可安装为主屏幕网页应用（PWA）。需要 2.9 Beta 电脑端和这台电脑自己的 HTTPS 中继。正式版下载与接力测试版分开，手机安装不需要应用商店账号。

1. 先在手机打开这台电脑的中继首页。入口地址没有井号或配对信息。请保管好电脑生成的临时配对码，不要把带配对信息的链接发给他人。
2. 在 [iPhone Safari](https://support.apple.com/zh-cn/guide/iphone/iphea86e5236/ios) 点分享、添加到主屏幕，如果有「作为网页 App 打开」请开启。在 [安卓 Chrome](https://support.google.com/chrome/answer/9658361?hl=zh-Hans&co=GENIE.Platform%3DAndroid) 点网页的「添加到主屏幕」，或从浏览器菜单安装。
3. 从新图标打开接力页。电脑打开有对话的项目，进入「设置 → 关联账号 → 手机接力」。勾选允许使用的本机模型或 API 服务商，不勾选时只读。
4. 电脑点「生成配对码」。手机在两分钟内点「拍照或选取配对码图片」，也可粘贴这台电脑的完整配对链接。二维码图像只在本机处理。核对两端六位数，一致才在电脑上确认。无需安装时也可直接使用系统相机扫码。
5. 打开一条对话，点输入区的模型名称选择服务商、模型和思考档位。普通文档修改需核对路径和内容后单次批准。选择「查看」读回文件。电脑端「断开并撤销」随时有效。

如果装到主屏幕后打开的是未连接页面，请重新生成配对码。切后台被系统回收或刷新可能丢失临时身份。网络短暂中断可重连，未收到回执时请先核对任务。离线页面不会保存聊天、缓存文件或自动重发。

## 使用范围

电脑有自己的本地资料，手机通过 Cloudflare Worker 访问已选项目。无需在路由器开放端口。没有配对时，电脑不会为了接力发起网络请求。本功能不改变应用原有的更新检查和模型联网设置。

1. 在电脑选择独立项目并打开一条已有对话。进入「设置 → 关联账号 → 手机接力」。首次部署点击「查看部署用电脑公钥」。该公钥只用于本人的 Worker。不要分享二维码或复制应用数据目录。
2. 按下文把自己的 Worker 部署到 workers.dev。只使用本人控制、核对过代码的地址。输入 https 地址，默认只读。授权范围包含本项目的历史和归档对话。请先用测试项目试验。
3. 如需推进任务，勾选检测到的本机连接或逐个勾选已验证的 API 连接。未显示的连接可先在「模型连接」验证并刷新。点击「生成配对码」，用手机系统相机在两分钟内扫码。两端六位数一致才在电脑确认。
4. 手机选择对话。读历史时每页显示四轮摘录，切换不会改变桌面正在查看的对话。只有从本次手机连接发起的任务能在手机排队、插入、停止和审批。一次审批仅适用于展示的普通文档修改。电脑端完全访问不会让接力继承系统权限。
5. 在模型执行完文字写入后，点「查看」读回文件。对话中说已完成不代表有可核对文件。仅预览已核验、未再次改变、大小在 128 KiB 以内的普通文档，正文预览最长 12,000 字符。修改后的文件应在电脑重新核对。目标继续仅限可核实的只读检查点，不能重放之前的副作用。
6. 手机短暂掉线时电脑继续。保持网页打开，恢复网络后核对状态。网络问题导致回执未知时，先查对话与文件，勿直接重发。关闭网页不等于撤销。需要立即结束时在电脑点「断开并撤销」。锁屏、睡眠、退出及八小时到期都会结束当前授权。重新加载网页或密钥丢失后请重新配对。

## 从手机选择电脑模型

- 输入区显示本次请求的模型与思考强度。首次沿用电脑为该对话保存的设置，手机可以单独调整，点「跟随电脑」恢复。此连接内同一对话沿用上次手机选择，电脑调整该对话后重新核对。不会切走桌面窗口或清空桌面草稿。
- 同一服务商继续原对话。改用其他服务商后在同项目新建对话，不转交旧聊天。云端发送、插入、排队前分别核对计费目标。任务进行中不能换模型。排队沿用当轮配置。手机恢复目标仅支持本机只读检查点。
- 密钥仅由电脑端读取，手机不能填写接口、改地址、添加密钥或调整权限。云模型仍会接收任务消息、该对话所需的历史和必要项目资料。兼容接口可能转发请求，请只使用自己信任的服务。更换凭据或中转地址后需重新授权。每个连接优先列出对话和电脑已选的模型，单次最多列 36 个。
- 如果没有可用模型，检查电脑的模型列表和配对时勾选的连接。只读连接需重新配对才能发送。若手机端仍只显示旧版入口，先在电脑撤销旧连接，刷新手机网页后重新配对。

## 部署与回退

使用独立的个人 Workers 账户，先核对套餐、现有 Worker 名称和所在地区的网络。使用项目锁文件，从仓库根目录执行以下 PowerShell 命令。公钥是「查看部署用电脑公钥」显示的 64 位十六进制内容。不要输入 API 密钥或签名私钥。

```powershell
npm ci
npm ci --prefix companion
node companion/build.mjs
$env:TECHCODE_HOST_PUBLIC_ID = Read-Host '设备公钥'
Set-Location companion
& .\node_modules\.bin\cf.cmd deploy --dry-run
```

预检成功后检查生成的配置里有 Link 类和 sqlite 存储，目标名称由 techcode-link- 与公钥前十二位组成。通过官方 Cloudflare 登录，在正确账户内确认该名称未被占用，避免覆盖。仅在个人测试环境执行以下部署命令。

```powershell
& .\node_modules\.bin\cf.cmd deploy
```

如提示要新开付费服务，停止并检查账户。公网验收需独立使用手机移动网络和电脑网络。撤销连接后可在 Cloudflare 控制台禁用该 Worker 的公开地址或回滚专属 Worker 至上一个已验证部署。不要移除桌面的 Data 目录。用户手动断开后，原始对话与文件仍留在电脑。

## 设计与边界

- 独立电脑身份由操作系统安全存储保护。Worker 只配置电脑公钥。房间、角色、地址和到期时间绑定到 Ed25519 签名，校验后才进入 Durable Object。每个房间同时接收一台电脑和一台手机。
- 电脑和手机每次配对生成临时密钥，消息通过 TweetNaCl box 认证加密。接收端校验对端、房间、方向和递增序号。二维码把临时信息放在 URL 片段中，页面载入后移除片段。防止随意转发，部署者仍控制手机加载的代码，受恶意修改的客户端无法保证机密性。此协议尚未经过第三方审计。
- 中继不写聊天、差异、文件和模型凭据，不开启应用正文日志。平台仍能看到 IP、连接时间、房间标识和流量。不能保证所有用户粘贴到历史中的秘密都可自动识别。选择项目意味着允许本次配对手机看到其历史摘录。
- 本机 SQLite 保存设备编号、事件序列和请求回执，不复制消息正文。对话文件是权威记录。断电遗留的待定回执会变成未知，不自动重放。事件超限或不连续时重读当前快照。撤销后，已完成的写入不会撤回。
- 手机端仅限已授权项目。没有通用 Electron IPC 转发，无远程终端、桌面控制、浏览器、插件安装、账号管理、未授权的云模型调用、跨项目写入或软件发布权限。
- 此阶段仅支持单机与单手机的临时连接。手机端中文，电脑端接力设置有十种语言。没有正式账号体系、跨机调度、永久信任、后台推送或离线自动发送。

## 可复现验收

在 Windows 上准备 Node 22.23 或兼容版本、Edge 和本机 Ollama 的 qwen3.5:4b。先按上文安装依赖、构建 Worker，然后在根目录运行 npm run build、npm test 和 node companion/desktop-test.mjs。脚本使用独立临时配置、两个本地对话、真实二维码图片和实际本地推理。可追加独立候选 exe 路径。设置 COMPLETE_BUNDLE=1 可验证部署预检输出；OFFLINE_MS=300000 可运行五分钟断线测试。请勿使用真实个人对话或外部客户数据。

使用 `node --test tests/mobile-models.test.mjs` 验证会话隔离、撤权、重复发送和计费确认。使用 `node companion/mobile-model-test.mjs` 在本机模拟多种手机宽度、连接切换和云端确认。两项均使用合成数据，不产生云模型请求。桌面联调使用本机 Qwen，模拟手机的网页引擎测试不代表真机验收。

## English quick start

Open a dedicated test project, go to Settings → Linked accounts → Phone link and display the computer public key. Deploy the Worker using only that public key. Enter its trusted HTTPS origin, scan the QR code and compare both six-digit codes. The default is read-only. Allow local inference or individual verified API providers before pairing. Choose the provider, model and supported reasoning level from the mobile composer. Switching providers creates a separate project thread without forwarding the previous conversation. Each cloud submission requires confirmation and may incur provider charges. Credentials remain on the computer. Check changes before approving a single document edit. Verify results using the file preview. If delivery is uncertain, inspect the conversation before resubmitting. Revoke from the desktop when done. Only a personal, temporary session is supported. The relay serves the mobile code, so only deploy code you trust.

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

在根目录按前述方法预检后运行以下脚本。WebKit 需提前安装 Playwright WebKit 浏览器。未指定浏览器时使用 Edge。脚本会在隔离项目启动本地模型，不应连接个人会话。

    $env:COMPLETE_BUNDLE='1'
    node companion/phone-install-test.mjs
    $env:PHONE_ENGINE='webkit'
    $env:PAIR_VIA='image'
    node companion/desktop-test.mjs
    $env:PHONE_ENGINE='chromium'
    $env:PAIR_VIA='paste'
    node companion/desktop-test.mjs

### English

Install the private relay homepage from Safari on iPhone or Chrome on Android. Launch it from the home screen before pairing. Select the new QR image or paste the full same-origin pairing link within two minutes. Confirm only matching codes on the desktop. Reloading the app may require pairing again. If a receipt is missing, inspect the task before retrying. The public product site is separate from the private relay.
