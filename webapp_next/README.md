# AI Chemist 2.0（webapp_next）

从客户 VOC 到研发决策报告的**纯静态**应用：Next.js 静态导出 → GitHub Pages；浏览器直连 DeepSeek（自带 Key，BYOK）；专利真值来自 `data/patents.json`（打包进 JS，无网络请求）。

> 需求与设计见 `../docs/rewrite/01-requirements-summary.md`、`../docs/rewrite/02-nodejs-rewrite-prd.md`（v1.1）。

## 本地开发

```bash
cd webapp_next
npm ci
npm run validate:patents   # 校验专利真值库
npm run validate:prompts   # 校验 skill 参考材料（prompt 内嵌）是否最新
npm run dev                # http://localhost:3000
npm test                   # vitest
npm run build              # 静态导出到 out/
```

本地模拟 GitHub Pages 子路径：`NEXT_PUBLIC_BASE_PATH=/ai-chemist npm run build`。

## 报告生成与导出（Phase 2）

- 18 节报告模板（`rd-portfolio-rd-intelligence/templates/final_report_template.md`）**原样沿用**，prompt 由旧后端 `prompt_builder.py` 移植（`lib/prompts/report.ts` + `skill-reference.generated.ts`）。
- 4 段流式：§1–5 / §6–8 / §9–12 / §13–18，每段独立调用（`max_tokens=2400`），缺章节自动续写一次，单段失败可只重试该段。
- 引用校验：报告中出现的专利号必须 ⊆ 已勾选专利，否则页面标红（`lib/report/verify.ts`）。
- 导出全在浏览器完成：Word（`docx`）、PPT（`pptxgenjs`）、Markdown；`docx`/`pptxgenjs` 动态 import，不进首屏包。
- 修改 `rd-portfolio-rd-intelligence/` 或 `patent-xy-extraction-skill/` 后执行 `npm run build:prompts` 重新生成内嵌参考材料（CI 用 `validate:prompts` 门禁）。

## 上线（GitHub Pages）

1. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**（只点一次）。
2. push 到 `main` / `master`（改动 `webapp_next/**` 或 workflow 时触发）。
3. Actions 跑 `validate:patents → npm run build → deploy-pages`，站点地址：`https://<user>.github.io/<repo>/`。
4. 打开站点，首次会弹「DeepSeek API Key」设置框，粘贴 Key 即可使用。

无需任何 Secrets / 环境变量 —— Key 只保存在使用者浏览器 `localStorage`（不勾"记住"则仅当前标签页会话），只会发往 `api.deepseek.com`。

## 目录

| 路径 | 说明 |
|---|---|
| `app/` | 根布局（含生产 CSP）、首页、全局样式（含 `.markdown-body` 报告排版） |
| `components/` | Header / Home（4 屏状态机）/ InputStep / PatentsStep / **ReportStep**（屏 4）/ SettingsDialog / WorkflowProgress / SearchDemo / Footer |
| `lib/` | `llm`（浏览器直连 + SSE 解析）、`patents`（真值检索）、`scoring`、`search`、`voc`、`doc`（Phase 3）、`guards`（反编造守卫）、`settings`（BYOK）、`i18n`、`errors`、`download`、`selfcheck` |
| `lib/report/` | `sections`（18 节模板 + 4 段分组 + 完整性判定）、`generate`（4 段流式 + 续写 + 单段重试）、`verify`（引用校验） |
| `lib/prompts/` | `report.ts`（system/user/分段/续写 prompt）、`voc.ts`、`skill-reference.generated.ts`（构建产物，勿手改） |
| `lib/export/` | `markdown.ts`（块/行内解析）、`docx.ts`（Word）、`pptx.ts`（PPT） |
| `data/patents.json` | 真实专利真值库（主题隔离，每条带 source_url） |
| `scripts/validate-patents.mjs` | 数据结构与来源校验（CI 门禁） |
| `scripts/build-skill-reference.mjs` | 生成/校验 prompt 内嵌的 skill 参考材料 |
| `scripts/preview.mjs` | 本地模拟 Pages 子路径预览 |
| `tests/` | Vitest 单元测试 |

## 扩充真值库

用 agent 侧检索核实真实专利 → 追加到 `data/patents.json` 对应 `topics[].patents`（新主题则新增 topic + `strong_keywords`）→ `npm run validate:patents` 通过后提交即可。
