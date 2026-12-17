# 记忆与清除 · Memory controls

从 3.1.0 起，自动提取的项目摘要只随同一项目、同一连接的任务发送。更换直连服务商、本机服务地址或接口类型、中转地址后，新连接不会自动收到旧连接的任务摘录。换回原连接仍能继续。同一接口内换模型可以复用这些摘要。旧记录无法确认来源连接时不自动带出。

手写项目记忆仍在项目内共享。主动交接对话和手动引用有各自的确认步骤。「摘要来源与清理」可以查看并清除项目中不同连接留在本机的记录。

在「记忆与上下文」里选择「项目共享」或「仅当前对话」，展开「摘要来源与清理」。先核对来源和文字，再点单条垃圾桶或「清空自动摘要」，最后确认。

| 操作 | 下一轮的变化 | 保留内容 |
| --- | --- | --- |
| 暂停自动更新 | 暂停自动摘录与调用自动摘要 | 可以稍后重新启用原有摘要。手写记忆和正常对话上下文仍生效 |
| 清除项目摘要 | 不再向本项目提供这条共享摘要 | 原始对话及其个人摘要仍可用于原对话 |
| 清除对话摘要 | 排除该轮的后续记忆、交接与模型上下文复用，并清除对应共享摘要 | 历史原文、用户手写的记忆、已生成的文件 |
| 发送前选「本轮不计入记忆」 | 这轮请求仍发给所选模型，后续不提取该轮 | 本地聊天记录 |

跨对话列出摘要时只显示来源短编号。对话标题可能含有这一条摘要以外的私人信息。操作不能收回已提交给服务商的内容，也不删除手写笔记、已导出的文档或用户保管的备份。

升级时会将原有清除决定移入本地 `note-privacy`，保留原有设置兼容性。这里保存的是对话与轮次编号、清除范围、完整性校验以及暂停标记，不保存消息正文。只恢复旧的对话和设置时保留这份最新目录。清除记录损坏时对应对话暂停载入，其他对话仍可使用。若整份数据目录被旧备份替换，旧备份无法知道之后的清除决定。恢复前请保护好最新清除记录，恢复后重新核对，再继续交谈。

## English

Starting with 3.1.0, automatically extracted project summaries stay with the same project and model connection. Changing direct providers, local endpoints, interface types or relay base URLs leaves previous extracts behind. They remain available on the original connection, including when you switch models there. An automatic summary without a verifiable source connection is omitted.

Manually entered project notes remain project-wide. Explicit conversation transfers and citations have their own confirmation steps. The local summary manager lets you inspect and remove entries across the project's connections.

Open Memory & Context, choose the project or conversation, expand summary sources and confirm removal. Project removal leaves the original conversation's personal summary in place. Conversation removal excludes the selected turn from future model context and removes its shared summary while retaining the transcript. Pausing automatic summaries is reversible. Manually entered notes and normal history are separate. Excluding a turn from memory still sends that turn to the chosen model.

Keep the latest local `note-privacy` directory when restoring preferences and chats. Its opaque identifiers and removal scopes prevent an older snapshot from reactivating those summaries. If a record is unreadable the affected chat stays unavailable. A full rollback of all app data loses subsequent decisions. These controls cannot recall previous requests or delete other copies, exports or backups.
