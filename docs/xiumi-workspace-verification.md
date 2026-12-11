# 秀米制稿与三页浏览验收

基线为 d178792。此记录对应 feature/xiumi-workspace 开发候选。Windows 桌面、隔离配置、本机 Ollama qwen3.5:4b、8192 上下文。

| 用户操作 | 实际结果与证据 |
| --- | --- |
| 新配置发送“帮我做个秀米推文” | 自动匹配内置技能，实际写入 UTF-8 Markdown。用最终候选重新生成了《周末观察笔记：在喧嚣中寻找内心的秩序感》，两个二级标题。 |
| 在秀米官方网站重开本地稿 | 在 TechCode 内置浏览器的访客编辑器点“更多 → 导入Word/Excel/Markdown”，选取生成文件，读回标题和全部小标题。文件通过桌面验收工具选择。点保存显示“登录以后才可以保存图文”。账号内保存、重新打开和手机预览待验。 |
| Qwen 打开资料、排版、核对三个测试页 | 首轮缺网址；随后复现资料页被误写、排版页写错且模型宣告完成。修复后明确指定的资料页和核对页限制写入，标签返回职责。再次实测切五次前台，资料页 A 的标记 ALPHA-471 被写入 B，B 仅保存一次，A、C 零次点击。Qwen 读到 C 的 CHARLIE-693。 |
| 三个相同 URL，同编号控件，前台切换 | 独立 Electron 回归中让 A 等待，B 在 A 放行前已保存。切前台四次，重载核对 A、B 值各自保留；旧控件和跨标签引用被拒绝。 |
| 同一轮 Qwen 在真实站点查资料、排版、重开云草稿 | 尚未验收。上述三页 Qwen 试验使用受控站点。 |

复验入口为 npm test 与 Electron 运行 tests/browser-isolation-electron.mjs。自然语言制稿、实际切页和站点导入记录保留在本机 QA 目录。默认技能可以在插件与技能中关闭。用户自行选择上传文件，网站登录与公开发布独立。

The bundled skill creates an editable local Markdown draft. Import it from More → Import Word/Excel/Markdown in Xiumi. The guest import was verified in the desktop app. Saving and reopening an account draft requires signing in.
