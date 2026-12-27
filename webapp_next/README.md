# AI Chemist 2.0（webapp_next）

从客户 VOC 到研发决策报告的**纯静态**应用：Next.js 静态导出 → GitHub Pages；中英双语（自动识别浏览器语言 + 顶栏切换）；浏览器直连 DeepSeek（自带 Key，BYOK）；专利真值来自 `data/patents.json`（4 个主题共 55 篇，均含摘要 / 权利要求 / 说明书节选，打包进 JS，无网络请求）。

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

> `npm run dev` / `npm run build` 会自动执行 `predev` / `prebuild`：把 pdfjs 的 worker 复制到 `public/pdf.worker.min.mjs`（不入库，`.gitignore` 已忽略）。

## 内部资料导入（Phase 3 · 屏 3，FR-04）

- 支持 **PDF / Word(.docx) / TXT / Markdown**；**全部在浏览器内解析**（`pdfjs-dist` legacy 构建 / `mammoth` / `TextDecoder` 含 GB18030 回退），文件不上传；单个文件 ≤ 10MB，提取文本 ≤ 40,000 字符（超出截断并提示）。
- AI 分析（`lib/doc/analyze.ts::analyzeDoc`，非流式，60s 超时）：按 VOC 提取 `summary / xItems / yItems / insights`，宽松归一化（对象数组也能接住）；未配 Key / 调用失败降级为原文摘录，**不阻塞主流程**（屏 3 可跳过）。
- 产出作为 `SearchOutcome.doc`（`{name, analysis}`，≤ 4,000 字符）注入报告 prompt 的「用户上传的参考资料分析」段；**不写成专利记录**，也不参与 `assertRealPatent`。
- FR-03：未勾选任何专利时，只要有内部资料即可生成报告（`buildReportUserPrompt` 走零专利分支，禁止引用/编造专利号）。

## 历史记录（Phase 3 · FR-08）

- `lib/history.ts`：`localStorage` 键 `aichemist.history.v1`，保留最近 **10 份**会话（VOC、CTQ、选定专利号、报告全文、时间；另存内部资料以便恢复后重新生成）。
- 屏 4 生成成功自动写入；同一分析（VOC + CTQ + 所选专利 + 资料名）重复生成、或从历史恢复后重新生成时**更新原记录并置顶**，不堆积重复项。
- 首页显示「继续上次分析」卡片与历史列表（打开 / 删除 / 清空）；点击即恢复检索结果与报告全文，**不重新消耗 token**，无 Key 也可查看与导出。
- 存储损坏、隐私模式、配额不足均安全降级（配额满时逐条丢弃最旧记录）；不跨设备、不上传。

## 系统自检（Phase 3 · FR-11）

静态站没有 `/api/health`，所有检查在浏览器内完成（`lib/selfcheck.ts`）：

- `getStatus()` 同步快照：`version / buildTime / lastBuild / commit`（构建期注入 `NEXT_PUBLIC_BUILD_INFO`）、`llmConfigured`、`keyValid?`、`topics`、`patents`、`storeOk / storeIssues`（浏览器端按与 CI `validate:patents` 相同的规则重新校验 `data/patents.json`）、`storageOk`、`historyCount`。
- `probeKey()`：发一条 `max_tokens=1` 的最小请求验证 Key（`lib/llm.ts::testConnection` 返回结构化 `code`）；结果写入 `localStorage` 键 `aichemist.selfcheck.v1`（**只存 Key 指纹，不存 Key 本身**），12h 内命中缓存不重复请求，`force: true` 强制重检。401/402 → 无效，429/网络异常 → 无法确认（不等于 Key 无效）。
- 展示位置：**设置弹窗**内嵌 `components/SelfCheckPanel.tsx`（版本/构建时间、专利库、Key 状态 +「重新检测」、本地存储与历史条数、运行模式）；**页脚**显示版本/构建时间与状态点（真值库 / Key / 本地存储），随中英切换。
- 失败原因按错误码走 i18n（`sc.msg*`），英文界面不会出现中文提示；`storeOk=false` 时面板列出校验问题（最多 3 条）。

## 报告生成与导出（Phase 2）

- 18 节报告模板（`rd-portfolio-rd-intelligence/templates/final_report_template.md`）**原样沿用**，prompt 由旧后端 `prompt_builder.py` 移植（`lib/prompts/report.ts` + `skill-reference.generated.ts`）。
- 4 段流式：§1–5 / §6–8 / §9–12 / §13–18，每段独立调用（`max_tokens=2400`），缺章节自动续写一次，单段失败可只重试该段。
- 引用校验：报告中出现的专利号必须 ⊆ 已勾选专利，否则页面标红（`lib/report/verify.ts`）。
- 导出全在浏览器完成：Word（`docx`）、PPT（`pptxgenjs`）、Markdown；`docx`/`pptxgenjs` 动态 import，不进首屏包。
- PPT（`lib/export/pptx.ts`）：16:9 编辑式版式（墨绿封面 / 双栏目录 / 眉标标题 / 页脚页码）；正文按 12.5pt 舒适字号排版，分页依据「文本实测高度」而非固定条数，表格列宽按内容长度加权（短列保底不拆专利号）、行高按单元格换行数计算、跨页自动重复表头；保留行内粗体、有序列表编号与中文弯引号，注释块（blockquote）单独成块，小标题与后续内容绑定避免页尾孤行；目录页每项覆盖透明热区，点击 01–18 任意一项直接跳到对应章节首页（PowerPoint 内部超链接，放映与编辑态均可用，鼠标悬停显示章节名）。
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
| `components/` | Header / Home（4 屏状态机：input → patents → doc → report）/ InputStep / PatentsStep / **DocumentStep**（屏 3）/ ReportStep（屏 4）/ SettingsDialog / **SelfCheckPanel**（FR-11）/ WorkflowProgress / SearchDemo / Footer |
| `lib/` | `llm`（浏览器直连 + SSE 解析）、`patents`（真值检索）、`scoring`、`search`、`voc`、`doc`（重导出 `lib/doc/*`）、`history`（FR-08 历史记录）、`guards`（反编造守卫）、`settings`（BYOK）、`i18n`、`errors`、`download`、`selfcheck`（FR-11 系统自检） |
| `lib/doc/` | `parse.ts`（PDF/docx/txt/md 浏览器解析 + 限长）、`analyze.ts`（AI 分析 + 归一化 + 降级 + 注入格式化） |
| `lib/report/` | `sections`（18 节模板 + 4 段分组 + 完整性判定）、`generate`（4 段流式 + 续写 + 单段重试）、`verify`（引用校验） |
| `lib/prompts/` | `report.ts`（system/user/分段/续写 prompt）、`voc.ts`、`doc.ts`（内部资料分析 prompt）、`skill-reference.generated.ts`（构建产物，勿手改） |
| `lib/export/` | `markdown.ts`（块/行内解析）、`docx.ts`（Word）、`pptx.ts`（PPT） |
| `data/patents.json` | 真实专利真值库（主题隔离，每条带 `source_url`、公开号/申请号、`detail_text` 全文节选：摘要 / 发明人 / 权利要求 / 说明书；来自 Google Patents 全文页或 USPTO 授权公告 PDF） |
| `scripts/validate-patents.mjs` | 数据结构与来源校验（CI 门禁） |
| `scripts/build-skill-reference.mjs` | 生成/校验 prompt 内嵌的 skill 参考材料 |
| `scripts/copy-pdf-worker.mjs` | 复制 pdfjs worker 到 `public/`（predev / prebuild 自动执行） |
| `scripts/preview.mjs` | 本地模拟 Pages 子路径预览（含 `.mjs` MIME） |
| `tests/` | Vitest 单元测试 |

## 扩充真值库

用 agent 侧检索核实真实专利 → 追加到 `data/patents.json` 对应 `topics[].patents`（新主题则新增 topic + `strong_keywords`）→ `npm run validate:patents` 通过后提交即可。

全文抓取约定（Google Patents）：

- `patent_number` 用公开号（如 `CN119081598B` / `US10232093B2`），申请号另存 `application_number`；`source_url` 指向 `https://patents.google.com/patent/<公开号>/zh`（美国专利用 `/en`）。
- 美国专利说明书动辄 5–20 万字符：`detail_text` 保留完整摘要与权利要求，说明书保留前 12000 字符并在文内标注截断；外观设计专利（`USD…`）无摘要，`[Abstract]` 写「外观设计专利，无摘要」，权利要求为「The ornamental design for …」。
- `assignee`：美国专利按页面 Current Assignee 记为 `Solventum Intellectual Properties Company（原 3M Innovative Properties Company）`（2024 年 3M 医疗剥离后转至 Solventum）；原 KCI Licensing 的负压伤口治疗专利记为 `Solventum Intellectual Properties Company（原 KCI Licensing, Inc.）`（3M 于 2019 年收购 Acelity/KCI，现属 Solventum）。
- `detail_text` 固定格式：`[Abstract] …\n\n[Inventors] …\n\n[Assignee] …\n\n[Claims] …\n\n[Description] …`（`lib/prompts/report.ts::truncateDetail` 按预算截断 `[Description]` 之后的部分，前面原样保留）。
- 摘要同步写入 `snippet`；`title / publication_date / inventors` 以 Google Patents 页面为准；NPWT 主题中部分 USPTO 纯图像扫描 PDF 无内嵌文本层，其摘要/权利要求/说明书由页图像逐字识读转录（未用外部 OCR 软件），`verify_note` 内已逐条注明来源与核验方式。
