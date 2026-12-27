# TechCode 3.2.0 · Windows 交互实测 / Windows measurements

> 本页保留早期候选的对照结果。3.2.0 测试归档的 SHA-256 为 `dd5e728adc9fafcbedfafbee0ffe4d5835fa13792715670f70ff6ce0eba2f2f9`，后续重新打包，以下数字只代表该次测量。
>
> These measurements compare 3.1.7 with the earlier 3.2.0 candidate identified above. The final installer was rebuilt and its performance may differ.

在同一台 Windows x64 电脑上，用两个版本的应用分别打开相同内容的隔离资料。模型回复由本机测试服务生成。这里测的是输入、界面响应和应用进程组内存，结果受到后台负载影响。

Both Windows x64 builds ran on the same computer with fresh profiles and equivalent synthetic history. A local test service supplied the responses. Background workloads varied. Times measure app interactions and exclude model inference.

## 窗口可见时 / Visible window

按 A、B、B、A 顺序交替测三组。每个字母包含五次重新打开窗口，共计每版启动 30 次、发送 60 条、停止 30 次。保留操作系统缓存。表内数字为中位数和第 95 百分位，按最近秩计算 P95。

Three ABBA blocks of five launches per letter, with the OS cache intact. Each version had 30 launches, 60 sends and 30 stops. Values show median and nearest-rank P95.

| 操作 / Event | 3.1.7 | 3.2.0 |
|---|---:|---:|
| 安装包 / Installer · MiB | 141.60 | 141.73 |
| 启动到输入框及历史内容可见 / Ready · ms | 2432.4 / 6100.4 | 2416.7 / 3348.5 |
| 输入事件到下一帧回调 / Input to frame callback · ms | 10.1 / 35.8 | 7.8 / 23.3 |
| 发送到停止按钮出现 / Send to stop button · ms | 52.7 / 146.6 | 46.0 / 131.5 |
| 停止到发送按钮恢复 / Stop to send button · ms | 43.1 / 94.6 | 34.1 / 64.6 |
| 关闭至进程退出 / Close · ms | 507.4 / 3784.5 | 297.9 / 4082.3 |
| 就绪 1.6 秒后私有内存 / Private memory 1.6 s after ready · MiB | 265.6 / 282.1 | 268.7 / 284.1 |

这组测试里，新版输入和停止按钮的 P95 用时更短，关闭的 P95 用时更长，就绪后私有内存中位数略高。停止计时到输入区恢复发送，外部程序的操作结果仍需另行核对。

Input and stop-button P95 improved in this sample. Close P95 took longer, and median private memory after startup was slightly higher. Restoring the send button does not verify that an external action has stopped.

## 连续切换 20 条对话 / Switching between 20 threads

每版单独跑三轮，每轮约 30 分钟。应用窗口隐藏，关闭后台节流。每 30 秒切换并发送一次，每三次停止一次。时间按每轮启动起算。表中分段取定时采样的私有内存中位数，单位为 MiB。末列在操作结束再等待约 8 秒后采集。

Three 30-minute runs per version. The hidden window used no background throttling. A message was sent in a different thread every 30 s, with every third turn stopped. Cells show median process-group private memory in MiB by elapsed minutes from launch. The last sample follows an additional 8 s pause.

| 版本 / Run | 0–5 | 5–10 | 10–15 | 15–20 | 20–25 | 25–30 | 结束后 / Tail |
|---|---:|---:|---:|---:|---:|---:|---:|
| 3.1.7 · 1 | 259.1 | 272.5 | 278.6 | 283.2 | 286.3 | 291.8 | 291.2 |
| 3.1.7 · 2 | 259.0 | 269.4 | 275.2 | 281.1 | 284.3 | 288.0 | 290.6 |
| 3.1.7 · 3 | 267.0 | 276.6 | 285.5 | 291.4 | 296.4 | 300.5 | 297.4 |
| 3.2.0 · 1 | 278.7 | 288.9 | 296.2 | 300.4 | 302.4 | 305.4 | 306.4 |
| 3.2.0 · 2 | 290.4 | 298.8 | 311.1 | 314.4 | 320.5 | 325.9 | 315.1 |
| 3.2.0 · 3 | 284.5 | 292.6 | 303.2 | 308.6 | 313.8 | 315.9 | 310.7 |

每版累计发送 180 条，含 60 次停止。6 轮均有完整回执。进程组按 Electron 返回的各进程私有内存相加，包含渲染与 GPU 进程。模型服务、安卓和外部工具另计。单轮 30 分钟的数据不足以推断整天运行的表现。

Each version completed 180 sends including 60 stops across three runs. The totals use Electron private memory including renderer and GPU processes. They exclude the model server, Android and external tools. The runs do not predict all-day memory usage.

![每五分钟的内存区间 / Memory over 30 minutes](memory-trend.svg)

每五分钟取一次区间中位数。线条表示三轮中位数，阴影覆盖最小至最大值。图中纵轴从 240 MiB 起。下表按进程类型拆开看，GPU 进程私有内存和显存是两个指标。各行独立算中位数，不能直接相加。

Lines show the median of three run medians per five-minute interval. Shading spans the lowest and highest run medians. The scale starts at 240 MiB. GPU process memory differs from video memory. Each row has its own median, so the rows do not add up exactly.

| 版本与进程 / Process | 0–5 min · MiB | 25–30 min · MiB |
|---|---:|---:|
| 3.1.7 · 合计 / Total | 259.1 | 291.8 |
| 3.1.7 · 主进程 / Main | 57.6 | 61.0 |
| 3.1.7 · 渲染 / Renderer | 67.2 | 87.1 |
| 3.1.7 · GPU 进程 / GPU process | 122.3 | 130.9 |
| 3.1.7 · 辅助 / Utility | 11.6 | 11.5 |
| 3.2.0 · 合计 / Total | 284.5 | 315.9 |
| 3.2.0 · 主进程 / Main | 57.8 | 61.6 |
| 3.2.0 · 渲染 / Renderer | 67.2 | 87.3 |
| 3.2.0 · GPU 进程 / GPU process | 147.2 | 155.7 |
| 3.2.0 · 辅助 / Utility | 11.7 | 11.8 |

测试系统 / Test host · Windows x64 10.0.26300 · 20 logical processors.
[定时采样 / Samples](performance.csv) · [测试脚本 / Driver](../../../tests/perf-packaged-desktop.mjs) · [中文施工书](../../construction-3.x.md) · [English guide](../../construction-3.x.en.md)
