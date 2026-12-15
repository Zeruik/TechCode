# TechCode 3.0 · 直连模型核对记录

2026-12-15 更新。内置目录只给直连端点提供候选名称与保守能力说明。账户刷新有结果时优先显示服务商给出的列表、上下文、图像和推理能力。站点展示的型号、所在地区、可用额度、账户授权和实际计费是不同信息。此表未验证任何人的付费额度。

| 服务 | 已核对的变化与限制 | 公开依据 |
| --- | --- | --- |
| OpenAI | 保留 Astra 和 Sol，补入 Terra、Luna 与可用档位。Astra 不显示关闭思考。 | [模型](https://developers.openai.com/api/docs/models) · [Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) |
| DeepSeek | 两个历史 Flash 名称由服务商作为兼容旧名处理，V4 Pro 不声明支持图片。 | [模型与接口](https://api-docs.deepseek.com/quick_start/pricing) · [思考模式](https://api-docs.deepseek.com/guides/thinking_mode) |
| 智谱 | 补入 GLM-5.3-Flash 与 FlashX，5.4 和 5.3 系列按其文档区分图像输入。 | [5.4](https://docs.bigmodel.cn/cn/guide/models/glm-5.4) · [Flash](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash) |
| Kimi | 补入 K3.1 Pro Highspeed 和 K3。K2.6 的可用性取决于账户，旧对话保留原 ID。 | [型号与下线说明](https://platform.kimi.com/docs/models) · [推理强度](https://platform.kimi.com/docs/guide/use-reasoning-effort) |
| MiniMax | 补入 M4 Highspeed。高速版须按量付费，直连使用中国区端点，实际可用性取决于该区账户。 | [产品目录](https://platform.minimax.io/docs/guides/models-intro) · [接口](https://platform.minimax.io/docs/api-reference/text-anthropic-api) |
| MiMo | 补入 2.6 Pro Ultraspeed。已下线的 2.5 对话需用户选择新型号。 | [型号](https://mimo.mi.com/docs/quick-start/model) · [更新](https://mimo.mi.com/docs/zh-CN/updates/model) |
| Claude | 补入 Fable 5.2 和 Haiku 5.5。按接口支持范围提供独立思考档。 | [目录](https://platform.claude.com/docs/en/about-claude/models/overview) · [档位](https://platform.claude.com/docs/en/build-with-claude/effort) |
| xAI | 4.7 和 4.6 的窗口上限为 500,000，长上下文可能另行计价。 | [4.7](https://docs.x.ai/developers/models/grok-4.7) · [4.6](https://docs.x.ai/developers/models/grok-4.6) |

选中模型和近期常用模型优先显示。预览、旧名、接近下线和已下线的状态保留独立分组。离线或被限流时，可查看上次成功刷新的日期。用户自配地址、本地模型和中转站沿用原目录。服务商是否接受某个工具或档位，还取决于具体账户、调用接口和服务商的最新规则。

## English

The desktop directory distinguishes documented model IDs, models returned by an account, and models selected in existing conversations. A listing does not guarantee regional access, billing eligibility, tool support, or a successful inference. TechCode keeps the last successful account list when offline, and does not substitute a billed model. Local and custom endpoints keep their original order and settings. The links above document the direct-provider reference snapshot.
