# 模型与语音连接 / Models and speech

在「模型连接」中选平台，输入该平台的密钥，再点「保存并验证」。验证只读取目录。无法获取目录时，可手填模型 ID 使用。请使用与表中地区和 API 产品对应的账户。订阅套餐或其他地区的密钥可能不适用。

In **Model connections**, choose a provider, enter its own key and verify it. Verification reads the model list. You can enter a model ID manually if discovery fails. Use a key for the listed API and region. Subscription plans and other regions may use different endpoints.

| 平台 / Provider | 对话接口 / Chat endpoint | 语音输入、朗读 / STT, TTS |
| --- | --- | --- |
| [OpenAI](https://developers.openai.com/api/docs/models) | `api.openai.com/v1/responses` | [GPT-Transcribe](https://developers.openai.com/api/docs/guides/speech-to-text), [Realtime](https://developers.openai.com/api/docs/guides/realtime-conversations) |
| [DeepSeek](https://api-docs.deepseek.com/updates/) | `api.deepseek.com/anthropic/v1/messages` | [ASR](https://api-docs.deepseek.com/guides/asr/), [TTS](https://api-docs.deepseek.com/guides/tts/) |
| [智谱 GLM](https://docs.bigmodel.cn/cn/guide/models/glm-5.4) | `open.bigmodel.cn/api/paas/v4/chat/completions` | [GLM-ASR](https://docs.bigmodel.cn/api-reference/模型-api/语音转文本), [GLM-TTS](https://docs.bigmodel.cn/api-reference/模型-api/文本转语音) |
| [Kimi](https://platform.kimi.com/docs/guide/kimi-k3-1-pro-quickstart) | `api.moonshot.cn/v1/chat/completions` | — |
| [MiniMax](https://platform.minimax.cn/docs/api-reference/text-anthropic-api) | `api.minimax.cn/anthropic/v1/messages` | [ASR](https://platform.minimax.cn/docs/api-reference/speech-to-text), [Speech](https://platform.minimax.cn/docs/api-reference/speech-t2a-http), [音色 / Voices](https://platform.minimax.cn/docs/api-reference/voice-management-get) |
| [小米 MiMo](https://mimo.mi.com/docs/en-US/quick-start/model) | `api.xiaomimimo.com/v1/chat/completions` | [ASR](https://mimo.mi.com/docs/en-US/quick-start/usage-guide/audio/Speech-Recognition), [TTS](https://mimo.mi.com/docs/en-US/api/audio/tts-post) |
| [Anthropic Claude](https://platform.claude.com/docs/en/build-with-claude/thinking) | `api.anthropic.com/v1/messages` | — |
| [Grok](https://docs.grok.com/developers/model-capabilities/text/reasoning) | `api.x.ai/v1/chat/completions` | [STT](https://docs.grok.com/developers/model-capabilities/audio/speech-to-text), [TTS / Voices](https://docs.grok.com/developers/model-capabilities/audio/text-to-speech) |
| 中转站 / Relay | `https://…/v1/chat/completions` | — |
| 本机 / Local | Ollama / OpenAI-compatible loopback | — |

## 中文

- **目录与能力**　开启自动更新后，TechCode 在启动时和运行期间检查已配置平台的目录，通常每周刷新。列表优先显示 GPT Astra，再参考平台给出的日期和预设顺序。列表中的模型不一定有访问权限或支持所有工具。思考、图片和上下文优先参考目录，缺失时按已知规格或保守估计处理。
- **中转站**　填入 HTTPS 基础地址，例如 `https://relay.example/v1`。不同地址分别保存密钥。可选本机加密记住或仅本次使用。换地址会开始新对话。站点可见请求内容，请只使用可信服务和专用密钥。确认模型接受图片后再勾选图片选项。
- **协作**　主 Agent 默认可在同平台分派任务并选择头像。在「Agent 协作」中更换子 Agent 平台后再保存。该平台会收到任务、项目路径和读取的资料。子 Agent 必须使用可用的思考档位，不能关闭思考或使用最低档。主 Agent 无权更换你选定的平台。
- **本机**　模型需预先安装并启动服务。Ollama 可按内存、模型大小和 CPU 调整批量、线程及默认上下文。手填上下文优先。GPU 层数留空由 [Ollama](https://github.com/ollama/ollama/blob/main/docs/faq.mdx) 分配，0 仅用 CPU。调优可关闭，不修改系统或驱动，速度和容量受硬件限制。
- **语音**　在「设置 → 语音」分别选择转写和朗读。云端请求仅在录音或朗读时发送音频或文字，可能产生费用。打开语音设置且启用自动更新时，MiniMax 和 Grok 可刷新音色目录，也可手动刷新。其余已接入平台采用内置音色表。表中的「—」表示 TechCode 尚未接入该平台的语音接口，仍可选择其他平台或系统朗读。

## English

- **Discovery**　With automatic updates enabled, TechCode checks configured providers at startup and periodically, usually refreshing weekly. GPT Astra comes first, then provider dates and preset order. A listing does not guarantee access or tool support. Reasoning, vision and context settings use reported capabilities, known specifications or conservative estimates.
- **Relays**　Enter an HTTPS base URL such as `https://relay.example/v1`. Each URL has its own key, encrypted locally or held for the session. Switching URLs starts a new chat. Relays can read requests. Use trusted services with dedicated keys. Enable images only for models that accept them.
- **Teams**　By default the lead can delegate on the same platform and choose an avatar. To switch worker providers, choose one in the team settings and save. It receives assignments, project paths and data read by workers. Workers need a supported reasoning level above off or minimal. The lead cannot change your provider choice.
- **Local models**　Install models and start the local server first. Ollama tuning adjusts batch size, threads and default context for RAM, model size and CPU. Explicit context settings take priority. Leave GPU layers blank to let [Ollama](https://github.com/ollama/ollama/blob/main/docs/faq.mdx) place the model, or use 0 for CPU only. Tuning is optional and never changes drivers or system settings. Speed and capacity depend on hardware.
- **Speech**　Select transcription and playback separately under **Settings → Voice**. Recording and playback can send audio or text to the selected provider and incur charges. MiniMax and Grok can refresh voice lists automatically when the panel opens or manually. Other supported providers use bundled voices. A dash means TechCode has no speech integration for that provider. Another provider or system playback can still be selected.

## 老对话与型号变更 / Model changes

2026-12-18 核对直连目录时，部分 [Kimi 老型号](https://platform.kimi.com/docs/models) 只对原有账户开放，部分已停用。[OpenAI 的下线时间表](https://developers.openai.com/api/docs/deprecations)对型号和快照分别生效。旧对话保留原始 ID。看到「即将下线」或「已下线」时，请刷新账户目录，选定要使用的型号后再继续。内置参考无法证明你的账户有权限或余额。

The desktop reference was checked on December 18, 2026. [Kimi](https://platform.kimi.com/docs/models) restricts some older IDs to existing accounts. [OpenAI](https://developers.openai.com/api/docs/deprecations) lists specific names and snapshots by retirement date. The original ID stays in history. Refresh your account list and choose your replacement. Reference entries do not establish entitlement or credit.
