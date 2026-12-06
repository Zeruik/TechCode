# TechCode 本机代码修复

[English](#english) · [使用指南](../README.md)

在 **帮助与版权 → 快速修复 → 代码修复** 中，可以给当前安装的 TechCode 写一个仅在本机生效的补丁。原来的八项设置在 **显示调整**。这两个入口均不会发送公开反馈。

## 试修一个问题

1. 启动本机 Ollama。选择已下载的模型，例如 Qwen3.5 4B。无需切换聊天模型，也无需购买 API 额度。
2. 选「聊天记录搜索」。示例中用半角 `techcode` 搜索全角 `ＴｅｃｈＣｏｄｅ`，预期是「匹配」。可以改成自己的样例，最多四个。建议加入一个不应匹配的反例。请用虚构数据。
3. 点「生成并测试」。TechCode 先运行原版，确认至少有一个样例失败。模型根据所选函数、问题描述和测试，在内存副本中提出修改。程序会验证代码并运行样例和内置回归测试。失败时最多再尝试一次，不能应用未通过的补丁。
4. 核对红色删除行、绿色新增行、原版结果和补丁结果。点「全部测试」展开详细记录。只有点「同意应用补丁」才生效。取消、关闭预览或等待十分钟后需要重新生成。
5. 在同一个入口选择标记为「已应用」的函数，查看改动或点「一键回滚」。想为同一函数重新生成补丁时，先回滚现有修改。

## 能改什么

| 范围 | 接收的输入 | 补丁可以改变 |
| --- | --- | --- |
| 聊天记录搜索 | 对话标题与项目、搜索词 | 搜索与已归档列表是否匹配 |
| IDE 文件名搜索 | 已检查的项目相对路径、搜索词 | 是否出现在文件名搜索结果里 |
| IDE 命令搜索 | 命令名、搜索词 | 命令是否匹配，不会执行命令 |
| CSV 列分隔 | 表格首行、格式 | 预览中按逗号、分号、竖线或制表符分列。TSV 始终按制表符分列 |
| 代码块语言识别 | Markdown 代码块的语言标签 | 使用哪种语法高亮，保留原文和复制内容 |

## 安全、存储与恢复

- 只连接 `127.0.0.1:11434` 上的 Ollama，检查模型元数据和本机权重标记。请使用可信的本机服务。无需云端密钥，也不会把当前对话、项目、日志或真实搜索内容交给模型。
- TechCode 只接受有限的字符串、比较、条件和分词运算。它将模型生成的代码解析为数据，由限制运算量的解释器处理，不直接运行 JavaScript。文件、命令、网络、密钥、权限、升级和任意模块均不可访问。
- 测试只能覆盖列出的输入。补丁可能让其他搜索结果遗漏或表格分列错误。运算超限或返回不合法结果时，该次调用自动使用原版。启动失败、崩溃、连接、授权等问题不能在这里生成补丁。可用「反馈问题」另行预览公开报告。
- 未确认的补丁只留在内存中。确认后，代码和样例通过操作系统密钥库加密存放在用户数据目录中的 `logic-repairs.json`。没有安全密钥库时不应用。描述和模型回复记录不随补丁保存。
- 每次启动都核对版本、函数与测试的指纹，重新编译并跑测试。版本变更后清除旧补丁，官方安装文件保持原样。如需临时禁用全部代码补丁，完全退出后使用 `--no-local-repairs` 启动。正常启动后仍可逐项回滚。

## English

Open **Help → Quick fixes → Code repair**. Select a downloaded Ollama model and edit one to four synthetic examples. At least one must fail on the original code. Generate the patch, compare the red deletions and green additions, then inspect the expected and actual results. Explicit approval is required within ten minutes. Return here to roll back each function independently.

The five functions cover chat search, IDE file and command matching, CSV delimiter detection in previews and Markdown code block highlighting. Search cannot execute commands, CSV previews cannot edit files, and highlighting preserves the original text. This tool cannot fix crashes, permissions, credentials, updates or arbitrary source files.

A trusted Ollama server at `127.0.0.1:11434` receives only the selected function, test inputs and your description. Use fictitious examples. The app parses the proposed code into a restricted set of operations and interprets them with bounded computation. It never executes the source as JavaScript. Tests cannot guarantee correctness on other inputs. Invalid results and oversized inputs fall back to the original function.

Approved code and examples are encrypted with the OS keystore in `logic-repairs.json`. On launch, the app revalidates every stored patch. Upgrades invalidate previous patches and preserve the official application files. To temporarily disable all local code patches, quit completely and launch with `--no-local-repairs`. The eight display options remain in a separate tab.
