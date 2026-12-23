# 在电脑和手机之间接着做 · 3.1

[English](#english) · [配对](connection-3.0.md) · [队列与按需联网](phone-queue.md) · [视频](transfer-3.0.md)

建议把桌面和 Android 都更新到 3.1 再按下面的步骤体验。正在进行的任务仍在电脑上运行。让电脑保持联网、清醒，保持 TechCode 打开。

## 3.1.7 改动

- **同一处继续聊。** 两端升级后，在手机打开历史对话，选择「手机端专用对话」。同一项目下的早先记录可单独展开。桌面中手动起名为「手机端」的对话仍单列。切换项目、删除对话、撤销授权或主动新建时，先看清接下来要发到哪里。
- **让受信手机帮忙停止。** 在 Windows 工作对话单击左下角 Skymouse。看到「启用手机急停」时点一下，状态变为「手机可急停」。手机上的「电脑窗口协作」可以点「请求停止」，再点「确认停止」。以电脑回执为准。已发生的点击不会撤回，未确认的动作先读回，不能盲目重发。停止、断开或换项目后需要重新开启。没有受信设备或授权不匹配时使用电脑顶部的停止键。
- **试一个会移动的窗口。** 先隐藏私密内容。左键连接所有屏幕，右键选择指定窗口。使用新打开且内容为空的计算器，输入「帮我找到计算器，点击数字 4」。如果执行前窗口挪了位置，只有控件的身份、名称、状态和实际可达性都通过复核才会点击。遮挡、歧义或窗口已换则停止。按屏幕顶部提示可急停。问「我两个屏幕分别开了什么程序？」可直接得到按屏统计的本机应用清单。若询问画面细节，所选模型可能收到截图，请留意分享范围。
- **连续听写。** Windows 输入框旁点「听写」，或在已有对话点「＋ → 语音对话 → 连续听写」。配置云转写后，点声波图标使用本机连续听写。停止保留末句，切出窗口会停止录音。语音对话内每段最多 600 字，核对后可提问或记要点。新对话可以直接听写到草稿。需要对应的 Windows 离线识别语言包。
- **耳机插话试验。** 本机 Ollama 配合中英文离线识别。在「语音对话」勾选「本机朗读」和「耳机插话」，默认只听下一次朗读的前 15 秒。如再勾选本次通话每轮允许插话，随各轮朗读听取，最多 65 秒。说「停一下」后核对字幕。听错时直接点「停止朗读」。插话不会自动执行工具或触发电脑急停。

### 如果只成功了一步

例如，先点字符映射表的「选择」，再按计算器的 4。若显示已收到 1/2 个回执，先查看字符框和计算器。已选中的文字可能被同一个字符替换，所以点击后字符数可能没变。若对话窗口挡住了计算器，移开对话窗口，确认 4 尚未输入，再单独说「在计算器按一下 4」。整条请求重发会重复第一步。

[在官网试试窗口移动和弹窗遮挡](https://zeruik.top/#openmouse) · [运行独立的 OpenMouse 示例](https://github.com/Zeruik/OpenMouse#readme)

## 1. 先试一次纯对话

用同一个对话连续发送下面几句。不需要在「纯对话」和「工作」之间来回切换。

| 你发的消息 | 应当看到什么 |
| --- | --- |
| 你能做啥呀 | 根据本轮设置介绍能力，不调用模型或搜索 |
| 你能联网吗 | 直接说明是否启用了按需查询，不试探网站 |
| 明天会下雨吗 | 如果没说地点，会问城市 |
| 上海 | 紧接上条，按城市查明天的天气，显示来源和数据时间 |
| 你是谁呀 | 直接回答，不套用上一条天气来源 |
| 不要联网，帮我润色这句话 | 本次不查公开资料 |

试着问「明天去上海，要下雨不？」电脑按城市、日期和时段查天气，不会把这句话当成地名。涉及近期公开信息时，例如「下一届世界杯什么时候开幕」，模型可以决定是否查一次，不能改成其他关键词。每条消息独立判断，上一条查过天气，下一条问助手能力也不会跟着搜。

不确定是否属于公开话题时，纯对话会保留在聊天中。你也可以明确说「搜索一下」并只写愿意公开的关键词。请勿把内网地址、订单或未公开的资料放进搜索词。

在手机设置中关闭「纯对话 · 按需联网」可以停用新消息的公开查询。使用云模型时，模型仍会接收需要处理的内容。查询天气不需要手机定位。遇到断网、来源过期或地点不明，请核对提示。

问「上海明早气温多少度」，结果按上海当地时间列出早上 6 点至 9 点的逐小时预报。只说「明早会下雨吗」时，直接回复城市名即可。缺少小时数据时会提示重查。

问「Python 最新稳定版本是多少」时，电脑只在 Bing 返回的官方页面摘要里核对版本号。没有明确、一致的依据时会提示未能核实。检索时间和软件发布时间可能不同。

## 2. 同时连两台电脑

在「更多」核对电脑的设备编号。同名电脑也要分开配对。在「工作」里点「核对并停止」之前，看清电脑、对话和本轮要求。断线时先查回执。切回原电脑时，检查输入框和暂停队列，再决定发送哪条消息。离线草稿需要手动带回。

手机只能在电脑授予的范围内处理任务。准备自用 HTTPS 网关的用户可阅读[专属中继设置](private-link.md)。这项功能默认关闭，适合能自行管理证书和访问范围的用户。

## 3. 比较两种排版，再决定要哪一种

1. 下载[三页示例](https://zeruik.top/samples/Atlas.pptx)。在桌面打开项目中的副本，选中第 2 页的目标图片。按[意图锁练习](review-3.0.md)把选中对象交给手机核对。遇到同名图片时先核对对象编号。
2. 试试向右移动 5 毫米，再向左移动 5 毫米。在手机上点「预览差异」和「切回上一方案预览」。图片原本的 X 坐标是 40 毫米，两种方案的 X 坐标分别是 45 和 35 毫米。
3. 在电脑上核对当前预览。若手机更新了方案，点「核对新预览」。底稿、授权或模型有变化时，按提示重新选取或共享。确认后另存并打开副本，检查标题及第 1、3 页。位置示意只用于核对移动范围，最终排版以办公软件打开的副本为准。

只在电脑上处理多页时，可以「从这次移动提取规则」并保存到当前项目。一次从当前页预演最多 12 页。逐页勾选目标，跳过匹配不明确的页面。有关联单元格时，先「核对数据」，在表格变化后重新预览。

### 在电脑上试算改价的影响

用一个只有单张工作表的 XLSX 副本练习。在 B1 输入 2，C1 输入 3，D1 输入 `=SUM(B1:C1)`，E1 输入 `=D1*2`，保持常规格式。在 TechCode 的「意图锁」中选 B1，改成 10 并预览。检查 D1 从 5 变为 13、E1 从 10 变为 26。可以取消，也可以确认另存，在表格软件里打开副本重算。

本机只试算普通数值、四则运算和简单 SUM 范围。无法确定输入时会显示「无法试算」。副本保留公式，清除受影响公式的旧缓存，不把估算值写入文件。日期、带前导零的编号和特殊格式保留原样。手机共享范围不包含普通数值编辑。

## 4. 需要时再打开的工具

- **对话分支**。从指定轮次分支，对照预览后只引用选中的结论。原始来源失效时先核实，必要时移除引用。
- **查找来源**。按空格分隔 2 至 5 个词查找同一来源，每词至少两个字。打开前会核对文件和范围。
- **视频**。手机点「接收并播放」后才取回原件。大文件需要时间，请保留连接。「保存到文件」导出到系统，清除应用缓存不会删除已导出的文件。桌面上的剪辑清单可保存选段和字幕，另存 WebM。声音定位只标出可能的声响，建议回听。
- **通话实验**。发送或保留摘要前核对文字。设备、音频驱动和模型都会影响体验，声响提示不能用于确认身份。

## English

### New in 3.1.7

- Update both devices. Open the mobile chat in History and expand earlier records for the same project. Manually named desktop chats remain separate.
- On Windows, start Skymouse and enable emergency stop for your trusted phone. In the phone's window session, request a stop, confirm and check for a host receipt. Disconnecting ends that session. Already delivered input cannot be undone. Check any uncertain result before retrying.
- Hide private content. Click Skymouse for all displays or right-click to select specific windows. Ask it to find a blank Calculator and press 4. If the window moves, a supported, unique, reachable control can be found again. An ambiguous or replaced target must be checked again. Use the stop key shown at the top. “What apps are open on my screens?” lists identifiable apps locally. Asking about screen contents may send a screenshot to your selected model.
- Use the Windows composer mic for live dictation, or choose + and Voice chat in an existing thread. With cloud transcription configured, the waveform icon starts local dictation. Review before sending. Switching away stops capture. Voice chat accepts 600 characters per entry. Install the matching Windows offline speech language first.
- Try local read-aloud and headphone interruptions with Ollama in English or Chinese. The next spoken reply listens for up to 15 seconds. The per-reply option follows each narration for up to 65 seconds. Say “stop” and review the text, or stop playback manually. Voice input cannot approve or execute actions.

### When only the first step ran

Suppose you asked to click Select in Character Map, then press 4 in Calculator. If one of two clicks was acknowledged, check both apps. A selected character can be replaced by the same character with no change in length. If the chat covered Calculator, move it aside and check whether 4 was entered. Request only the missing step. Sending the whole request again can repeat the first click.

[Try moving a window or covering a button](https://zeruik.top/en.html#openmouse) · [OpenMouse example](https://github.com/Zeruik/OpenMouse/blob/main/README.en.md)

Keep the computer connected, awake and running TechCode. Update both desktop and Android to 3.1 for these steps.

1. In Chat, ask “What can you do?” and then “What is the weather in Shanghai today?”. Only the second question needs a public lookup. You can turn automatic lookup off in settings. Cloud model requests are separate. A weather lookup uses a city name without accessing phone GPS. When asked about the current stable Python version, TechCode checks the official website snippets returned by Bing. It reports when the version cannot be verified. For time-sensitive public questions, the model can opt for one lookup using a fixed query. The decision applies to one message. Unrecognized topics stay in chat. If needed, ask to “search for” a few public keywords without including private details.

Ask “Weather in London tomorrow morning” for a forecast from 06:00 to 09:00 in local time. If the service omits a required hour, TechCode reports the gap. For a daily forecast, leave out the time of day.
2. In More, compare device IDs when two computers have the same name. In Work, check the computer, conversation and task before stopping a run. After reconnecting, check its receipt before retrying. You choose when to bring an offline draft into the composer.
3. Try the [sample deck](https://zeruik.top/samples/Atlas.pptx) on a copy. Select the picture on slide 2 by its object ID and [share that selection](review-3.0.md) with your phone. Compare moving 5 mm right or left from X = 40 mm. Return to the previous preview to compare X = 45 and 35 mm. Review the latest proposal on desktop, save a separate copy and check the title and slides 1 and 3. Select and share again if the original or access changes.
4. On desktop, a saved placement rule can preview up to 12 slides at a time. Check the selected objects and review linked spreadsheet data again after an edit. In conversation branches, review specific conclusions before citing them. Recheck unavailable sources.
5. [Video transfers](transfer-3.0.md) begin when requested. Saving a file exports a separate copy. Clearing the temporary cache keeps that export. Playback depends on your decoder. Listen before trusting an experimental sound marker. Voice features depend on the device and model.
6. A [private relay](private-link.md) is optional. Use a private network you manage and a trusted HTTPS gateway. It does not change website, update or model traffic.

7. On desktop, try a single-sheet workbook with general-format inputs B1 = 2 and C1 = 3. Use `=SUM(B1:C1)` in D1 and `=D1*2` in E1. Preview B1 = 10 and check the estimates for D1 (5 to 13) and E1 (10 to 26). The copy retains formulas and clears affected cached results. Recalculate in a spreadsheet application. Special formats, dates and padded identifiers stay read-only. Numeric input editing is desktop-only.
