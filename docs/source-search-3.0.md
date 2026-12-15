# 本地查找来源 / Find sources locally

在项目对话的「记忆与上下文」里展开「查找来源」，勾选要读的目录。默认用输入的子串查找。勾选「包含常用近义词」可跨中英文找少量术语。选择结果后核对原文和版本，再决定是否引用。关闭检索会丢弃本次检索的引用标识。原文改动、项目改变或撤销授权后需要重查。未搜完时应按部分结果处理。

Open the memory panel in a project conversation and expand Find sources and choose the folders to read. Search uses substrings by default. The optional glossary covers a small set of Chinese and English terms. Inspect the matching line and version before quoting. Closing the view invalidates the search references. Search again after changing a source, project or permission. A partial result can omit valid matches.

## 可复现实验 / Reproducible example

在仓库根目录运行 `node tests/source-bench.mjs`。脚本生成临时样本，输出 `qa/bench-*/dataset.json` 与 `results.csv`。实际扫描文件，未调用模型或网络，无持久化向量库。数据集摘要为 `3d8af213eca3be14fd49f31830abca08e6bff72af6661bb6a197d9e7288becb4`。

Run the command above from the repository root to recreate the fixture and raw results locally. Each of three sizes has 11 positive queries and four with no matching source, in two rounds with the search modes reversed. Results below are from Windows 11 x64, i7-12700H, 16 GB, Node 22.23.2. Another desktop workload was active. Times are nearest-rank milliseconds across 30 searches per cell. Process peak RSS includes synthetic file generation and earlier sizes.

| 文件数 / files | 子串 / substring P50 · P95 | 词表 / glossary P50 · P95 | Node peak KiB |
| ---: | ---: | ---: | ---: |
| 16 | 41.6 · 77.0 | 45.6 · 78.7 | 48,256 |
| 128 | 286.9 · 379.2 | 289.9 · 349.8 | 51,588 |
| 1,024 | 2,384.9 · 2,612.4 | 2,358.5 · 2,572.1 | 59,780 |

- 子串命中 24/66。另有 12 条无关结果来自英文标识符中的连续字符。若在源码里找半个标识符，保留这个行为有用。
- 词表命中 60/66。改进英文词边界前后，额外误匹配从 18 条降到 0 条。24 次无答案查找中有返回的次数从 6 降到 0。两轮均漏掉「降噪」对应的「把噪声影响降到最低」。
- Substring search found 24 of 66 expected sources and 12 unrelated identifier fragments. Glossary mode found 60 of 66. Checking word boundaries removed 18 false matches in this fixture, including six empty-answer failures. The missing paraphrase is still outside the glossary. The 15 fixed queries measure regression on this sample only.
