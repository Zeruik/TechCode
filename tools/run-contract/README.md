# 任务阶段判定的独立对照

生产程序继续使用 [JavaScript 任务投影](../../src/run-projection.mjs)。此目录是离线实验，不会随用户的任务调用编译器、连接网络或申请权限。应用运行、安装和更新均不需要 Rust、WebAssembly 或 Rattle。

## 先确定允许发生什么

每次判定只接受三个离散输入，即当前阶段、动作和原因。输出为下一阶段，或者拒绝。独立表 [cases.mjs](cases.mjs) 明列 28 种允许的组合。另给每个输入加入一个无效标签，一共检查 11 × 11 × 10 = 1,210 种情况。实际日志还必须满足任务和轮次归属、时序、代数、操作编号去重和证据格式等约束。

| 场景 | 必须观察到的结果 |
| --- | --- |
| 核对中收到明确通过 | 进入完成 |
| 核对中收到尚未确认的外部效果 | 不能通过。有效的失败事件可转为待核对 |
| 已发出停止，随后收到迟到的成功 | 拒绝成功。只能走停止或待核对的终结路径 |
| 已经结束，任何下一事件 | 拒绝，保持原记录 |
| 任务号不符、轮次改变或旧请求重复送达 | 完整日志检查拒绝。三标签判定本身看不到身份信息 |

[候选契约](src/lib.rt) 独立表达这些阶段规则。参考 [Rattle 项目](https://github.com/anthropics/rattle)、[契约与证明指南](https://github.com/anthropics/rattle/blob/main/rattle/docs/GUIDE.md) 和 [构建说明](https://github.com/anthropics/rattle/blob/main/rattle/README.md)。本机没有能运行其原生检查器的 Linux 环境。Bazel 目标、AnTT 证明入口和契约写法都还需在兼容环境中编译核实。不得把这里的结果称为 Rattle 编译、形式证明或应用级安全保证。

## 本地复验

在仓库根目录使用 Node 22。第一条命令无需 Git 历史或编译器。第二条对照当前判定表和当前日志投影。

```sh
node --test tests/run-contract.test.mjs
node tools/run-contract/compare.mjs
```

可选对照只接受已在本地核验的工具和历史。以下命令使用示意路径。缺少旧对象时去掉 `--baseline`，不要换成别的提交来复用本文数据。

```sh
node tools/run-contract/compare.mjs --baseline
node tools/run-contract/compare.mjs --baseline --rustc /absolute/path/to/rustc
```

- `--baseline` 读取本地提交 `20f7fbd` 的旧投影模块，运行前检查固定 Git 对象与 SHA-256。源码归档或浅克隆可能没有该对象。
- `--rustc` 需可信 Rust 编译器及 `wasm32-unknown-unknown` 标准库。参见 [Rust 官方发行包及签名说明](https://forge.rust-lang.org/infra/other-installation-methods.html)。测试机使用 1.85.1 的独立工具目录。脚本不安装依赖。
- [对照脚本](rust-shadow.mjs) 仅提取契约中只包含整型比较和条件分支的函数体，为它生成 Rust 调用入口，并在临时目录生成零导入的 Wasm 模块。测试结束不保留二进制。Rust 不检查 Rattle 的 `ensures` 或全函数义务。
- 先验证所有命名组合，再枚举三个无符号字节共 16,777,216 种输入。只允许表中 28 个三元组输出对应值，其他一律返回 255。此穷举只覆盖有限的阶段决策，不覆盖事件到达顺序、文件系统、进程崩溃、外部操作或模型能力。

## 2027-01-01 复验

Windows x64，Node 22.23.2。独立运行三次，每进程热身 6 轮，计时 31 轮，交替执行顺序。下表为三个进程各自批内均摊耗时分位数的中位数。样本包含等待、恢复和完成事件，日志使用 UUID 形状的标识、时间及末尾证据字段，事先经过 JSON 往返。计时排除解析、磁盘、UI、模型推理和编译。

| 合成日志长度 | 旧版 JS P50 / P95，微秒 | 候选 JS P50 / P95，微秒 | P50 降低 |
| --- | ---: | ---: | ---: |
| 8 | 2.033 / 2.197 | 1.253 / 1.315 | 38.4% |
| 132 | 31.961 / 34.304 | 18.081 / 19.350 | 43.4% |
| 1,028 | 247.663 / 267.025 | 138.850 / 151.446 | 43.9% |

按现有规则复核旧版，1,210 个命名组合中有 143 个判定不符，其中 8 个会错误进入完成。候选的阶段判定和完整单步投影均与表一致。三个进程的 Rust 对照都穷举通过，生成相同的 443 字节模块。使用相同的字符串输入和输出，单次判定的 P50 / P95 为 JS 7.7 / 8.2 纳秒、Rust 经 Wasm 边界 21.9 / 23.4 纳秒。这里计入了标签转换，不能用于比较两种语言的一般性能。

保留 JS。它在回放时只复用内部私有累加器，外部单步接口仍保留原状态。切换到 Wasm 会增加此调用路径的开销。后续只有在原生检查通过、差异为零且同一业务负载收益明确时再评估替换。

| 离线输入和中间产物 | SHA-256 |
| --- | --- |
| 候选契约，换行统一为 LF | `627df7edc4de6e3ab3b15fd54dcad8f05f43f2d4bb5cf27160798d9a707df2c1` |
| Rust 对照源码 | `38d725785cb76c4b1e629b4853e98a9ae18769fd2d0b6d898960baa514f8c00e` |
| Wasm | `dcf83dde3fd42c2d2d5e0a453958dcf3e9dea864e36c69d3a77c2c35ab97cfa0` |

## Scope in English

TechCode keeps its JavaScript runtime. This optional offline comparison checks a finite decision table and replays synthetic journals. The Rust build exercises only the integer function body through a temporary WebAssembly module. Native Rattle compilation and proof checking remain unverified. The timings describe isolated replay and decision costs, with no desktop, device or model latency included.
