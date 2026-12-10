# 贡献与提交规则 · Contribution & Commit Rules

本项目按“可验证、可回滚、可发布”的方式维护。提交前请先满足本文件的检查项。

## 提交信息

- 用一行简洁的摘要说明改动结果，例如 `Fix update fallback when the manifest is partial`。
- 需要背景时在空行后补充要点，每行一事；不要写与改动无关的内容。
- 摘要使用项目现有语言风格（英文动词开头或中文结果描述均可）。
- **不得添加任何工具或助手署名**（包括 `Co-Authored-By` 之类的共同作者尾注）。
- 不得包含个人姓名、邮箱、机器路径、令牌、密钥、聊天记录或用户数据。

## 分支与发版

- 日常开发提交到 `main`。
- 每个版本使用 `release/X.Y.Z` 分支承载发布提交，完成后合并：
  ```bash
  git checkout -b release/X.Y.Z
  git add -A
  git commit -m "TechCode X.Y.Z: <一句话概括>"
  git checkout main
  git merge --no-ff release/X.Y.Z -m "Merge branch 'release/X.Y.Z'"
  ```
- 标签使用**轻量标签**：`git tag vX.Y.Z release/X.Y.Z`，推送 `main` 与标签。
- 版本号必须同步：`package.json`、`package-lock.json`（仅顶层和 packages[""] 两处；不要改依赖版本）、`src/team.mjs`、`tools/desktop.iss`（`AppVersion`、`AppVerName`、`OutputBaseFilename`）、`CHANGELOG.md`。

## 提交前检查

```bash
node tools/check-parser.mjs   # 退出码 0
npm test                      # 全绿
npm run build                 # 构建通过
```

界面相关改动额外执行：

```bash
npm run package
node tests/wallpapers-desktop.mjs
node tests/surfaces-desktop.mjs
node tests/agents-desktop.mjs
node tests/chats-desktop.mjs
node tests/browser-desktop.mjs
```

## 不要提交

- `out/`、`build/`、`qa/`、`Data/`、日志与临时文件（均在 `.gitignore` 中）。
- 安装包、签名、密钥、令牌、凭据、个人壁纸、聊天记录、`preferences.json`。
- 内部施工与排查文档（`docs/upgrade-*.md`）。

## 发布资产

发布到 GitHub Releases 的资产必须齐全且可验证：各平台安装包、同名 `.sig`、`SHA256SUMS.txt`、`TechCode.json` 与 `TechCode-desktop.json`。签名使用官方 Ed25519 私钥，不允许跳过验签。

## English summary

- One-line commit summaries; optional body; **never add tool/assistant attribution**.
- Day-to-day work on `main`; each version through `release/X.Y.Z`, merged with `--no-ff`; lightweight `vX.Y.Z` tags.
- Sync the app version and only the two root lockfile fields. Never replace dependency versions when bumping the app. Update `CHANGELOG.md`.
- Run `check-parser`, `npm test` and `npm run build` before committing; run the desktop suites for interface changes.
- Never commit build outputs (`out/`, `build/`, `qa/`), user data, credentials, keys, installers or internal upgrade notes.
- Releases carry all platform installers, matching `.sig` files, checksums and signed update manifests. Never bypass signature verification.
