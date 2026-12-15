# 代码模式中的「让 AI 运行」

1. 在代码模式打开信任的项目，保存要运行的 Python 或 JavaScript 文件。点击编辑器中的星光按钮，或用顶部「运行 → 让 AI 运行」。
2. 核对工作目录、入口文件、解释器来源和命令。程序用当前系统账户运行，可能读写文件、连接网络。取消不会运行代码。只选择你信任的工程和解释器。
3. 没有打开文件且找到多个入口时，可以自行选择，或点「让 AI 选择入口」。后者会调用界面显示的模型，云端可能计费。模型只收到编号、运行时类别、入口类型、可用性和未核实依赖数，不收到命令、源码、目录或终端记录。它只推荐已有的编号。你仍需点击「确认运行」。
4. 终端显示程序输出与退出码。点击文件名回看命令和工作目录。退出码 0 表示程序正常结束，成果仍需自己核对。点「停止」后等待进程退出。停止无法撤销已发生的写入。点「重试」会重新预览。

文件或解释器变化时，请重新核对。此入口优先使用已选择或在项目中发现的解释器，不会自动安装依赖。对 Node 项目的依赖仅检查本地目录线索，工作区提升、链接和自定义解析方式可能需要手动核对。Python 依赖清单仅供定位。看不到解释器、缺少模块或需要指定脚本时，用 F5 选环境或请求 Agent 检查。F5、自定义命令和普通交互终端仍可独立使用。

## Run with AI

Open a trusted project in Code, save a Python or JavaScript file, then choose **Run → Run with AI**. Check the folder, entry point, interpreter and command. The program runs with your OS account and may access files or the network. Cancel before confirmation to leave it untouched.

When several entries are available, you can choose one or ask the displayed model to select a number. This optional request may incur a provider charge. It contains only coarse entry types, runtime types, availability and unresolved dependency counts. It omits source text, paths, commands and console output. A suggestion cannot start a program. Choose **Confirm and run** to launch.

Expand the file name above the terminal for the command and working folder. A zero exit code reports a normal exit. Check the actual output too. Stop waits for process termination and cannot undo completed writes. Retry reopens the preview. Use F5 for other runtimes, interpreter settings, custom commands and environment diagnosis. Dependency hints are local checks only. No packages are installed automatically.
