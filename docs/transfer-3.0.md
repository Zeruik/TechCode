# 把同一段视频交给另一台设备

适用于桌面与 Android 3.0 和 3.1 系列。先[连接并核对电脑](connection-3.0.md)，在两边进入同一条获准的对话。第一次可以用一段没有个人信息的短 MP4 练习。[English](#english)

## 从手机发给电脑

1. 在输入框旁点「＋」→「文件」。打开相册入口只能选照片。
2. 选择一段 24 MiB 以内的视频，核对附件名称，然后发送。可选 MP4、MOV、WebM 或 OGV，播放能力取决于系统解码器。
3. 在电脑同一条对话点视频卡，右侧打开「本地预览」。拖到一个容易认出的画面。需要模型分析时，可以从预览选取单帧，检查后再发送。

## 从电脑发给手机

1. 打开对话里的视频，在预览下方核对设备名。如果显示「检查手机连接」，先点一次，再确认接收设备。
2. 点「发给当前手机」。这一步只允许指定手机接收这份视频。
3. 在手机同一条对话点「接收并播放」。接收会用流量，接近 24 MiB 的视频可能需要几分钟。看到「已核对原件」后，拖动进度条核对刚才的画面。
4. 需要长期保留，点「保存到文件」，在系统选取器里选择目的地。等到显示「已保存并核对文件」，再从文件管理器打开副本。取消选取不会完成保存。若电脑在选取窗口打开期间停止共享，系统可能在所选位置留下一个 0 字节空文件。它不含视频内容。请先核对文件名和大小，重新获得共享后再保存。

**播放缓存会清理。** 在电脑点「停止共享」可阻止继续接收，已另存的文件仍由接收人保管。遇到断线、校验失败或视频打不开，先核对连接、文件大小和系统播放能力。需要重新接收时回到原消息，避免重复发送。

发送视频不会自动让模型看到连续画面。发给模型的帧仍受所选提供商的数据处理规则约束。只想跳过本轮自动摘要，可在发送前选[本轮不计入记忆](memory-3.0.md)。

## English

Use matching 3.0 desktop and Android builds. [Check the connected computer](connection-3.0.md) and open the same shared conversation on both devices. Try a short, non-sensitive MP4 first.

- **Android to desktop.** Tap **+ → File**. The photo picker only handles still images. Choose an MP4, MOV, WebM or OGV file up to 24 MiB, check its name and send. Open the video card on the computer. In the right preview pane, seek to a recognizable frame.
- **Desktop to Android.** Open the video in its conversation, check the phone name and choose **发给当前手机** (share with this phone). On Android, tap **接收并播放** (receive and play). Wait for verification, then seek to the same frame. Transfers use data and can take several minutes near the 24 MiB limit. Playback depends on the device decoder.
- **Keep a copy.** Use **保存到文件** (save to file), choose a destination and wait for confirmation. Open the saved file from the system file manager. If the desktop stops sharing while the picker is open, Android may leave an empty file at the chosen destination. Check the file size and ask the desktop to share the video again before saving. The playback cache clears automatically. Stopping sharing on the computer cannot recall a copy already saved by the recipient.
- **If the transfer stops**, check the connection and size before retrying from the original message. Sharing the clip does not give the model a video stream. You can choose a single frame, review it and send it to the selected provider.
