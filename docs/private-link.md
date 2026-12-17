# TechCode 3.1 · 在自己的网络里接力

自动连接保持原来的流程。已有受信任的私有网络和 HTTPS 入口时，可选择在自己的电脑上临时转发这一对设备的接力消息。此功能默认关闭，不提供公网地址，也不自动更改防火墙或安装网络软件。

## 连接前

1. 确认手机和电脑都能在同一私有网络解析并访问你的网关。使用设备信任的 TLS 证书，域名形如 `tc-link.example.org` 或 `pc.example.ts.net`。请填自己的真实地址。只接受小写主机名、HTTPS、默认 443 端口。不要添加用户名、路径、端口或查询参数。
2. 在这台电脑的受信任反向代理中，只向获准的私有设备开放 `/link`。让它原样转发 WebSocket 升级请求到 `http://127.0.0.1:43278/link`。保留原始 Host 或设置为后端的本地地址和端口。保留 Upgrade、Connection、Sec-WebSocket-Protocol 及客户端提供的 Origin。若设置 X-Forwarded-Proto，应为 https。不要记录通道票据、二维码、握手标头或消息内容。
3. 在电脑的「手机接力」中展开「自动连接」，切换到「专属中继」。输入 HTTPS 地址，勾选「本次启用本机接力」。选择单个测试项目。初次建议仅查看，确认边界后再勾选需要的模型。
4. 生成邀请，在手机扫描。两端数字相同且确为自己的设备，再在电脑同意，并把电脑随后显示的四位码输入手机。自管接力不提供按名称查找，断开后需要重新扫码。

## 确认与退出

- 用合成对话测试收发。切换到其他项目确认内容不会串入。此选项改变接力路径，模型提供商、按需联网、更新检查和第三方工具仍使用各自的连接。
- 若无法配对，请先核对证书、域名、443 入口、WebSocket 保留的头字段和本机端口占用情况。不要关闭证书校验，也不要把 43278 直接映射到公网。
- 电脑点「断开并撤销」，再关掉自己创建的网关转发。TechCode 会关停本轮监听。已经导出的文件需自行管理。
- 已在隔离回环环境验证收发与会话边界。真实私有网络、代理配置及设备可达性随环境而异。

参考 [Tailscale Serve 文档](https://tailscale.com/docs/reference/tailscale-cli/serve) 和 [OWASP WebSocket 安全指南](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)。

## Private relay quick start

Use a private network and a trusted TLS gateway on the same computer. Both devices must reach the chosen HTTPS name. Restrict the gateway to approved devices, and forward only WebSocket upgrades on `/link` to `127.0.0.1:43278/link`. Preserve the upgrade, origin and subprotocol headers. Disable logging of headers, tickets and message bodies.

Choose the custom relay on the desktop, enter your HTTPS origin and opt in to the local listener for this session. Start with a single test project and read access. Scan the invitation, compare the digits and enter the additional four-digit code on the phone. Revoke the session on the desktop and remove the proxy route when finished. Public information requests, updates and cloud models keep their separate network paths.
