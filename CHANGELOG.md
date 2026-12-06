# TechCode 版本记录 · Changelog

[简体中文使用说明](README.md) · [English guide](README.en.md) · [GitHub Releases](https://github.com/Zeruik/TechCode/releases)

## 1.7.0

### 简体中文

- **编辑器对话跟随工作目录。** 切换文件夹后，可在右侧选回该目录的对话或新建对话。发送时默认附带当前文件的相对路径和保存状态，可随时关闭。未保存的正文不会自动发送。
- **新增 9 款插画壁纸。** 图库现有 12 款离线壁纸，支持固定或每天轮换。拖动滑块可预览 1%–100% 的不透明度，对话页和编辑器的 Agent 面板共用设置。
- **思考强度支持滑块和方向键。** 可一键选择快速档位或恢复默认，档位随模型变化。
- **方案选项支持「自行填写」。** 编辑回答时暂停倒计时，返回选项会保留草稿并继续计时。回答不会批准工具操作。
- **新增「帮我批准」。** 本机规则仅为交互任务的主 Agent 自动批准主目录内的小型笔记改动，每轮最多 8 次。工具记录保留差异。此模式单独管理单项授权，不沿用其他模式的授权。

### English

- **Editor chats follow the working folder.** After switching folders, reopen a chat in that folder or start one from the Agent panel. Messages include the active file's relative path and save status by default. You can turn this off. Unsaved text is never included automatically.
- **Nine new illustrated wallpapers** bring the offline gallery to 12 designs. Choose a fixed image or daily rotation. Preview opacity from 1% to 100% and use the same settings in chat and the editor's Agent panel.
- **Adjust reasoning effort** with a slider or arrow keys. Jump to the fastest setting or reset to the default. Levels depend on the model.
- **Write your own answer** to a multiple-choice question. The timer pauses while you write. Returning to the choices keeps the draft and resumes the countdown. Replies cannot authorize tool calls.
- **Approve for me** uses local rules for small note changes by the lead in the primary folder, up to eight per interactive turn. Review diffs in the tool history. This mode keeps separate exact grants and ignores those from other modes.

## 1.6.0

### 简体中文

- **平台与更新** 扩展至 macOS Apple 芯片及 Intel、Linux x64 DEB。稳定版校验发行者 Ed25519 签名和 SHA-256。Windows x64 支持原位置更新，macOS 和 Linux 校验后显示安装包供用户手动升级。Windows 安装包未做 Authenticode 签名。macOS 应用仅临时签名，未经 Apple 公证。
- **本机模型** 新增兼容 OpenAI Chat Completions 的回环服务、模型检测、上下文设置和纯聊天选项。保留 Ollama 支持，按服务地址隔离模型配置和历史。
- **工作区** 左栏支持显示导航名称、折叠分组、整项目置顶、手动排序、未读、归档与恢复。右键可创建对话分支。项目可关联额外目录，关联目录的文件写入需逐次确认。
- **任务与权限** 新增有继续次数上限的目标模式，保留进度和证据，暂停后可继续，由用户验收。可记住和撤销当前对话的单项操作授权。右栏列出活跃和历史子 Agent 的分派、工具、用时及结果，可单独停止。
- **复用与记忆** 通过验收的任务可提炼为技能，可先查看拟发送的内容，再核对草稿差异。技能工坊支持版本比较和恢复。输入时可显示本机推荐，记忆面板可查看、执行或还原上下文压缩。
- **界面与工具** 增加十种离线语言、可搜索的 F1 指南、每日轮换壁纸。桌宠显示任务用时，可切换目标、插入指令和排队。代码编辑器可导入 Open VSX 静态配色，微软 Marketplace 扩展由 VS Code 运行。

### English

- **Platforms and updates** Added macOS packages for Apple silicon and Intel, and a Linux x64 DEB. Stable releases use Ed25519 publisher signatures and SHA-256. Windows x64 updates in place. macOS and Linux reveal the verified package for manual installation. Windows lacks Authenticode signing. macOS uses ad-hoc signing without Apple notarization.
- **Local models** Added loopback servers compatible with OpenAI Chat Completions, model detection, context settings and chat-only mode. Ollama remains supported. Model settings and chat history are scoped to the local endpoint.
- **Workspace** Added navigation labels, collapsible groups, project pinning, manual ordering, unread status, archiving and restoration. Branch from the chat menu. Link extra folders to a project with confirmation for every file write there.
- **Tasks and permissions** Goal mode has a continuation limit, records evidence, can pause and resume, and leaves acceptance to the user. Remember or revoke exact operations per chat. Inspect active and past worker assignments, tools, durations and results in the right panel. Stop individual workers.
- **Reuse and memory** Turn accepted work into skills, preview the outgoing request, review a draft diff, compare revisions and restore an earlier version. Get local skill suggestions while typing. Inspect, run or undo context compaction.
- **Interface and tools** Added ten offline interface languages, searchable F1 help and daily wallpaper rotation. The companion shows elapsed time and lets you switch tasks, steer a running turn or queue a reply. Import static editor colors from Open VSX. Microsoft Marketplace extensions run in VS Code.

## 1.5.0

独立对话与项目记忆分开管理。增加插件与技能审核、公开仓库的匿名更新检查与安装包校验。

Separated independent chats and project memory. Added extension and skill reviews, anonymous public release checks and package verification.

## 1.4.0

整合 Monaco 编辑器、项目对话、定时任务和签名更新。

Integrated Monaco, project chats, schedules and signed updates.

## 1.3.0

提供简体中文桌面工作台、Agent 协作与 Windows 安装向导。

Introduced the Simplified Chinese desktop workspace, agent collaboration and Windows setup wizard.
