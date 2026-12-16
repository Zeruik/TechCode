# 第一次使用 TechCode

[English walkthrough](#english-walkthrough) · [安装包怎么选](../README.md#安装和启动) · [手机配对](companion-2.9.md#用配对名连接电脑) · [遇到问题](#遇到问题)

先在电脑上做一个小练习。用三条观测记录试试只读分析，再把结果保存到空项目。完成后，你能在文件夹里打开 `观察摘要.txt`，核对内容和原始数据。

![TechCode 桌面版 2.10.1 的更新说明](desktop-2101.png)

## 安装与连接

1. 从 [桌面稳定版](https://github.com/Zeruik/TechCode/releases/latest) 选择对应系统和架构的安装包，核对同一版本的 `SHA256SUMS.txt`。Windows x64 选以 `-x64-Setup.exe` 结尾的安装包。已有旧版可点「帮助与版权 → 检查更新」。升级前备份工作资料和自选项目。
2. 打开「模型连接」。选择一种方式即可。
   - **本机 Ollama**　先启动已有的 Ollama 服务，确认至少有一个已下载的模型。选「本地模型」，选择 Ollama，点「刷新列表」。选中支持工具调用的模型，再点「使用此模型」。
   - **已有云端 API**　在对应服务商的连接设置中填写自己的密钥，点「保存并验证」，再选模型。云端可能收费。请勿把密钥粘贴到聊天、文件或手机草稿。[模型连接说明](models.md)
3. 新建或打开一个空的测试文件夹，例如「湖岸观察」。打开该项目里的新对话，选「只读分析」。确认对话指向测试目录。

## 第一个文件

**先核对数据。** 复制下面的文字，发送后检查模型能否找对时间。

> 09 时观测到 3 只水鸟，11 时 7 只，14 时 5 只。哪次观测数量最多？请只回答时间和数量，不写文件。

预期为 **11 时，7 只**。同一只鸟可能出现多次，不能据此得出全天共有 15 只不同的鸟。

**再保存结果。** 在同一对话把权限切到「逐项确认」，发送下面的请求。

> 在当前项目新建 观察摘要.txt，只写一行“11 时观测到 7 只水鸟，为三次观测中的最高值。”。不要覆盖已有文件，也不要运行命令。

1. 在确认卡上核对文件名、目录和正文。若出现命令、其他文件或覆盖操作，请拒绝并说明要改的地方。
2. 内容正确时点「允许一次」。从项目目录打开 `观察摘要.txt`，确认只有要求的那一行。文件还没出现时，先查看执行记录里是否有等待确认、被拒绝或失败的操作。
3. 想练习拒绝一次写入时，可改用另一个文件名，再次发送并点「拒绝」。回到文件夹，核对没有生成第二个文件。

## 文档练习

| 任务 | 操作 | 如何核对 |
| --- | --- | --- |
| 只查 PDF 的第 2 页 | 添加一份有可选文字的多页测试 PDF，点「选择页码」，输入 `2`，检查预览后点「应用页码」。问「请逐字引用所选页的小标题」。 | 附件卡应显示第 2 页。打开原件对照标题。若预览无文字，请先检查扫描件。 |
| 分章写一份中文 Word | 在使用本机 Ollama 的普通工作对话输入 `/word`，选择「分章写 Word」。单独发送下方清单，不附带文件或其他指令。 | 逐批核对草稿。最后单独批准合并，打开新文件，核对两个章标题和第 1 到 6 段。 |

```text
/分章写Word 湖岸观察练习.docx
观察准备 | 1-3 | 12
整理笔记 | 4-6 | 12
```

每行最后的 `12` 表示每段至少 12 个汉字。模型需支持结构化生成。中断后在原项目、原对话选回同一模型，用原清单点「重试」。先看恢复了几段，再批准后续写入。草稿改变或缺失时先核对备份，避免覆盖人工修改。

如果只想摘一句话，在桌面右侧的 PDF 预览翻到目标页，点「本页文字」，选中文字后点「摘录」。也可以点「摘录本页」。带页码的文字会追加到输入框，发送前请和原页对照。扫描页没有文字时可返回「查看原页」。

PDF 选页限制应用内这份附件的读取范围。终端和其他程序仍按各自权限访问原件。详见 [PDF 选页](210-pdf-and-phone-verification.md) 和 [Word 清单、插图与续写](210-word-verification.md)。

## 用手机接手

**电脑与手机分别更新。** 在[官网下载页](https://zeruik.top/#download)核对电脑与 Android 的版本和兼容说明。两端的修订号可以不同。iPhone 暂无公开安装包。

- **首次安装或从 [Android 2.10.1](https://github.com/Zeruik/TechCode/releases/tag/mobile-v2.10.1) 升级**　在手机[从官网下载 Android APK](https://zeruik.top/#download)，核对发布页 SHA-256，按系统提示安装。已有旧版时直接覆盖，不要卸载。2.10.1 缺少相机权限声明，升级前请用配对名。
- **下次手机升级**　在首页右上角或「设置」顶部点「检查更新」，直接在 App 内下载。默认只用非计费 Wi-Fi，支持暂停、继续、取消和失败后重试。校验通过后点「安装更新」，在 Android 系统窗口确认。[手机端更新细节](companion-2.9.md#安卓应用内更新)

1. 电脑左下角点手机图标，保留「自动连接」，选「单个项目」及刚才的测试目录。首次只看进度可不选模型。点「生成配对码」。
2. 两分钟内，在手机点「扫码连接电脑」，按提示允许相机并扫描电脑上的二维码，直接到第 4 步。如果不用相机，点「用配对名连接」，输入电脑显示的名称，再点「向电脑请求连接」。
3. **仅配对名方式**　电脑收到申请后才出现「显示配对码」。确认是自己的请求，再点开，把 **8 位码** 填回手机，点「核对配对码」。配对期间请让 App 留在前台。
4. 两端 **6 位数字** 完全一致时，在电脑点「数字一致，允许连接」。打开刚才的项目，找出那段观测对话。

如果允许手机发任务，未发送的文字草稿也会双向同步。已连接后短暂切到后台再回来，App 会先向电脑核实状态不明的原连接。系统限制仍可能导致断线。先查回执或在电脑核对文件，结果不明时不要重发任务。[连接、重试与撤销指南](companion-2.9.md)

## 遇到问题

| 现象 | 先检查什么 |
| --- | --- |
| 模型列表为空 | 检查 Ollama 服务和已下载的模型，或核对云端服务商和账户。刷新列表后重新选择。 |
| 只收到一段文字，没有文件 | 检查是否选了纯聊天、只读权限或不支持工具的模型，再看执行记录。只批准预期的修改。 |
| 电脑显示了 8 位码，手机还在等待 | 保持联网。如果仍无输入框，点「取消并重新配对」，在电脑「断开并撤销」后生成新邀请。请勿使用旧码。[更多排查](companion-2.9.md#排查连接) |
| 电脑看不到配对名 | 专属中继或被拒绝的邀请可能只剩扫码入口。在电脑「断开并撤销」，切到「自动连接」重新生成邀请。 |
| 更新后想恢复旧版 | 另存新增成果并退出，从[历史版本](https://github.com/Zeruik/TechCode/releases)选择此前使用的版本，在独立目录还原相应备份。不要让旧版直接写回新数据。 |

在电脑对话界面按 **F1** 可以搜索使用指南。[提交问题](https://github.com/Zeruik/TechCode/issues)前，请移除项目路径、配对信息、私人内容和凭据。

## English walkthrough

[Choose an installer](../README.en.md#install) · [Model connections](models.md) · [Phone pairing](companion-2.9.md#english-quick-start) · [Troubleshooting](#troubleshooting)

Start with a blank folder and a short observation log. The goal is to open a real file and check it against the original observations.

1. Choose the matching [desktop installer](https://github.com/Zeruik/TechCode/releases/latest) and compare its hash with the same release’s `SHA256SUMS.txt`. Existing users can back up their work and use **Help & copyright → Check for updates**. To switch the desktop interface to English, open **设置 → 常规 → 界面语言**.
2. In **Model connections**, choose **Local model** and refresh the list after starting Ollama with a downloaded model. Select a model with tool support and click **Use this model**. You can also use a configured cloud provider. Enter credentials only in the provider settings. Cloud requests may cost money.
3. Open an empty project folder, start a chat and choose **Read only**. Send the request below.

> I counted 3 waterbirds at 09:00, 7 at 11:00 and 5 at 14:00. Which observation had the highest count? Give only the time and count. Do not write a file.

The answer should be **11:00, 7 birds**. In the same chat, switch to **Ask each time** and send the next request.

> Create observations.txt in the current project with one line only, “The highest count was 7 birds at 11:00.” Do not overwrite an existing file or run commands.

Check the destination and text, then select **Allow once**. Open `observations.txt` from the project folder and compare the line. To practice declining, try a different filename and decline the write. Check that the second file was never created.

### Document exercises

- **PDF** — Attach a multipage PDF with selectable text. Choose **Select pages**, enter `2`, review the extracted text and click **Apply pages**. Ask for the exact heading on the selected page and compare it with the original. Terminals and external programs retain independent file permissions. [PDF scope](210-pdf-and-phone-verification.md#english-quick-guide)
- **Quote a passage** — In the desktop PDF preview, turn to the page and choose **Page text**. Select a passage and use the excerpt button, or choose **Add page to draft**. Check the page number and reading order against **Original page** before you send. Scanned pages may have no selectable text.
- **Word** — In a regular desktop work chat with an Ollama model that supports structured generation, type `/word`. Try the [six-paragraph Chinese example](#文档练习) without other attachments or instructions. If interrupted, use **Retry** with the original project, chat, model and chapter list. Check the recovered count and approve the merge separately. Open the DOCX and verify both headings and paragraphs 1–6. [Chapter guide](210-word-verification.md#quick-start)

### Connect your phone

Check [available desktop and Android downloads](https://zeruik.top/#download) for compatible versions. Each app can receive separate patches. There is no public iPhone package yet.

- **First install or upgrading from [Android 2.10.1](https://github.com/Zeruik/TechCode/releases/tag/mobile-v2.10.1)?** [download the Android APK from the website](https://zeruik.top/#download) on your phone, compare its SHA-256 with the release page and install over the old app. Do not uninstall first. Version 2.10.1 lacks the camera permission declaration. Pair by name until you upgrade.
- **Future updates**　Tap **检查更新** (Check for updates) on the home screen or in Settings. The app downloads over unmetered Wi-Fi by default. You can pause, resume, cancel or retry. After verification, tap **安装更新** (Install update) and confirm in Android. [Android updates](companion-2.9.md#android-in-app-updates)

1. Click the phone icon on your computer, keep **Automatic** and share only your test project. Leave models unchecked for read-only access. Click **Generate pairing code**.
2. Within two minutes, tap **扫码连接电脑**, allow camera access if prompted and scan the QR code. Alternatively, tap **用配对名连接**, enter the pairing name and request a connection. Keep the app in the foreground. Once your computer receives your request, click **Show pairing code** and enter those eight digits on the phone.
3. Compare the six digits on both screens. If they match and you initiated the request, click **Codes match, connect** on your computer. Find the observation chat on your phone.

If you enable tasks, unsent text drafts can sync both ways. When you return to the app after pairing, it first checks any uncertain connection with the same computer. System restrictions can still interrupt it. Check the receipt or files and never resend a task with an unknown outcome. [Phone link guide](companion-2.9.md#english-quick-start)

### Troubleshooting

- **Empty model list** — Check the running local service and downloaded model, or verify the provider and account. Refresh the list.
- **A reply but no file** — Check tool support, work mode, write permissions and pending approvals. Inspect the task log before trying again.
- **No pairing name** — Revoke the invitation, choose **Automatic** and generate a new one. [Pairing troubleshooting](companion-2.9.md#pairing-troubleshooting)
- **No field for the eight digits** — If the phone keeps waiting, tap **取消并重新配对** (Cancel and pair again). Revoke the invitation on the computer and generate a fresh one. Discard the old code.
- **Need to roll back?** Save new work separately and quit the app. Choose your previous build from [release history](https://github.com/Zeruik/TechCode/releases) and restore the corresponding backup in a separate folder. Keep newer data out of the older build.

Press **F1** in desktop chat for help. Remove private paths, chat content, pairing details and credentials before [filing an issue](https://github.com/Zeruik/TechCode/issues).
