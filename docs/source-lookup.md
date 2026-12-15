# 在项目里找回出处

在电脑打开项目对话，点「记忆与上下文」，展开「查找来源」。输入文件名、术语或一段原文。结果会标出文件夹、行号或页码、内容版本的前 12 位。点击「重新核对来源」会用完整版本重新读取。这次搜索不会传给模型、远程设备或搜索引擎。

- 默认查项目记忆。关闭自动更新后，只检索手动项目记忆。归档、仅限本对话或选择不计入记忆的自动摘录不参与项目查找。
- 勾选 PDF 后，在当前对话最近八份符合条件的附件中查已保留的选页文本。它不会重新打开原件。扫描件没有文本时需要另行处理。已有文件工具的权限独立于附件范围。
- 文件夹单独勾选。只检索 UTF-8 的 TXT 与 Markdown，每件最多 512 KiB。跳过点号开头的目录、构建缓存、符号链接、硬链接、嵌套的其他已登记项目和命中敏感信息规则的内容。敏感信息规则可能漏检，选择文件夹时仍需核对。每根最多遍历 12,000 个条目、八层目录，已读约 24 MiB 后停止。界面最多返回 24 项，文件名命中优先。没有命中不能证明磁盘上没有该文件。
- 关闭面板、切换对话或重启会清除本次检索授权。勾选不会改变 Agent 的读写权限。结果是查询时的快照。作出决定前可再点一次核对。内容修改、来源删除或授权失效后需要重新选择。

## Finding a source

Open **Memory and context → Find sources** in a desktop project conversation. Search for a filename or exact text. Project notes are included by default. Select folders or the current conversation’s retained PDF pages explicitly. No project file text is sent to a model by this search. A folder selection lasts only for the open panel.

Results identify the source, line or page and a version prefix. **Recheck source** verifies the complete revision again. The preview uses selected PDF text, not the source document. Separate file access grants remain independent. A partial match list, an unsupported format or a scan with no text can leave content undiscovered.

## Local storage

Project and root identifiers bind a canonical directory to its disk identity. Removing roots resets the set of identifiers for that project. The local search panel retains query handles in memory. It does not build a permanent file text database. The existing conversation history and attachment previews have their own retention rules.
