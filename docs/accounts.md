# 关联 GitHub 和 Gmail

这是 TechCode 2.0 的试用功能。进入 **设置 → 关联账号**，选择平台。TechCode 不提供公用 OAuth 客户端。请只使用自己的客户端或已登录的 GitHub CLI，不要填写模型 API Key、邮箱密码、个人访问令牌或授权码。

## GitHub

- 如果系统目录里有已登录的 [GitHub CLI](https://cli.github.com/manual/gh_auth_login)，点 **绑定已登录的 GitHub CLI**。TechCode 核对当前用户名，不复制 CLI 令牌。切换 CLI 账号后需要重新绑定。
- 也可以[创建自己的 GitHub OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)，开启 **Enable Device Flow**。把 Client ID 填到 TechCode，点 **登录并绑定**。在系统浏览器的 GitHub 官网页面输入本次设备码，核对应用名和 `read:user` 权限后同意。此方式无需客户端密钥。[GitHub 设备授权流程](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow)

## Gmail

1. 在自己的 [Google Cloud 项目](https://console.cloud.google.com/) 中启用 Gmail API，配置 OAuth 同意屏幕。外部应用处于测试阶段时，把要绑定的 Google 账号加到测试用户名单。
2. [创建桌面应用客户端](https://developers.google.com/identity/protocols/oauth2/native-app)，填写 Client ID 和该客户端的 Client secret。系统浏览器打开 Google 登录页后，核对应用与权限再同意。保持设置页打开，TechCode 会在本机的临时端口接收一次回调。
3. 核对设置页显示的邮箱。测试阶段授权可能过期，需要重新登录。遇到组织限制或应用验证提示时，请检查项目配置和管理员规则，不要绕过安全提示。

Google 将 [`gmail.metadata` 列为受限权限](https://developers.google.com/workspace/gmail/api/auth/scopes)。该权限覆盖的元数据范围比 TechCode 提供的功能更广。TechCode 只读取本人邮箱地址用于账号核对，以及收件箱总数和未读数。向公众分发自己的 OAuth 客户端前，请核对 Google 的验证要求。

## 主 Agent 能做什么

| 内置 MCP 工具 | 可返回给本轮模型的内容 |
| --- | --- |
| `github_repos` | 本人近期更新的最多 12 个公有仓库名 |
| `github_issues` | 上述某个仓库的一页公开问题编号和标题 |
| `gmail_counts` | 收件箱邮件总数和未读数 |

在对话里直接说“查一下 Gmail 未读数”即可。每次读取都要确认，包括完全访问模式。选用云端模型时，批准的结果会发送给当前模型，并进入本机对话记录。子 Agent、定时任务和只读计划不能调用这些工具。GitHub 公有数据通过匿名请求读取，可能受限流影响。没有写仓库、读取私有仓库、读取邮件正文、下载附件或发信功能。

## 凭据与撤销

账号凭据单独保存在本机数据目录，用操作系统的安全存储加密。系统密钥库不可用时拒绝保存。Gmail 使用 PKCE 验证回调。内置 MCP 在进程内运行，无需下载插件，也不会把账号令牌交给外部 MCP。

**断开绑定** 会删除 TechCode 中该账号的加密记录并使待处理的授权失效。点 **管理平台授权** 可以在 [GitHub](https://github.com/settings/applications) 或 [Google](https://myaccount.google.com/connections) 撤销远端授权。已保存的聊天和系统 GitHub CLI 登录不会自动清除。

**帮助 → 反馈问题** 的公开提交另行确认。它只使用你主动选择的 GitHub CLI 账号或系统浏览器，不使用关联账号的 OAuth 令牌。

## English

In **Settings → Linked accounts**, link an already signed-in, system-installed GitHub CLI or enter your own GitHub OAuth App client ID with Device Flow enabled. For Gmail, enable the Gmail API, register your Google account as a test user and create a Desktop OAuth client. Enter its ID and client secret. Confirm the requested permissions in your browser. Keep Settings open until the callback finishes.

This preview supports only public repository names, open issue titles and Gmail inbox counts. Google classifies `gmail.metadata` as restricted. Each call needs approval, including in full access mode. Approved results go to the current model and local chat history. OAuth credentials are encrypted locally. Unlinking clears the local connection. Use the provider's authorization page to revoke remote grants separately. Reporting an issue requires separate consent.
