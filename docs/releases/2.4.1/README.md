# TechCode 2.4.1 · 长任务恢复与子 Agent 交接
# TechCode 2.4.1 · Long-task recovery and sub-agent handoff

## 中文｜更新内容

- **中断后续做**：流式回复异常退出时，已写入检查点的正文可在重新打开后保留。手动重试时会带上已保存的正文片段，标明它可能不完整；不会在重开时自动执行。
- **子 Agent 交接**：子 Agent 如果已经写入文件，在汇报阶段失败时仍会交回已写文件记录。主 Agent 断流后手动重试，可先核对并汇总成果，不再被强制重新分派；原有权限审批不变。
- **8K 小窗口**：历史压缩优先保留目标与阶段进度，在预算内列出完整的近期文件路径，剩余数量明确提示；原始历史不删除。
- **本机模型实测**：Windows 使用本机 Qwen 3.5 4B 验证两阶段 Word 的暂停续做、同一对话排队、内置文档技能按需加载和手动引用。用隔离的只读 MCP 测试服务验证了第二页工具可调用，连接与具体操作分别批准。

![中断后核对成果，再继续 / Verify artifacts before resuming](images/techcode-241-recovery.svg)

- **思考强度动效**：低、中、高、超高和最高用轻扫、双层流光、脉冲、火花与光冕区分；默认或关闭不动态，系统设为减少动态效果时不播放。它只说明当前选中的档位，不代表模型正在执行或已经消耗某个额度。
- **壁纸**：内置壁纸增至 16 款，新增七款渐变背景；自定义图片优先在清理元数据后无损保存，文件过大时才回退到高质量 WebP。
- **构建与文档**：修正两项开发依赖锁里的版本元数据；中英文 README 改用正式发行入口，不再写死旧版本号。

![浅色思考面板 / Thinking level in light theme](images/techcode-241-effort-light.png)

## 中文｜使用指南

1. **接回长任务**：重新打开原对话。先看错误提示和工具记录，再打开已写文件确认。若只缺汇总，点「重试」后核对任务结果，不必重新创建任务。
2. **用内置文档技能**：从输入区「引用插件或技能」选择 **techcode-documents**，或者明确请模型先加载该内置技能再生成 Word。确认文件名、位置和正文无误后再批准。
3. **使用本机 MCP**：选择可信的本机服务，发送后先确认本轮连接。工具发起具体操作时核对名称与参数，再决定是否允许。关闭 AI 审核并不等同于授权程序启动或工具调用。
4. **升级**：在原版先保存文件、结束会写入的任务。仅在本版正式发布并验证升级链路后，通过「关于 → 检查更新」获取。若需手动下载，只从官方发行页取对应平台安装包，对照该版本 SHA-256；不要跳过签名校验。

![本机 MCP 的两次确认 / Two checks for a local MCP service](images/techcode-241-mcp.svg)

## English | What's changed

- **Continue after interruption.** The app restores streamed text that reached a checkpoint. A manual retry includes the saved excerpt as incomplete context. Reopening never restarts the task by itself.
- **Keep sub-agent results.** If a sub-agent writes a file and then fails to report back, the lead receives the write record alongside the failure. After a lead interruption, a manual retry can verify and summarize existing work without forced redispatch. Approval rules stay in place.
- **Smaller context windows.** History compaction prioritizes goals and progress, keeps recent file paths intact within budget, and shows how many were omitted. It does not delete the original conversation.
- **Local verification.** On Windows, Qwen 3.5 4B was used to verify interrupted Word work, queued Word tasks, and both ways of using the built-in document skill. An isolated read-only MCP service was used to verify a tool from the second page of its catalog, with separate connection and tool approvals.

- **Thinking level visuals.** Active levels have distinct effects: a light sweep, twin ribbons, a pulse, sparks, and a halo. Default and off stay still, and the app respects reduced motion. This is a selection indicator, not a progress or usage meter.
- **Wallpapers.** 16 built-in backgrounds, including seven new gradient designs. Custom images are stored losslessly after metadata cleanup when size permits, with high-quality WebP as a fallback.
- **Build metadata and docs.** Corrected two development dependency entries in the lockfile. Both READMEs point to the latest stable release instead of displaying an old version number.

![深色思考面板 / Thinking level in dark theme](images/techcode-241-effort-dark.png)

## English | How to use

1. **Resume long work:** Reopen the conversation, check the error and activity log, and open any files already written. If only the summary is missing, click **Retry** and verify the result.
2. **Use the document skill:** From **Reference plugins or skills**, select **techcode-documents**, or ask the model to load that built-in skill before creating a Word document. Check the path and proposed content before approving.
3. **Use local MCP:** Select a trusted service, then explicitly confirm the connection. Inspect the tool name and arguments before approving its operation. Disabling AI review does not authorize a program to run or a tool to execute.
4. **Update:** Save your files and finish tasks that are still writing. Once this release and its signed update path are verified, use **About → Check for updates**. If downloading manually, use the official release for your platform, compare its SHA-256, and keep signature checks enabled.

## 下载 / Downloads

[TechCode 官方发行页 / Official TechCode releases](https://github.com/Zeruik/TechCode/releases)
