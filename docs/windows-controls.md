# Windows 应用窗口操作

在输入框点「＋ → 连接应用窗口」。先打开目标应用并还原窗口，按希望的编号顺序勾选。只选择可以让本轮主助手查看的窗口。控件名称和状态会进入对话记录，普通模型任务会把这些信息发给当前模型。请先隐藏私人内容。

## 先试仅指引

默认选中 **仅指引**。选一个窗口，点「连接并指引」，发送 **指一下「刷新」**。TechCode 在本机查找名称完全一致的可用控件，临时标出位置。即使你说「点击」，也由你自己点。指引模式不截图、不输入、不自动切换窗口。目标被遮住或名称重复时，先调整窗口再重新指认。

指引期间按 **Ctrl + Alt + F8** 或点击状态条上的停止按钮可以断开，Esc 留给当前应用。需要助手代点时，断开后重新连接并选 **允许操作**，再核对窗口和权限。只有允许操作时，视觉模型才能请求该窗口的截图。

## 直接操作一个控件

只连接一个窗口，单独发出一条带引号的指令，例如 **点击「刷新」**、**勾选「自动换行」** 或 **取消勾选「自动换行」**。请使用实际显示的完整名称。这些简短指令可在本机匹配控件，仍按当前权限确认。没有找到、同名或列表不完整时，快捷操作会停止。勾选之前先检查当前状态，已经符合要求就不再点击。

## 交给模型做多步任务

可以连接 1 到 8 个窗口，按选择顺序告诉助手在哪个窗口操作。比如“先查看窗口 1 的勾选状态，再到窗口 2 点击‘刷新’，最后回窗口 1 重新核对。”不要把列表里的窗口编号当成屏幕编号。一个窗口里的控件编号只能用于当次观察，切换目标后要重新读取。

- 共享期间看状态条。显示 **Esc** 时按 Esc 就能撤销。若 Esc 被占用，请按 **Ctrl + Alt + F8** 或点输入栏的停止共享按钮。撤销会使等待中的操作和旧批准失效。已送达应用的操作无法撤回。
- 保持目标可见，尽量并排放置。确认卡在前台时，仅部分独立的可见原生按钮支持直接点击。其他控件可能需要切回目标应用。界面变化后不要沿用旧位置，先查看最新状态。
- 按钮收到点击和文件真正保存是两件事。重要操作请核对页面状态或打开产物。没有确认结果时请先检查，不要连续重试。
- 这项能力适用于 Windows 普通权限的桌面应用。第三方自绘组件可能不提供控件信息。纯文本模型不能按像素操作；视觉模型可请求查看截图。请自己完成登录、验证和敏感确认。

## 滚动、拖动与调整窗口

- 要调整窗口，请说明外框尺寸或移动距离，例如“把窗口 1 向右移 100 像素，调成 900 × 640，再核对尺寸”。也可以要求最大化、还原。应用本身须允许相应操作，目标外框要放得进显示器工作区。
- 视觉模型可以根据最新截图尝试左键、右键、双击、按步滚动和控件内拖动。新出的菜单和弹窗可能是独立窗口，不会自动取得授权。
- 常用组合键只对受支持的控件或菜单生效。复制可能替换剪贴板，保存可能覆盖文件，这两项会另外确认。系统快捷键和跨窗口拖放不支持。

## English quick start

On Windows, open **+ → Connect app window**. Select only the windows you want to share with the lead assistant for the next turn. Selection order assigns window numbers. Control labels and states may be sent to the selected model.

Start with **Guide only**. Pick one window, select **Connect for guidance** and send **show "Refresh"**. TechCode highlights a uniquely identified, visible control for you to click. It cannot take screenshots or send input in this mode. Stop from the status strip or press **Ctrl + Alt + F8**. Esc remains available to your app. To allow clicks or vision requests, reconnect and select **Allow control**.

In **Allow control**, select one window and send one exact command such as **click "Refresh"**, **check "Wrap text"** or **uncheck "Wrap text"**. Matching happens locally and keeps the existing approvals. For multi-step work, name each window by number. Keep targets visible and verify the result in the application. **Esc** (when shown), the Stop button or **Ctrl + Alt + F8** revokes the connection and stops further input. It cannot undo actions already delivered.

## 整屏定位与打开新窗口

- 在「连接应用窗口」中先用「新开应用窗口」启动标准位置安装的 Edge、Chrome、记事本或计算器。浏览器请求一个新的空白窗口。等候最长 20 秒，新窗口会高亮，核对后再勾选。未发现或没有响应时可刷新，取消等待不会强行关闭应用。
- 默认只共享勾选的窗口。在「允许操作」下，支持截图的模型可额外选择一个显示器，先把窗口完整放在这一屏。**整屏概览可能包含其他应用、通知和个人资料**，请先清理屏幕。概览只能帮助定位，鼠标和键盘仍需对应已连接的具体窗口。要移动或缩放请用窗口模式。切换显示器布局需重新连接。
- 完全访问下默认批准本轮已选范围内的常规操作，可以在连接前取消勾选。切换为低权限会撤销共享。复制与保存快捷键仍会提示，新的窗口或显示器必须重新选择。

The picker can launch a blank Edge or Chrome window, Notepad or Calculator. Confirm the new window before sharing. For a vision model, an optional single-monitor overview includes everything visible there. Clear private content first. Input remains bound to selected windows. Full access can approve routine operations within this turn. You can opt out. Copy and Save shortcuts still need confirmation.
