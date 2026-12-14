# TechCode 2.10.0 · PDF 发送范围与手机接力验收

记录于 2026-12-14。使用合成文件、独立桌面配置和本机接口。下列哈希标识本轮验收的 Windows Electron 构建，正式安装包需单独验证。

## PDF-01 · 限页失效

**复现。** 给同一份 PDF 的 3 页分别写入不同标记。在隔离的 Windows Electron 里，通过「模型连接」配置本机回环兼容服务，再从对话输入区实际选文件、填写文字、发送。服务在本地分析收到的每个请求体，记录出现的页标记。回包仅给出流水号，避免上轮回答带入标记。未连接付费服务。

| 发送文字 | 2.9.3 捕获页码 | 2.10.0 手动选第 2 页后捕获页码 |
|---|---|---|
| 只读附件 PDF 第 2 页 | 2 | 2 |
| Read only page 2 of the attached PDF. | 1、2、3 | 2 |
| 只读第 2 页。再次强调只读第 2 页。 | 1、2、3 | 2 |
| 只读第 2 页，不要看第 1 页和第 3 页。 | 1、2、3 | 2 |

旧版用中文正则判断单页，多次提到页码、英文或缺少页标记时可能回退全文。扩展正则仍会漏掉表达方式，也无法区分同一轮的多份文件。新版让每个 PDF 自己带有明确的范围。自然语言只用于在单份附件上建议一个页码，发送前由用户确认。

**操作。** 添加 PDF 后点附件右侧的「选择页码」，可以输入 2、2,4-6，或点「整份」。核对实际将发出的文字后点「应用页码」。历史附件保存选定范围。重新添加时仅能使用当时保留的页面，扩大范围需要重新选择原件。新旧对话都不允许把无页码的预览当成已授权全文。

**保护范围。** 本轮通过附件交给模型的内容限于这些页面的提取文字。电脑端本机解析仍需读取原件。项目中的原件、其他副本、先前明确授权的历史、终端、插件和屏幕由各自权限控制。当前轮的 Read 工具会比对同名文件和相同 SHA-256 的改名 PDF，拒绝读取范围外的页和子任务重新打开已绑定原件。需要单纯讨论时可使用禁止调用工具的手机纯聊天模式。

### 实际验收

| 场景 | 证据 | 结果 |
|---|---|---|
| 未选即点发送，输入不存在的第 4 页 | Windows Electron 表单及回环服务 | 进入选择窗口，越界不能应用，首次确认前请求数为零 |
| 从历史预览重新添加，服务返回 HTTP 503，编辑后重试 | Windows Electron 请求体 | 两次均只含第 2 页，无法在已裁剪的附件上选整份 |
| 同一轮选择两份文件的不同范围 | Windows Electron 请求体 | A 仅第 2 页，B 仅第 1 和 3 页 |
| 明确选择整份 | Windows Electron 请求体 | 第 1、2、3 页齐全 |
| 空白页、页标损坏、缺页、同名与重复附件 | 自动测试 | 停止并反馈错误 |
| 尝试用 Read 读取第 3 页，再读取第 2 页 | 本机模拟模型调用真实工具循环 | 后续请求仅含拒绝记录和所选页文字 |
| 项目原件变动、改名副本、子任务越界、历史预览改动 | 自动测试 | 拒绝变化、限制副本和子任务读取 |
| 关闭并重建存储实例，重试、换模型交接和更新记忆 | 实际本地文件及模拟模型请求 | 仅保留所选页，没有相邻页标记 |
| 排队和插入 | 源码核对 | 当前入口仅支持文字，未对排队附件做发送承诺 |

桌面复测命令为 `node tests/pdf-scope-desktop.mjs`。先执行 `npm run build`，也可以用环境变量 `TECHCODE_QA_PDF_APP` 指向隔离构建的 app 目录。仅在重现旧版时附加 `--before`。脚本在本机 qa 下生成独立测试目录、截图和 report.json。自动测试可运行 `node --test tests/pdf-read.test.mjs tests/pdf-scope.test.mjs tests/global-team.test.mjs`。

| 构建 | main.mjs SHA-256 | ui.js SHA-256 |
|---|---|---|
| 2.9.3 | d1cceb8d06e32b884e8d8a4f363bf8d41d713e8fdb55e3f4fddaec45aca8a85c | 300c040a9c0c4a23304655b20e538a1b26c3157ba72fbeca416077fccb7536dc |
| 2.10.0 隔离候选 | 66a461f36b07a9026e7fca5a61ac3f7878e44a71f7ad4da76151a9bcb258b6e6 | 439c66fdaa67ea570370dd6c09945624af2da70b1482efe9a619ee9685701234 |

## PHONE-01 · 纯聊天与附件

手机纯聊天在主框架准备项目规则、加载技能和派工之前进入独立路径。只发送所选对话的文字历史和本次所选附件。工具列表为空，模型自行返回的工具请求会被拒绝。切回工作模式沿用项目原有授权。每轮模型、思考档位、模式和附件名称可回看。

- 手机单次一份 1 MiB 以内的附件。照片缩放后转为 JPEG。支持 UTF-8 文本、DOCX 正文以及可提取文字的 PDF。手机先把原文件经加密信道送到电脑内存，本机读取后仅保存并提交所选页文字、文档正文或压缩图片。手机多页或整份 PDF 限 50 页以内的文档，单页最多指定到 300。未作 OCR。
- 本地测试通过真实双端加密代码，在内存中转发合成 JPEG 和中文文本。共 14 个请求帧，最大帧 16,972 字节。重复、越序、断开、错误范围、错误设备、无视觉能力、确认前云请求、重放和同目录跨项目边界均有自动测试。
- 本机 Ollama Qwen 3.5 4B 通过两端加密代码、任务接口、真实调度器与本地模型，从新对话中提取合成 DOCX 里的目标代号并正确答复。结果为 done，调用工具 0 次，未向项目目录写文件，同一操作再次投递没有重跑。
- 以上测试使用内存转发和独立存储。未在实体 iOS、Android 设备上操作系统选图窗口，未测跨公网中继传输，也未调用真实计费模型。原生端仍须更新应用后验证。

## English quick guide

Choose **Select pages** on each PDF, enter a range such as **2,4-6** or choose **Entire document**, review the extracted text, and apply. A page hint in the prompt never grants permission. Reattaching a saved preview retains its original selection. Add the original file again to expand the range. Independent file and terminal permissions still apply.

On mobile, chat mode has no tools. Work mode uses the desktop project's existing permissions. Choose one photo or document up to 1 MiB. The paired computer extracts the text locally before passing the selected content to your chosen model.

## 2026-12-14 后续验证 · 页码和项目工具

工作树基线 450b4a9，最终 Windows 隔离应用的 main.mjs SHA-256 为 `ef7203cb936f27bf64398af8963524e08b696cffe61e3fc7a3c2e8eee0a9d5ed`。通过界面点击并捕获本机回环模型接口收到的实际请求。没有向云模型发出资料。

- P1。仅给附件选择第 2 页后，旧版首发能限页，但普通文本搜索可从未压缩 PDF 和改名文本副本读到第 1、3 页。排队读取和重启继续目标也可能丢失范围。修复后，文本搜索跳过 PDF，普通文本读取、编辑和项目规则加载阻止把 PDF 原始内容作为文字。项目 Read 先验证路径权限，再用文件摘要、对应附件和历史选页复核。选页冲突、同名原件内容变化、历史记录不一致时要求重新选页。主任务的选择不会把原件访问权授予子任务。
- P2。无绑定项目 PDF 偶发报解析失败。独立阅读视图在页面就绪前被回收。现在持有视图至提取结束。受控触发回收，旧逻辑 0/3，新逻辑 3/3，常规四次启动共 12 次读取通过。
- 最终桌面回归。第一组 9 次请求涵盖不同措辞、重新添加、模拟断线、编辑重试、两份文件分别限制为第 2 页与第 1、3 页，以及明确整份。一次并行构建中的点击等待超时，在相同构建和原超时设置下独立重跑成功。第二组 13 次请求涵盖搜索、改名副本、排队、暂停、重启和继续目标，均未包含第 1、3 页的旁页标记。桌面 Node 全部测试 451/451 通过。
- 以上限于应用的 PDF 预览、文本搜索和读取链路。已有权限可独立访问原件的终端、外部程序、其他项目或工具需另行管理。此证据未覆盖手机实机、云模型、正式安装或全部第三方工具。

When a scoped PDF changes or its selection cannot be verified, attach the original again and explicitly select the pages. Text search skips raw PDF data. Terminal and external application permissions remain independent.
