# 手机接力 · 两端的连接信息

适用于 3.0 和 3.1 系列。3.1 可根据设备编号切换已配对电脑，也可选用[专属中继](private-link.md)。两端升级到 3.0.1 后，[手机纯对话会按需查询公开资料](phone-queue.md)。要下载当前可安装的版本，请以[官网](https://zeruik.top/)和 [GitHub 发行记录](https://github.com/Zeruik/TechCode/releases)为准。桌面和 Android 分开更新。

## 先核对两端

1. 在电脑侧栏打开「手机接力」。在手机「更多」中连接这台电脑。扫描二维码或先输入配对名。用名字连接时需要先在电脑接受这次请求，再把电脑给出的八位码填到手机上。
2. 核对两端显示的六位数字，在电脑确认，再把电脑新显示的四位码输入手机。这一步在五分钟内有效，五次错误后需重新配对。二维码请在两分钟内使用，不要把二维码、数字或邀请链接发到群聊、工单或网页。
3. 配对后，电脑的手机接力面板会显示手机版本。手机点「更多 → 当前模型和权限」查看电脑版本、连接方式和接力协议。版本号用于排查问题。允许使用哪些模型、能读写哪些文件，以这次配对和当前电脑的有效权限为准。
4. 旧客户端未提供版本时，仍需完成数字核对与确认。接力协议不兼容时两端会停止这次连接，请更新应用并重新配对。看不到 3.0 的审阅或视频功能时，先核对两边是否都已更新。不要因为服务暂时不可达就重新发送已有任务，先查原会话和执行记录。

## 路由和数据边界

| 功能 | 发起端与方向 | 连接 | 说明 |
| --- | --- | --- | --- |
| 自动连接 | 电脑和手机分别向官方中继出站 | WSS 443，`/link` | 同一设备配对使用独立加密通道。支持当前会话或在选择的有效期内重连。 |
| 配对名 | 电脑和手机分别向官方中继出站 | WSS 443，`/pair/{name}` | 只用来交换配对邀请。配对名可见，不能用作口令。 |
| 专属中继 | 电脑和手机向同一已配置的 Workers 中继出站 | WSS 443，`/link` | 仅扫码。地址只填 `https://<worker>.<account>.workers.dev`，不加端口、路径、查询或片段。 |
| 官网 | 用户主动访问 | HTTPS 443 | 提供产品介绍、下载和指南。网页没有电脑控制入口。 |

上述路径不要求电脑开放公网入站端口。当前版本没有提供可直接连接局域网 IP 的入口。仅在隔离测试中使用回环服务。网页、代理或同一网络不会自动获得电脑授权。

接力协议 1 的版本信息只放在双方加密的握手内，发布版本号与接力协议版本互相独立。中继仍可见连接时间、流量、设备网络地址、路由和必要的配对元数据。请勿把诊断截图中的配对信息公开。配对不会将模型 API 密钥下发到手机。手机断线时电脑上已经开始的任务可能继续，撤销也无法收回已导出的文件。

## English quick check

Open **手机接力** on the computer. Scan with the native phone app, or use the pairing name and the eight-digit invitation. Match the six digits, confirm on the computer and enter the new four digits on the phone within five minutes. Never share these codes or a QR screenshot.

Check the phone version on the computer. On the phone, open **更多 → 当前模型和权限** to see the desktop release and connection details. An older client can omit its release number. An explicit protocol mismatch ends the link. Update both apps and pair again. Check the original conversation before retrying an interrupted action.

Both apps make outbound WSS connections on port 443. The encrypted session uses `/link`. Named invitations use `/pair/{name}` on the official relay only. A dedicated Workers deployment accepts a bare HTTPS origin and QR pairing. The desktop does not open an inbound control port. No direct LAN endpoint is offered here. Relay metadata can include addresses, routing, timing, pairing names and traffic volume. Version labels never grant access.
