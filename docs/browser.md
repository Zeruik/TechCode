# TechCode 浏览器

[English](#english) · [使用指南](../README.md)

## 可画、Google 和其他网站

1. 点右上角地球图标。想让 AI 继续操作内置浏览器，请用**临时标签页**。要把网站会话保存在本机且不让 AI 访问，请在浏览器设置里新建**个人标签页**。
2. 网站需要账号时，AI 可以请求你接手。若没有弹出界面，点浏览器工具栏的盾牌「登录协助」。普通登录弹窗使用原标签页的网站会话，核对标题栏的网址后再输入凭据或授权。若弹窗被遮挡，点「显示弹窗」。
3. 登录后核实原网站已经进入正确账号，再点「交回 AI」。用户接手时，浏览器会停止自动操作并撤销该网站的临时授权。交回后重新检查网页，旧控件编号不能继续使用。取消、切换标签页或十分钟未交回会结束本次等待。关闭登录弹窗本身不会授权 AI 继续。

### Google 登录

[Google 的 OAuth 政策](https://developers.google.com/identity/protocols/oauth2/policies)限制在应用控制的内嵌浏览器中授权。因此点「用系统浏览器登录」会重新打开原网站。请在那边选择 Google 并自行登录。TechCode 不转发授权链接或密码，不复制两种浏览器之间的 Cookie。系统浏览器登录后，内置浏览器仍是原来的登录状态。

- [Canva 国际版](https://www.canva.com/login/)提供多种登录方式。希望留在内置浏览器时，可以尝试用原账号邮箱登录。以网站显示的方式及组织的单点登录规则为准。[Canva 登录说明](https://www.canva.com/help/sign-up-log-in/)
- [可画中国版](https://www.canva.cn/login/)可以在「其他登录方式」里查找邮箱。若要切换到国际版，点「Canva 国际版」再核对账号和作品。不同站点的账号、团队和作品可能不同。
- 在 Windows 上，如果希望 AI 继续操作系统浏览器，先完成登录并关闭敏感页面，停留在要编辑的网页。回到 TechCode 点「连接应用窗口」，选择该窗口，再使用支持图片的模型发送下一轮指令。截图会发给所选模型，可能包含整个窗口的内容。用 Ctrl + Alt + F8 停止共享。系统浏览器不会自动被共享。

浏览器支持常见的跨窗口回传、空白页跳转和表单提交。网站自身仍可要求额外验证或禁止内嵌登录。AI 无法代填验证码或替你授权，也不能保证每个网站都能登录。

## 收藏和历史

点地址栏星标或在网页内按 Ctrl + D 收藏当前页。再点一次可取消。工具栏的书签和时钟分别打开「网页收藏」和「浏览历史」。按 Ctrl + H 可直接打开历史。支持搜索标题或网址、单项移除和重新打开。锁代表个人页，地球代表临时页。重新打开时保留会话类型。

| 记录 | 保存方式 |
| --- | --- |
| 收藏 | 主动添加后加密保存在本机，最多 500 项 |
| 个人历史 | 本机加密，最多 500 个网址，保留最近 90 天。重复访问同一网址时更新最近时间 |
| 临时历史 | 最多 500 个网址，只在内存中。关闭全部临时页或退出程序后清空 |

关掉「记录历史」暂停新增记录。点「清空历史」会再次确认，清空后保留收藏、密码和登录状态。「清除个人会话」会关闭个人页、清理该会话的网站数据及个人历史。密码和收藏单独管理。

TechCode 的 AI 浏览工具不能查询收藏和历史列表。应用过滤常见登录页、授权码、签名链接和回调地址，但普通页面的标题或网址仍可能含有私人信息。系统无法提供安全存储时，变更仅留在内存，不覆盖已有的加密文件。安装目录下的用户数据目录中，浏览记录文件为 `web-library.json`。

## English

Use a temporary tab for AI browsing. Personal tabs keep their site data locally and cannot be operated by the AI browser tool. Click the shield for sign-in help. Verify the pop-up's title bar and complete sign-in yourself. Check the original page before returning control. The agent needs fresh page references and permission. Closing the pop-up does not resume the agent.

[Google’s OAuth policy](https://developers.google.com/identity/protocols/oauth2/policies) restricts embedded authorization. Open the original site in your default browser and sign in there. Cookies and sign-in state do not transfer. On Windows you can explicitly share that browser window with a vision-capable model for the next turn. Hide sensitive information first. Ctrl + Alt + F8 stops sharing. [Canva China](https://www.canva.cn/login/) and [Canva International](https://www.canva.com/login/) may offer different sign-in methods and accounts.

Click the star or press Ctrl + D to bookmark a page. Use Ctrl + H to search, revisit, pause or clear history. Personal history retains up to 500 addresses for 90 days. Closing the last temporary tab discards temporary visits. Bookmarks retain their session type. Bookmarks and personal history are encrypted locally. If secure storage fails, changes remain in memory for the session. Clearing history does not erase passwords or bookmarks.
