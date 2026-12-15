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
