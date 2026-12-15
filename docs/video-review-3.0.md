# 用声音核对视频片段

在电脑右侧预览里打开视频，展开「剪辑副本」。选择入点和出点，点「按声音定位」，再点击一条时间标记。画面会暂停在原片对应的位置。可以移除误标，也可以在确认画面后手动添加时间码字幕。调整范围后需要再次定位。

- 这是本地实验功能。它分析所选原片的音轨，不使用麦克风，不转写对话，不识别身份，不发消息或批准操作。静音副本只影响导出音轨。
- 声响的类型和起止时间都是估计。关门和脚步也可能像敲击。请看原片判断发生了什么。没有标记不代表这段录音绝对安静。
- 可选 0.25 至 60 秒。文件最大 24 MiB。只分析单条可解码的单声道或双声道音轨。时间不连续、解码器不可用或有多条音轨时请直接播放核对。超过 120 条标记时可缩短区间。
- 声音标记只保留在当前界面。待保存的字幕请先点「添加字幕」，再点「保存清单」。打开清单时需要相同原片。清单保存时间码和字幕，不包含原片或声音分析结果。
- 「另存 WebM」会重新编码并读回核对，副本使用 VP9，保留音轨时使用 Opus。时间码字幕保存在清单中，视频画面不烧录字幕。请自行保管原片和副本。

## Review a clip by sound

In the desktop preview, expand the clip controls, set the in and out points, then choose **Find by sound**. Select a timestamp to pause on the corresponding frame. Remove an incorrect marker or add a caption manually after checking the picture.

The experimental detector uses only the selected source audio locally. It does not turn on the microphone or interpret speech as commands. Timing and sound labels are estimates. Footsteps and a closing door can sound like taps. An empty result cannot prove the absence of sound.

Use a 0.25–60 second range in a file up to 24 MiB with one supported mono or stereo track. Select a shorter range for dense sounds. Results are transient. Add your own captions before saving the edit list. The list needs the exact original file to reopen. A separate WebM export uses VP9 with optional Opus audio. Captions are stored in the edit list only.
