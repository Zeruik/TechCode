# Windows 快应用 | Quick apps

## 第一次整理照片

1. 在 Windows 版 TechCode 左栏点「快应用」。也可以在输入框键入 `/快应用` 并选择该项。
2. 输入「做个图片整理小窗」，点「生成预览」。可以同时提到 CSV 和文件清单，也可以直接点击模板。这里只匹配三种本地模板，不把描述发给模型。
3. 核对名称、处理方式和「创建桌面快捷方式」，点击「试跑样例」。样例用合成数据，无需选择真实文件。
4. 保留希望创建的项目，点「确认所选」。如有重名，改名后只重试未完成项。快捷方式包含启动程序和工具编号。安装目录移动后，可在「管理」里只移除图标，再编辑并重新创建。
5. 从「我的快应用」或桌面打开工具。点击或拖入来源文件夹和另一个输出文件夹，点「预览结果」。核对目标目录和待写入的数量，再点「确认写入」。
6. 「已核对」表示写入后重读文件、核对内容摘要。图片归档还核对容器结构，不能证明所有像素都能解码。重要结果请用对应应用打开检查。

| 工具 | 处理方式 | 需要注意 |
| --- | --- | --- |
| 图片归档 | 以文件在本机的修改日期分目录，原样复制 PNG、JPEG | 不使用拍摄日期。每张最大 24 MiB |
| CSV 转 Excel | 将 UTF-8 CSV 另存为 XLSX，每个单元格保留文本 | 保留编号前导零，等号开头的内容不会执行。每份最大 128 KiB，500 行，100 列，合计 10,000 个单元格 |
| 文件清单 | 将文件名、大小和修改时间写入一个 JSON 清单 | 不读取文件正文。清单包含文件名，分享前请核对 |

每次只处理选定本机目录的第一层普通文件，跳过点开头的名称，不跟随链接。每批最多 120 项，图片和 CSV 输入合计最多 240 MiB。目录条目超过 3,000 个时请拆分。

### 中断后继续

点「停止」会保留已生成的文件。运行中关闭窗口会先停在文件之间，选择「返回」继续，或「停止并关闭」保留已写结果。重新打开同一工具，选回原先两个文件夹，再次预览即可核对。已经核验的输出不会重复写。源文件变化、输出被修改或移走时先保留现场，另选空目录，核对后再开始。未写成功的坏文件可先在来源端修好再预览。

「管理」可以编辑名称、图标和处理方式。切换处理方式会展示读取及输出变化，确认后才切换。「回到上一版」恢复上次工具设置，不撤销已经写入的文件。「只移除图标」保留工具。「卸载并保留数据」停用入口、保留配置和处理记录，输出文件仍由你管理。

## First run on Windows

1. Choose **快应用** in the desktop sidebar, or type `/tools` and select the result. The first release uses Chinese labels in the separate tool window. Pick a template or describe the three supported tasks using keywords such as *photos*, *CSV* and *file list*. Matching and sample runs are local.
2. Choose a name and icon. Run the sample with **试跑样例**, review the desktop shortcut checkbox and select **确认所选**. Resolving a name collision does not recreate successful entries.
3. Open the tool. Pick or drop a source folder and a different output folder. Select **预览结果**, check the destination and count, then confirm writing. Each tool processes one level of regular files without following links. Split batches larger than 120 entries or 240 MiB.
4. Photos are copied unchanged into folders by local modification date. UTF-8 CSV files become text-only XLSX workbooks. The inventory records names, sizes and timestamps in JSON. Check sensitive names before sharing.
5. To resume, reopen the same tool and select the same two folders. Preview again to verify existing outputs. If the source or a previous output changed, use a separate destination. Management actions can remove the shortcut, restore the previous configuration or disable the tool while preserving data. They never undo files you have already created.

Folder pickers and drag-and-drop always require a local selection. These tools work without an active model and do not install dependencies or run scripts from the prompt.
