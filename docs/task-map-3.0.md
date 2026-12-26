# 在工作图查看进度和中断结果

电脑端在多份资料核对、多个工具协作、分章写作或子任务开始后提供「工作图」。点开可以看每次工具调用的编号、子任务分组、汇合情况和最后更新时间。普通回复可从「展开详情」查看。消息正文、待批准卡和停止按钮独立显示。收起工作图不会暂停工作，也不会提交草稿。

手机端在同一对话的「工作图与详情」里按同样的编号查看。优先保留正在执行、需要确认和结果不确定的步骤。若显示数小于总数，可回到电脑查看。这是主机上一次返回的快照，断开时以主机记录为准。旧版没有工作图时仍显示普通详情。

## 看懂结果

- 「收到回执」表示工具已经返回。这个状态不能证明内容质量、网络提交成功或另一个窗口已经显示目标文档。
- 「已验证」用于系统独立核对过的结果，例如写入后逐字节一致的项目文本和读回逐段核对过的 Word 正文。排版和事实仍需另看。
- 子任务后面有已验证文件时，该子任务仍可能失败。汇合列出同一批分派的全部角色，部分未返回就保留缺口。序号用于对照执行记录，编号的先后不保证实际结束顺序。
- 失联或中断后若显示「待核实」，请先检查目的地。命令、网页提交和外部应用没有可靠回执时，重做可能产生重复结果。遇到不确定记录，直接重试会被阻止。请只描述还缺少的工作。

## 在电脑上核对

1. 返回原项目的原对话。在中断消息下点击「只读核对文件」。该入口适用于本版本有写前记录的项目内文本文件。项目外文件、Office 二进制文件和其他应用操作都要另行核实。
2. 逐项查看文件名与结果。未保存的编辑、项目被替换、链接、文件缺失或不可读取都会保留为待核实。内容发生改变时先查看当前版本。检查只对本次读取的时刻有效，不能证明是哪一次写入造成的。
3. 对已经一致的文件保留原件。指出还缺的文件并重新批准必要操作。检查不会改变运行状态、重新执行动作、发送文件或赋予后续权限。

## Implementation notes

The executor owns each run. Both views rebuild the map from the same validated run tape, tool calls, worker rounds and file receipts. A map never dispatches work. Its numeric step IDs are local to the run. The phone projection is bounded to 16 entries and contains action codes, status, counters, ordinals and timestamps. The history response separately includes the authorized messages and artifact summaries. File comparison stays on the desktop.

An interrupted project write can have matching bytes and an unknown overall outcome at the same time. Check surviving files before explicitly requesting any missing work. For mixed branches this release exposes observed worker batches. Free-form graph editing, automatic repair of a failed branch and visual validation of third-party application windows are not implied.


## 从点击到电脑回执 · 3.2

一条消息有三个容易混淆的时间点。手机拿到“已接收”时，主机已经记录本次操作。开始执行后，工具还可能等你确认。最后要查看文件或页面的核验结果，才能判断实际改动。切换界面不会代替任何一步。

```mermaid
flowchart TD
    Desk[电脑输入] --> IPC[本机入口 · local-app]
    Phone[已配对手机] --> Port[设备与项目检查 · TaskPort]
    Port --> Receipt[请求查重 · TaskLedger.once]
    Receipt --> Route[本轮模型及权限]
    Receipt --> Follow[排队 / 插入 / 取回 / 停止]
    Timer[计划到期或立即运行] --> Claim[领取本次执行 · Timers.claim]
    Claim --> Check[复核目标与计划授权 · timed]
    IPC --> Turn[本地轮次 · Store.begin]
    Route --> Turn
    Check --> Turn
    Turn --> Jobs[调度 · Scheduler.enqueue]
    Follow --> Jobs
    Jobs --> Tools[按本轮范围选工具]
    Tools --> Policy{即时权限和版本仍匹配}
    Policy -->|不匹配| Blocked[拒绝或等待确认]
    Policy -->|匹配| Commit[写入或执行]
    Commit --> Result[工具结果与独立读回]
    Result --> Project[同一对话的工作图和手机快照]
```

| 在哪儿看 | 权威记录和处理方式 |
|---|---|
| [电脑入口](../src/main.mjs) · [对话存储](../src/store.mjs) | `local-app` 校验调用窗口。主进程写入本地轮次，再由 `jobs.enqueue` 调度。后台轮次显式带目标，不能改用桌面此刻选中的对话。 |
| [手机操作](../src/task-port.mjs) · [操作回执](../src/task-ledger.mjs) | `once` 按设备和操作 ID 建立记录，对照请求摘要。相同已接收操作可查回执，冲突或尚未确定的操作拒绝重做。回执只说明接收情况。 |
| [本轮范围](../src/phone-continuity.mjs) · [模型](../src/mobile-models.mjs) · [活跃授权](../src/companion-host.mjs) | 手机、项目、电脑和这次请求共同限制能力。模型切换后保留原对话编号，重新检查接收方。自动路由可缩小当前权限，不能替你批准额外的权限。 |
| [队列](../src/phone-queue.mjs) · [调度与停止](../src/jobs.mjs) | `followBound` 检查轮次和对应的待发条目。停止只针对指定任务，保留排队内容。迟到的旧停止请求不能停止新轮。 |
| [计划表](../src/timers.mjs) · [执行入口](../src/main.mjs) | `claim`、`launchClaim`、`done` 分别记录领取、发起和执行情况。运行前 `timed` 再核城市、模型和目标对话。暂停后编辑仍暂停。 |
| [模型和工具](../src/framework.mjs) · [文件写入](../src/actions.mjs) | 普通文本覆盖前再次读取旧内容，在文件提交点核对项目、对话及手机授权。旧值变化就停止。临时文件写入后才替换目标。外部动作若已提交，停止无法撤回。 |
| [文档副本](../src/review-desk.mjs) · [位置对照](../src/slide-handoff.mjs) | 只处理已选底稿和对象。新预览使旧批准失效，另存后重新读取。断在写入与核验之间时先核验现有副本，无法判定的操作保留待确认。 |

### Quick reference

The phone sends an addressed request. The desktop checks the device, project, turn and model, then records a receipt. A duplicate request can recover that receipt. A pending result stays uncertain. A scheduled run uses its saved target and current permissions. A tool checks the live grant again before writing. Stopping a run prevents further dispatch and leaves the queued text available. Check the resulting file or page for evidence of the actual change.
