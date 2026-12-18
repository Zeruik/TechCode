# 意图锁 · 只移动一张图

这份练习适用于 TechCode 3.0 和 3.1。两端都升级至 3.1 后，还可[在手机上比较两个移动方案](handoff-3.1.md)。自 3.0.1 起，也可在电脑工作对话中输入文件名、页号、图片顺序和移动距离，例如“把示例.pptx 第 2 页第一张图片右移 5 毫米”。打开预览并核对目标后再确认另存。只想在电脑操作时直接用「预览差异」和「确认并另存」。手机接力还需要电脑和 Android 两边都具备此功能。[English walkthrough](#english-walkthrough)

## 准备一份可以丢掉的演示稿

在测试项目中放一个小于 16 MB 的普通 PPTX，至少两页。第 2 页放标题和一张单独的图片，在图片右侧留出空白。再放一个同名图片作为对照。保存并关闭办公软件。选择目标时看图片内容、页码与对象编号，不能只看名称。

## 从电脑交给手机

1. 在电脑项目对话右侧打开演示稿，点「意图锁」，翻到第 2 页。选中一张可移动的图片，记下编号和横坐标。这个位置示意图便于选对象，最终版式要在办公软件中看。
2. 按[连接指南](connection-3.0.md)配对一台受信的测试手机，选同一项目的工作对话。电脑点「手机核对」。**先选中目标，再确认写的是「仅共享选中对象」。** 如果看到「共享本页可见内容」且只想分享图片，请返回选图。
3. 手机在该对话打开「工作 · 意图锁」。输入 **右移 5 mm**，点「预览差异」。核对页码、编号、原值和新值。例如项目示例中是第 2 页的 `#257/7`，X 从 40 变为 45 mm。此时电脑还没有写出新文件。
4. 想换方向或改距离，点「调整修改」重新预览。不要此次修改，点「拒绝并结束本次共享」。接受时才点「确认并另存」。共享有效期为十分钟，可以在电脑提前停止。
5. 看到「已另存并读回」后，电脑点「打开副本」。检查对象编号和坐标，再用 WPS 或 PowerPoint 打开副本，核对图片比例、裁切、标题及其他页面。原稿保留在原处。若断线后没有收到确认，先从电脑检查已有副本和操作记录。

## 什么时候应该停下来

| 看到的情况 | 下一步 |
| --- | --- |
| 图片不能选，或移动后会遮挡其他内容 | 尝试更小的距离。组合对象、母版和无法单独定位的对象请在办公软件中处理。 |
| 同事改过标题，图片仍是原来的 | 先保存并关闭办公软件。在电脑上按新底稿预览，重新核对移动范围和副本名。 |
| 图片本身已改，或页面写着「底稿已改变」 | 不要沿用之前的确认。取消旧预览，从最新底稿重新选。 |
| 提示「办公软件正在编辑底稿」 | 这次没有另存。在电脑保存并关闭对应文件，再点手机的「重新核对」。如底稿有变化，需要从电脑共享新预览。 |
| 提示「电脑已撤销本次共享」 | 旧确认立即失效。需要继续时，在电脑重新选定范围并共享。 |
| 手机不再显示审阅卡 | 检查配对、工作对话、项目权限和共享有效期。需要时在电脑重新共享。 |
| 显示「结果待核对」 | 先检查输出文件。核对前不要重复发起修改。 |

也可以在电脑上选取支持的 Word 普通段落或 Excel 公式单元格。修订保护、跨段域、复杂排版或不支持的表格结构可能只能查看。修改公式后，到电子表格应用中重算并检查依赖单元格。另见[用 Excel 核对一页演示稿](linked-cells-3.0.md)。

## English walkthrough

Use a small disposable PPTX in a test project with two slides. On slide 2, place a title and two separate pictures with the same name. Leave some room to the right. Save and close the file in your office application. You can complete this exercise on the desktop alone or with an Android companion running a compatible build.

1. Open the file in the right pane, enter object review (意图锁) and select the picture on slide 2. Check the picture, slide and object identifier. The diagram helps you find the object. It cannot reproduce exact typography.
2. To hand off, [pair a trusted phone](connection-3.0.md) and use the same project and work thread. Select the object **before** sharing. Confirm that the scope shows only that object. Otherwise the entire visible page may be shared. Review access lasts ten minutes and can be revoked on the computer.
3. Open **工作 · 意图锁** on Android. Enter **right 5 mm**, then tap **预览差异**. Review the old and proposed values. In the illustrated example, only X on object `#257/7` goes from 40 to 45 mm. No output file is created yet.
4. Adjust the move, decline it, or choose **确认并另存** to approve a new copy. If the original changed, check a fresh preview before proceeding. If the picture itself changed, start over with the correct object.
5. Reopen the verified copy. Inspect the title, picture size, crop and other slides in an office application. Keep the original. If the connection drops before you see a receipt, **check the desktop first**. The operation might already have written a file.

If another editor holds the source file, close that editor and recheck the preview. If the original changed, create a fresh preview on the desktop. A revoked sharing session requires a new grant. A missing write receipt is a separate case. Inspect the destination before attempting another action.

Unsupported objects may remain read-only. Grouped pictures, master elements and ambiguous targets may require a presentation editor. After changing a supported spreadsheet formula, recalculate in the spreadsheet application and check the dependent cells.
