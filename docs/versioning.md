# TechCode 版本与发布

版本采用 `主版本.次版本.修订号`。大迭代进入下一个主版本，例如 2.0.0。新功能迭代增加次版本，例如 1.9.0。只修复缺陷时增加修订号，例如 2.0.1。已公开版本的安装包保持不变。

## 发布前检查

1. 在独立资料目录测试升级、保留数据和卸载。运行单元测试及桌面回归，检查不同系统主题和缩小窗口后的界面。
2. 从同一份提交构建 Windows x64、Linux x64、macOS Intel、Apple Silicon、统信 UOS V20 桌面 x64 和银河麒麟 V10 SP1 桌面 x64 安装包。Linux 构建先运行 `bash tools/linux-pty.sh`，打包后运行 `bash tools/test-linux-desktops.sh`。两种国产桌面包共用 techcode 软件包名，CI 在对应用户空间中加载包内终端模块并测试 shell 输入输出与窗口调整。实机桌面和硬件需另行验收。发布者为每份文件的版本、平台和 SHA-256 摘要签名。
3. 运行 `node tools/release-feed.mjs`。公开发布安装包、单独的签名、`SHA256SUMS.txt` 和经过签名校验的 `TechCode.json`。四个标准平台继续使用原有的更新清单结构，两个发行版专用包同时列入 SHA256SUMS.txt 并分别签名。从一个较早的客户端重新下载验证。
4. 不要提交签名私钥、证书密码、模型密钥、用户数据或个人壁纸。Windows 发布者若已持有可信的 Authenticode 代码签名证书，可为 Inno Setup 配置名为 `TechCodeSign` 的 Sign Tool 并启用 `/DTechCodeSign`，为安装器和卸载器签名。在签名前还应使用受控发布流程签署应用可执行文件。系统信誉检查由 Windows 管理。
5. 从同一候选提交收集本轮 [迭代验收证据](iteration-loop.md)，有缺项先补验，不用模拟替换真实入口，不替换已发布的安装包。

官方来源为 [TechCode Releases](https://github.com/Zeruik/TechCode/releases)。用户可在「帮助与版权」中查看安装版本、更新选项和最近的检查结果。
