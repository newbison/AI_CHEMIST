# AI Chemist 2.0（webapp_next）

从客户 VOC 到研发决策报告的**纯静态**应用：Next.js 静态导出 → GitHub Pages；浏览器直连 DeepSeek（自带 Key，BYOK）；专利真值来自 `data/patents.json`（打包进 JS，无网络请求）。

> 需求与设计见 `../docs/rewrite/01-requirements-summary.md`、`../docs/rewrite/02-nodejs-rewrite-prd.md`（v1.1）。

## 本地开发

```bash
cd webapp_next
npm ci
npm run validate:patents   # 校验专利真值库
npm run dev                # http://localhost:3000
npm test                   # vitest
npm run build              # 静态导出到 out/
```

本地模拟 GitHub Pages 子路径：`NEXT_PUBLIC_BASE_PATH=/ai-chemist npm run build`。

## 上线（GitHub Pages）

1. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**（只点一次）。
2. push 到 `main` / `master`（改动 `webapp_next/**` 或 workflow 时触发）。
3. Actions 跑 `validate:patents → npm run build → deploy-pages`，站点地址：`https://<user>.github.io/<repo>/`。
4. 打开站点，首次会弹「DeepSeek API Key」设置框，粘贴 Key 即可使用。

无需任何 Secrets / 环境变量 —— Key 只保存在使用者浏览器 `localStorage`（不勾"记住"则仅当前标签页会话），只会发往 `api.deepseek.com`。

## 目录

| 路径 | 说明 |
|---|---|
| `app/` | 根布局（含生产 CSP）、首页 |
| `components/` | Header / Home / SearchDemo / SettingsDialog / Footer |
| `lib/` | `llm`（浏览器直连 + SSE 解析）、`patents`（真值检索）、`guards`（反编造守卫）、`settings`（BYOK）、`i18n`、`errors`、`selfcheck` |
| `data/patents.json` | 真实专利真值库（主题隔离，每条带 source_url） |
| `scripts/validate-patents.mjs` | 数据结构与来源校验（CI 门禁） |
| `tests/` | Vitest 单元测试 |

## 扩充真值库

用 agent 侧检索核实真实专利 → 追加到 `data/patents.json` 对应 `topics[].patents`（新主题则新增 topic + `strong_keywords`）→ `npm run validate:patents` 通过后提交即可。
