# PRD：AI Chemist 2.0 —— 全 Node.js 重写（GitHub Pages 纯静态版）

| 项 | 内容 |
|---|---|
| 文档版本 | **v1.1**（v1.0 → 部署形态由 Vercel/Zeabur 服务端改为 **GitHub Pages 纯静态 + 浏览器直连 DeepSeek**） |
| 日期 | 2026-12-25 |
| 状态 | **Phase 0 / 1 / 2 已完成；Phase 3 已完成文档导入 + 屏 3 + 历史记录 + 系统自检（2026-12-25）**：`webapp_next/` 可静态导出；**136 项单测通过**；`lib/{llm,json,voc,scoring,search,doc,history,selfcheck}.ts` + 屏 1（VOC 澄清/CTQ/搜索角度）+ 屏 2（真实专利勾选）+ **屏 3（浏览器端 PDF/docx/txt/md 解析 + AI 提取 X/Y/洞察，可降级/可跳过）** + 屏 4（4 段流式 18 节报告、引用校验、浏览器端 docx/pptx/md 导出）+ **历史记录（最近 10 份，首页"继续上次分析"，恢复不重新生成）** + **系统自检（设置弹窗面板 + 页脚状态，Key 12h 缓存探测、真值库重校验）** 已上线；**范围裁剪已确认：砍掉 Deep Search / Examiner；18 节报告模板与 prompt 原样沿用**；Phase 3 全部完成（含错误文案统一：`presentError`/`errorText` 单一映射）；待 push + 开启 Pages |
| 配套文档 | `docs/rewrite/01-requirements-summary.md`（需求总结） |
| 一句话 | 用 **Next.js 静态导出 + TypeScript** 重写现有站点：**只要一个 GitHub 账号**，push 即上线，免服务器、免环境变量、免第三方平台；DeepSeek Key 由使用者在浏览器里自带（BYOK） |

---

## 1. 背景与重写动因

### 1.1 现状（已核实）

| 项 | 现状 | 问题 |
|---|---|---|
| 后端 | Python / FastAPI，`webapp/backend` 共 ~9,979 行 | 依赖 pip / venv，`httpx` 等包装不上；大量历史包袱（8 级爬虫链、LLM 编造兜底）与铁律冲突 |
| 前端 | React 18 + Vite，7 个步骤组件 | 与后端分离，需分别构建 / 部署 |
| 运行时 | **Python 3.11 + Node 22 双运行时**（Dockerfile 装 Node 只是为了 `pptxgenjs`） | 构建慢、镜像大、部署链路长 |
| 部署 | Dockerfile + Zeabur + HF Spaces 三套配置 | 每种环境都要装一遍依赖，且都需要平台账号 |
| 数据 | `local_patents.json` 本地真值缓存（已按主题隔离） | 唯一可靠真值来源；读取逻辑需在新栈重写 |

### 1.2 重写目标（G1–G5）

| # | 目标 | 可衡量标准 |
|---|---|---|
| G1 | **单语言单代码库** | 全仓库只剩 TypeScript：UI + 业务逻辑 + 导出同一份工程 |
| G2 | **GitHub 一键上线** | **只需要 GitHub 账号**：push → GitHub Actions 自动构建 → GitHub Pages 上线；不需要 Vercel/Zeabur、不需要服务器、不需要任何环境变量 |
| G3 | **极少依赖** | 运行时依赖 ≤ 10 个；零原生编译模块；零数据库；零系统包；**零后端进程** |
| G4 | **能力不降级** | 4 屏主流程、9 步工作流、18 节报告、流式生成、Word/PPT 导出、中英双语全部保留 |
| G5 | **铁律不降级** | 真实专利不可编造、AI 只做分析、不爬虫不接专利 API、人工 Gate 全部保留 |

### 1.3 为什么"纯静态"可行（已实测）

| 依赖点 | 结论 | 依据 |
|---|---|---|
| 浏览器能否直接调 DeepSeek | ✅ **可以** | 实测 `OPTIONS` 预检 → `access-control-allow-origin` 回显任意来源、`access-control-allow-headers: authorization,content-type`、`access-control-allow-methods: POST`；带 `Origin` 的 POST 同样回显允许 |
| 文件解析 | ✅ 浏览器完成 | `pdfjs-dist` / `mammoth` 均为纯 JS/WASM |
| Word / PPT 导出 | ✅ 浏览器完成 | `docx`（`Packer.toBlob`）、`pptxgenjs` 均支持浏览器 |
| 专利真值 | ✅ 静态数据 | `data/patents.json` 构建时打进 JS 包，无需后端读取 |
| 会话状态 | ✅ 浏览器存储 | `localStorage`（历史 / 语言 / Key） |

> 唯一从"服务端持有 Key"变为"使用者自带 Key（BYOK）"。这换来了零后端、零费用、零运维，代价见 §11 风险表。

---

## 2. 范围

| 优先级 | 内容 | 说明 |
|---|---|---|
| **MVP（P0）** | 4 屏主流程：VOC 输入澄清 → 专利检索勾选 → （可选）文档导入 → 流式报告 + 导出；**GitHub Pages 自动部署**；**BYOK 密钥设置** | 一次完整走通"客户原话 → 可交付报告" |
| **P1** | 历史记录（本地）、专利库校验脚本、专利库扩充工作流 | 上线可用性必需 |
| **P2** | 可选服务端代理模式（团队共用一个 Key）、云端历史、Deep Search / Examiner 模块 | 按需再加 |
| **Non-Goals** | 爬虫、专利 API、付费库、多租户、LIMS 对接、自建服务器 | 与铁律 L3 冲突或不在本期 |

---

## 3. 用户与核心流程

用户与场景见需求总结 §2–§4。**页面状态机**（决定代码结构）：

```mermaid
stateDiagram-v2
    [*] --> settings: 首次打开无 Key
    settings --> input: 保存并测试 Key
    input --> clarifying: 点击"澄清 VOC"
    clarifying --> input: 回答澄清问题 → 生成 CTQ
    input --> patents: 生成搜索角度 + 检索（本地缓存）
    patents --> document: 勾选专利 → 下一步（可选上传资料）
    patents --> input: 返回修改 VOC
    document --> generating: 跳过 / 完成上传
    generating --> report: 流式生成完成
    generating --> generating: 某段失败 → 仅重试该段
    report --> document: 返回补充资料
    report --> [*]: 导出 docx / pptx
```

**前端状态**：`Step = 'input' | 'patents' | 'document' | 'report'`（与现有 `types.ts` 一致，迁移成本最低）+ 独立的 `SettingsDialog`。

---

## 4. 功能需求（FR）

> v1.1 起**没有 `/api/*` 路由**：原客服端调用的接口全部变成 `lib/*` 里的浏览器模块函数，由组件直接 `await` 调用。

### 4.1 FR-01 VOC 理解与澄清（P0）

| 编号 | 功能 | 实现模块 | 说明 |
|---|---|---|---|
| FR-01.1 | VOC 澄清提问 | `lib/voc.ts::clarifyVoc()` | 输入原始 VOC + 背景，返回 3–5 个澄清问题（含选项、允许自定义） |
| FR-01.2 | 合成量化 VOC（CTQ） | `lib/voc.ts::enrichVoc()` | 把"原话 + 用户回答"合成为含指标/目标值/测试方法的 CTQ 文本 |
| FR-01.3 | 生成搜索角度 | `lib/voc.ts::strategies()` | 返回 3–5 个搜索角度：`{angle, query, rationale}`（中英） |
| FR-01.4 | VOC 灵感推荐（可选） | `lib/voc.ts::ideas()` | 从行业/产品线生成候选 VOC 列表 |

**验收标准**
- 输出严格通过 zod schema 校验；**一次失败自动重试 1 次**，再失败则返回 `fallback_keywords` 纯文本降级，不抛到界面。
- 未配置 Key 时先弹设置框（不发起请求）；Key 无效（401）时提示"Key 无效或已过期"并可重新填写。
- 单次非流式调用 P95 < 20s；超过 45s 主动中止并返回可读错误。

### 4.2 FR-02 真实专利检索（本地真值缓存，P0）

| 项 | 内容 |
|---|---|
| 实现 | `lib/patents.ts::searchLocalCache(query, limit)`；**直接静态 `import` `data/patents.json`**（打进 JS 包，无网络请求、无 basePath 问题） |
| 返回 | `{keywords, total, matched_topic: string \| null, patents: Patent[]}` |
| 匹配规则 | 规范化 query 后，若命中某 topic 的任一 `strong_keywords` → 只返回该 topic；否则返回空 + `matched_topic:null` |
| 绝不做什么 | ❌ 不发任何外部网络请求 ❌ 不调用 LLM 生成专利 ❌ 无命中时不"凑数" |

**验收标准**
- 查 `可降解压敏胶带` → 只返回该主题 7 篇，0 篇电池胶带（主题隔离）。
- 查 `锂电池终止胶带` → 只返回电池主题 8 篇。
- 泛词 `压敏胶` → 返回 0 篇 + `matched_topic:null`，**不串味**。
- 响应 < 50ms（纯内存）。
- 每条 `Patent` 必须含 `patent_number / title / assignee / snippet / publication_date / source_url / retrieved_date / verified / country`，缺 `source_url` 的条目在 `validate:patents` 与构建期 CI 直接失败。

### 4.3 FR-03 专利展示与勾选（P0）

- 卡片列表：专利号、标题、申请人、摘要片段、公开日、来源徽标（**真实检索** / 来源外链可点）。
- 多选/全选、按主题过滤、按相关度排序（`lib/scoring.ts`，纯函数重写现有 `patent_scoring` 逻辑）。
- 勾选结果即报告分析的上下文；未勾选任何专利时，要求至少有"文档导入"证据才允许生成。

### 4.4 FR-04 文档导入（P0，全浏览器）

| 项 | 设计 |
|---|---|
| 支持格式 | `.pdf` `.docx` `.txt` `.md`（`.xlsx` 可选 P2） |
| 解析 | 浏览器内 `pdfjs-dist`（PDF 文字层）/ `mammoth`（docx → 文本）；**文件不上传任何服务器** |
| 长度 | 原文件 ≤ 10MB；提取文本 ≤ 40,000 字符（超出截断并提示） |
| 分析 | `lib/doc.ts::analyzeDoc({text, docName, voc})` → `{summary, xItems[], yItems[], insights[], warning?}`（直接调 DeepSeek） |
| 定位 | 产出是**分析输入 / 用户提供的证据**，不自动写成专利库记录 |

**验收标准**：10MB PDF 解析 < 5s；扫描版（无文字层）明确提示"未检测到文字层"；解析失败不阻塞主流程。

### 4.5 FR-05 报告流式生成（P0，核心）

| 项 | 设计 |
|---|---|
| 实现 | `lib/report/generate.ts::generateReportStream(input, handlers, signal)`，内部调 `lib/llm.ts::streamChat()` |
| **分段生成** | 18 节分 **4 段**：① 执行摘要 + CTQ 对齐 + 证据概览 ② 专利深读 + X-Y 关系矩阵 + 矛盾矩阵 ③ 竞争格局 + 空白机会 + FTO/可制造性风险 ④ DOE 两轮方案 + 后续步骤 + 结论。每段一次独立 LLM 调用，逐段流式追加；某段失败**只重试该段** |
| 事件回调 | `onSection / onDelta / onSectionEnd / onError / onDone`（见 §7.3） |
| 取消 | `AbortController` 传入 `fetch`；组件卸载/点击"停止"立即断开连接 |
| 长度控制 | 每段 `max_tokens ≈ 2,400`（避免 8,192 截断），不足时续写一次 |
| 并发保护 | **single-flight**：`startedRef` + runId，React StrictMode 双挂载不会产生两条流（2026-07 双流交错 bug 的教训） |

**验收标准**
- 点击生成后 3s 内出现第一段标题与流式文字；中途停止不再消耗 token。
- 任一段失败时，已生成内容保留，展示"重试该段"按钮。
- 报告中出现的每个专利号必须在提交的 `patents[]` 范围内；生成后做引用校验（`lib/report/verify.ts`），出现未知专利号在报告顶部标红警告——**报告不能引入不存在的专利**。

**报告结构**：沿用现有 18 节模板（以现有模板为唯一标准）。

### 4.6 FR-06 报告导出（P0，全浏览器）

| 格式 | 库 | 说明 |
|---|---|---|
| Word `.docx` | `docx`（`Packer.toBlob()`） | 标题层级、表格、页眉页脚；中文只写字体名（不嵌字体） |
| PPT `.pptx` | `pptxgenjs`（`writeFile()`） | 沿用现有版式意图；中文字体只写字体名，不依赖系统装字体 |

**验收标准**：文件名 `RD-Report-{日期}.{ext}`；中文无乱码；Word 可编辑；PPT 可打开且 ≥ 10 页；导出 < 10s、纯本地 CPU。

### 4.7 FR-07 双语（P0）

- 界面文案中/英切换，选择存 `localStorage`。
- 报告生成语言跟随当前 UI 语言。
- 纯字典文件（沿用现有 `i18n.ts` 思路），不引 i18n 框架。

### 4.8 FR-08 历史记录（P1）

- `localStorage` 保存最近 10 份会话（VOC、CTQ、选定专利号、报告全文、时间），首页"继续上次分析"。
- 不跨设备（P2 可选云端）。
- 实现（✅ 2026-12-25）：`lib/history.ts`（键 `aichemist.history.v1`，按指纹去重、配额满逐条丢旧、损坏数据过滤、`restoreOutcome` 重建工作流）；屏 4 生成成功自动写入；恢复的报告直接展示并可导出，同一分析重新生成更新原记录。

### 4.9 FR-09 密钥与设置（BYOK，P0）

| 项 | 设计 |
|---|---|
| 设置弹窗 | 填 DeepSeek API Key；"记住此设备"勾选（勾选 → `localStorage`，不勾 → 只存内存/session）；显示/隐藏；"测试连接"（发一条 `max_tokens:1` 的最小请求验证） |
| 存储键 | `aiche  mist.settings`（localStorage），不含其它敏感信息 |
| 安全边界 | Key **只发送到 `https://api.deepseek.com`**；不写入日志、不上报、不经过任何第三方；不进 URL |
| 引导 | 首次进入未有 Key → 自动弹设置框并附"去 DeepSeek 控制台创建 / 设置消费上限"链接 |

### 4.10 FR-10 专利库校验与扩充（P1，工程流程）

- `npm run validate:patents`：校验 `data/patents.json` schema、主题关键词冲突、必填来源字段、专利号唯一；**CI 构建前强制执行**（校验失败 → 部署失败）。
- 扩充方式不变：**agent 侧检索真实专利 → 校验 → 写入 `data/patents.json` → push 即重新部署**。
- 查询未覆盖的主题时，界面明确提示"该主题暂无已核实的专利缓存，可上传文档或联系扩充"。

### 4.11 FR-11 系统自检（P0，替代原 `/api/health`）

- `lib/selfcheck.ts::getStatus()`：`{version, llmConfigured, keyValid?: boolean, topics:[{topic,count}], lastBuild?}`。
- 在设置弹窗与页脚展示；`version` / `buildTime` 由构建时注入（`NEXT_PUBLIC_BUILD_INFO`）。
- 实现（✅ 2026-12-25）：`next.config.ts` 注入 `NEXT_PUBLIC_BUILD_INFO`（version/buildTime/commit，commit 取 `GITHUB_SHA` 前 7 位）；`getStatus()` 另含 `buildTime/commit/storeOk/storeIssues/storageOk/historyCount`，真值库用 `validatePatentStore()`（与 CI 同规则）重新校验；`probeKey()` 用 `max_tokens=1` 最小请求验证（`testConnection` 返回结构化 `code`），结果存 `localStorage` 键 `aichemist.selfcheck.v1`（只存 Key 指纹），12h 缓存、`force` 重检；401/402 → 无效，429/网络 → 无法确认。UI：设置弹窗内 `SelfCheckPanel.tsx`（含「重新检测」）、页脚状态点（真值库/Key/本地存储，随语言切换）；失败原因按错误码走 i18n。

---

## 5. 非功能需求（NFR）

| 编号 | 类别 | 要求 |
|---|---|---|
| NFR-01 | **真实性守卫** | 所有返回专利的路径走 `assertRealPatent()`：`source ∉ {local_cache, user_document}` 或无 `source_url` 直接抛错；LLM 输出类型永不为 `Patent` |
| NFR-02 | 性能 | 缓存检索 < 50ms；首字节（DeepSeek TTFT）< 8s；单份报告完成 ≤ 4 分钟；首屏 LCP < 2.5s（静态站 + 系统字体） |
| NFR-03 | 可靠性 | LLM 调用失败自动重试 1 次（指数退避 1s/3s）；分段生成可局部重试；错误均为结构化对象并映射为友好文案 |
| NFR-04 | 安全 | Key 只存浏览器、只发 DeepSeek；生产构建不含任何密钥字面量；渲染模型输出**禁用原始 HTML**（不引入 `rehype-raw`）；页面加 CSP `<meta>`（`connect-src 'self' https://api.deepseek.com`） |
| NFR-05 | 成本 | 使用方自带 Key、自付费用；界面显示本报告已用 token（来自响应的 `usage`）；单份建议 ≤ 80k tokens |
| NFR-06 | 可维护 | 单文件 ≤ 400 行；纯函数与 IO 分离；TypeScript strict |
| NFR-07 | 可观测 | 浏览器控制台结构化日志（开关控制）；错误带 `runId`；无服务端日志 |
| NFR-08 | 兼容性 | 桌面 Chrome / Edge / Safari 最近两个大版本；移动端可用 |
| NFR-09 | 可访问性/UI | 键盘可操作；loading / empty / error 三态齐全 |
| NFR-10 | 部署 | 无服务器、无数据库、无环境变量；**纯静态托管于 GitHub Pages** |

---

## 6. 技术路线（核心章节）

### 6.1 结论

> **Next.js 16（App Router）+ TypeScript + React 19 + Tailwind CSS 4，`output: 'export'` 静态导出。**
> 托管：**GitHub Pages**（GitHub Actions 自动构建）。**零后端、零数据库、零环境变量、零平台账号**。
> DeepSeek 从**浏览器直接调用**（CORS 已实测允许）；Key 由使用者在设置里自带（BYOK），只存 `localStorage`。
> 真值数据 = 打包进 JS 的 `data/patents.json` + 用户文档；解析与导出全部在浏览器端完成。

### 6.2 约束 × 候选对比

| 约束 | **A. Next.js 静态导出 → GitHub Pages（推荐）** | B. Next.js 动态（Vercel/Zeabur） | C. Vite SPA → GitHub Pages | D. 保留 FastAPI |
|---|---|---|---|---|
| 只要 GitHub 账号 | ✅ 唯一无需额外账号 | ❌ 要 Vercel/Zeabur | ✅ | ❌ 要服务器 |
| 免服务器/免 Key 托管 | ✅ | ✅ | ✅ | ❌ |
| 只需静态托管 | ✅ | ⚠️ 函数 | ✅ | ❌ |
| 迁移现有 React 代码 | ✅ 组件几乎照搬 | ✅ | ✅ | — |
| 流式输出 | ✅ 浏览器 fetch 直连 DeepSeek | ✅ 代理 | ✅ | ✅ |
| 依赖数量 | 少 | 少 + 服务端 | 最少 | 多（Python+Node） |
| 部署复杂度 | **最低**：Settings 选一次 GitHub Actions 即可 | 中 | 低（但要自己配 SPA 构建与 basePath） | 高 |

**判定**：选 **A**。B 保留为 P2"团队共用 Key 模式"（同一份 `lib/` 代码，只在 `lib/llm.ts` 换传输层）；D 否决（当前痛点）；C 与 A 等价但少了 Next 的约定与构建便利，不必要。

### 6.3 目标架构

```mermaid
flowchart LR
    subgraph GH["GitHub"]
        REPO["仓库 main 分支<br/>webapp_next/ 源码"]
        ACT["GitHub Actions<br/>npm ci → validate → next build → out/"]
        PAGES["GitHub Pages<br/>静态站点 HTML/JS/CSS"]
    end

    subgraph Browser["使用者浏览器（全部逻辑在此）"]
        UI["4 屏 UI<br/>React 19 + Tailwind + i18n 字典 + react-markdown"]
        LIB["lib/*<br/>voc · patents · scoring · doc · report · export · llm"]
        PJSON[("打包进 JS 的<br/>data/patents.json")]
        PARSE["pdfjs-dist / mammoth"]
        EXP["docx / pptxgenjs"]
        LS[("localStorage<br/>Setting: Key · 历史 · 语言")]
    end

    DS["api.deepseek.com<br/>/chat/completions（CORS 已开放）"]

    REPO -->|push| ACT --> PAGES -->|HTTPS 加载静态资源| UI
    UI --> LIB
    LIB --> PJSON
    UI --> PARSE
    UI --> EXP
    UI <--> LS
    LIB -->|fetch 流式，自带 Key| DS
```

**部署形态**：`使用者浏览器 ──HTTPS──▶ GitHub Pages（纯静态）`；`浏览器 ──HTTPS(Key)──▶ api.deepseek.com`。没有中间服务器。

### 6.4 关键设计决策（D1–D10）

| # | 决策 | 理由 |
|---|---|---|
| **D1** | **静态导出**（`output: 'export'`） | 产出纯 `out/`，任何静态托管都能跑；GitHub Pages 直接可用 |
| **D2** | **浏览器直连 DeepSeek（BYOK）** | 无需后端；CORS 已实测开放（`allow-origin` 回显、`allow-headers: authorization,content-type`）；零费用零运维 |
| **D3** | **LLM 只用原生 `fetch`**，不装 `openai` SDK | 浏览器原生 `fetch` + `ReadableStream` 解析 SSE；少依赖、可控 |
| **D4** | **流式读取用 `res.body.getReader()`**（不用 EventSource） | 需要 POST + 自定义 header；`EventSource` 做不到 |
| **D5** | **报告分 4 段生成** | 规避单次 8,192 token 截断；失败可局部重试；首字更快；每段独立超时（60s） |
| **D6** | **真值 = 静态 `import` `data/patents.json` + 用户文档** | 无网络请求、无路径/basePath 问题；LLM 永不产专利 |
| **D7** | **零数据库；`localStorage` 存 Key / 历史 / 语言** | 无服务端状态；数据永不离开浏览器 |
| **D8** | **GitHub Actions 自动部署 + 动态 `basePath`** | 每 push 自动上线；仓库子路径用 `actions/configure-pages` 输出的 `base_path` 注入，用户站点/自定义域名自动为空 |
| **D9** | **文件解析、导出全部浏览器端**（D1 的必然） | 没有服务器可依赖；也避免上传隐私文件 |
| **D10** | **`lib/llm.ts` 预留传输层切换** | 将来要"团队共用 Key"，只需加 `proxy` 传输层（见 §6.6.4），业务代码不动 |

#### `lib/llm.ts` 参考实现（浏览器直连 + 流式）

```ts
// lib/llm.ts
export interface ChatMsg { role: "system" | "user" | "assistant"; content: string }

export async function* streamChat(
  messages: ChatMsg[],
  opts: { signal?: AbortSignal; maxTokens?: number; temperature?: number; model?: string } = {},
): AsyncGenerator<string> {
  const key = getApiKey(); // 读设置；空则抛 NO_API_KEY（UI 弹设置框）
  if (!key) throw new AppError("NO_API_KEY", "请先在设置中填写 DeepSeek API Key");

  const res = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: opts.model ?? "deepseek-chat",
      messages,
      stream: true,
      temperature: opts.temperature ?? 0.3,
      max_tokens: opts.maxTokens ?? 2400,
    }),
    signal: opts.signal,
  });
  if (res.status === 401) throw new AppError("BAD_API_KEY", "API Key 无效或已过期");
  if (res.status === 429) throw new AppError("RATE_LIMITED", "请求过于频繁或余额不足");
  if (!res.ok || !res.body) throw new AppError("LLM_HTTP", `DeepSeek 返回 ${res.status}`);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const s = line.trim();
      if (!s.startsWith("data:")) continue;
      const payload = s.slice(5).trim();
      if (payload === "[DONE]") return;
      const delta = JSON.parse(payload).choices?.[0]?.delta?.content;
      if (delta) yield delta;
    }
  }
}
```

#### `lib/guards.ts` 参考实现（数据守卫）

```ts
export function assertRealPatent(p: Patent): Patent {
  if (!["local_cache", "user_document"].includes(p.source))
    throw new Error(`[anti-fabrication] 非法专利来源: ${p.source}`);
  if (!p.source_url?.trim())
    throw new Error(`[anti-fabrication] 专利 ${p.patent_number} 缺少 source_url`);
  return p;
}
```

### 6.5 依赖清单（极简）

**运行时依赖（约 10 个，全部纯 JS / WASM）**

| 包 | 用途 |
|---|---|
| `next` / `react` / `react-dom` | 框架 + 静态导出 |
| `tailwindcss` + `@tailwindcss/postcss` | 样式（想更少可换 CSS Modules） |
| `react-markdown` + `remark-gfm` | 渲染报告 Markdown / 表格（现有前端已在用） |
| `zod` | LLM JSON 输出校验 |
| `docx` | 生成 `.docx`（浏览器） |
| `pptxgenjs` | 生成 `.pptx`（浏览器，替代现在的 Node 子进程） |
| `mammoth` | `.docx` → 文本（浏览器） |
| `pdfjs-dist` | `.pdf` → 文本（浏览器，WASM） |

**开发依赖**：`typescript`、`@types/*`、`vitest`、`eslint`（可选）。

**明确不引入**：Python、pip/venv、LibreOffice、Puppeteer、中文字体包、数据库/ORM、Redux/Zustand、UI 组件库、`openai` SDK、任何带原生编译的包、Google Fonts（用系统字体栈，避免国内加载失败）。

### 6.6 部署方案：GitHub Pages 一键上线

#### 6.6.1 使用者要做的事（一次性）

1. 在 GitHub 新建一个 **public** 仓库（如 `ai-chemist`）。
2. 把本仓库代码 push 进去（让代码位于仓库根，或仓库根下的 `webapp_next/`，见 `deploy.yml` 的路径配置）。
3. 进入仓库 **Settings → Pages → Build and deployment → Source**，选 **GitHub Actions**（只点这一次）。
4. push 后 Actions 自动运行「Deploy to GitHub Pages」，1–2 分钟后站点上线：
   `https://<你的用户名>.github.io/<仓库名>/`
5. 打开站点 → 首次自动弹设置框 → 粘贴 DeepSeek API Key → 开始使用。

> 之后每次 `git push` 都会自动重新构建上线；不需要配置任何 Secrets、环境变量或构建命令。
> 如需自定义域名：Settings → Pages → Custom domain（填好后 `configure-pages` 的输出里 `base_path` 自动为空，无需改代码）。

#### 6.6.2 `.github/workflows/deploy.yml`

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: [main, master]
    paths:
      - "webapp_next/**"
      - ".github/workflows/deploy.yml"
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: webapp_next/package-lock.json
      - name: Configure Pages
        id: pages
        uses: actions/configure-pages@v5
      - name: Install & Build
        working-directory: webapp_next
        run: |
          npm ci
          npm run validate:patents
          npm run build
        env:
          NEXT_PUBLIC_BASE_PATH: ${{ steps.pages.outputs.base_path }}
          NEXT_PUBLIC_BUILD_TIME: ${{ github.event.head_commit.timestamp || '' }}
      - name: Upload artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: webapp_next/out

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
```

> 说明：`actions/configure-pages@v5` 会输出 `base_path` 与 `base_url`（项目站点为 `/<仓库名>`，用户站点或自定义域名时为空），通过 `NEXT_PUBLIC_BASE_PATH` 传给构建即可，**无需硬编码仓库名**。`deploy-pages@v4` 是当前官方部署动作。

#### 6.6.3 `next.config.ts`

```ts
import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "export",              // 纯静态导出 → out/
  basePath,                      // /<repo> 或空
  assetPrefix: basePath || undefined,
  images: { unoptimized: true }, // 静态导出不支持图片优化
  trailingSlash: true,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
  },
};

export default nextConfig;
```

#### 6.6.4 预留：团队共用 Key 的"代理模式"（P2，可选）

如果以后不想让每位使用者自填 Key，只需加一层极薄的代理（任何能跑 Node 的地方，一个 `/api/llm` 端点）；`lib/llm.ts` 增加一个 `proxy` 传输层、用构建开关切换，**其余业务代码 100% 不动**。本期不做。

#### 6.6.5 GitHub Pages 限制与适配

| 限制 | 数值 | 适配 |
|---|---|---|
| 仓库 / 站点大小 | 1 GB（软限制） | ✅ 静态站 + JSON < 5MB |
| 月流量 | 100 GB（软限制） | ✅ 纯前端静态资源，够用 |
| 构建 | 通过 Actions 免费（public 仓库） | ✅ 每次 push 构建 1–2 分钟 |
| 私有仓库 Pages | 需 GitHub Pro | ✅ 用 public 仓库（代码无密钥，可公开） |
| 服务端能力 | 无（只有静态文件） | ✅ 架构本就是纯静态；Key 在用户浏览器 |
| 自定义响应头 | 不能设（CSP 用 `<meta>` 实现） | ✅ 见 NFR-04 |
| 无 CORS 头 | 不可能配 | ✅ 不需要：专利数据已打包进 JS，无 fetch 静态 JSON 的需求 |

#### 6.6.6 常见故障对照

| 现象 | 原因 | 处理 |
|---|---|---|
| 页面 404 | Pages Source 没设成 "GitHub Actions" | Settings → Pages 重选 |
| 页面白屏 / 资源 404 | `basePath` 没注入（本地构建直接传了 `out/`） | 由 workflow 注入 `NEXT_PUBLIC_BASE_PATH`，不要手传 |
| Actions 失败 | `validate:patents` 没过 / TS 报错 | 看 Actions 日志对应 step |
| 设置后仍提示 Key 无效 | Key 余额不足或复制多空格 | "测试连接"看 401/429 提示；去 DeepSeek 控制台确认余额与用量上限 |

### 6.7 Python → TypeScript 迁移映射

| 现有 Python（行数） | 新 TS 位置 | 处置 | 预计行数 |
|---|---|---|---|
| `main.py` (572) | —（**API 层消失**） | 逻辑归入 `lib/*`，不再需要 HTTP 服务 | 0 |
| `patent_search.py` (1,142) | `lib/patents.ts` | **仅保留缓存匹配器**；删 8 级爬虫、删 `search_via_llm` | ~130 |
| `patent_scoring.py` (534) | `lib/scoring.ts` | 纯函数翻译 | ~250 |
| `voc_analyzer.py` (533) | `lib/voc.ts` + `lib/prompts/voc.ts` | 翻译 | ~280 |
| `voc_scout.py` (396) | `lib/scout.ts` | P2 可暂缓 | ~200 |
| `report_generator.py` (1,091) | `lib/report/generate.ts` + `sections.ts` | 翻译并改 4 段式 | ~420 |
| `report_analyzer.py` (881) | `lib/report/analyze.ts` | 翻译（X/Y 抽取、矩阵前后处理） | ~320 |
| `prompt_builder.py` (250) | `lib/prompts/*.ts` | 翻译 | ~220 |
| `llm_client.py` (59) | `lib/llm.ts` | 重写：浏览器 fetch + SSE 解析 + 错误映射 | ~130 |
| `doc_analyzer.py` (198) | `lib/doc.ts` + `components/docParser.ts` | 解析在浏览器，分析调 LLM | ~120 |
| `docx_export.py` (416) | `lib/export/docx.ts` | 重写为 `docx` 库（浏览器端） | ~220 |
| `pptx_export.py` (1,381) + `ppt_designer.py` (174) | `lib/export/pptx.ts` | 重写为 `pptxgenjs` 浏览器端，**删除子进程桥接** | ~450 |
| `deep_search.py` (1,054) | `lib/deep-search.ts` | **P2：本期丢弃**（依赖爬虫链） | — |
| `examiner_planner.py` (612) + `examiner_search_engine.py` (290) | `lib/examiner.ts` | **P2：本期丢弃** | — |
| `common/*` | `lib/shared/*` | 按需翻译 | ~150 |
| **合计 ~9,979 行** | | | **~3,000–3,600 行 TS** |

### 6.8 代码目录结构

```
webapp_next/                       # 新工程（与旧 webapp/ 并存，便于对照/回退）
├─ .github/workflows/deploy.yml    # 如果仓库根即本目录，则放仓库根 .github/
├─ app/
│  ├─ layout.tsx  page.tsx         # 单页 4 屏主流程（client component）
│  └─ globals.css
├─ components/                     # InputStep / PatentsStep / DocumentStep / ReportStep / Header / SettingsDialog
├─ lib/
│  ├─ llm.ts  settings.ts  errors.ts  guards.ts  selfcheck.ts
│  ├─ voc.ts  patents.ts  scoring.ts  doc.ts
│  ├─ report/{generate,sections,analyze,verify}.ts
│  ├─ export/{docx,pptx}.ts
│  ├─ prompts/*.ts
│  └─ i18n/dictionary.ts
├─ data/patents.json               # 真值缓存（迁移现有 local_patents.json）
├─ scripts/validate-patents.mjs
├─ scripts/preview.mjs             # 本地模拟 Pages 子路径预览
├─ tests/*.test.ts                 # vitest
├─ next.config.ts  tsconfig.json  package.json  package-lock.json
└─ （无 server、无 API routes、无 Dockerfile 必需）
```

---

## 7. 模块与数据契约

### 7.1 约定

- 所有错误用 `AppError { code, message, retryable? }`；UI 按 `code` 映射文案（`NO_API_KEY / BAD_API_KEY / RATE_LIMITED / TIMEOUT / ABORTED / SCHEMA_INVALID / LLM_HTTP`）。
- 所有 LLM 的 JSON 输出经 zod 校验；失败重试 1 次后降级。
- 所有专利进出经过 `assertRealPatent`。

### 7.2 主要模块函数

| 模块函数 | 入参 | 返回 |
|---|---|---|
| `lib/patents.ts::searchLocalCache` | `(query, limit?)` | `{keywords, total, matched_topic, patents[]}` |
| `lib/voc.ts::clarifyVoc` | `{voc, context?}` | `{questions:[{id,question,options[],allow_custom}], analysis}` |
| `lib/voc.ts::enrichVoc` | `{voc, answers:[{id,answer}]}` | `{enriched_voc, changes[]}` |
| `lib/voc.ts::strategies` | `{voc, ctq?}` | `{strategies:[{angle,query,rationale}], fallback_keywords}` |
| `lib/voc.ts::ideas` | `{industry?, hint?}` | `{ideas:[{voc, why}]}` |
| `lib/doc.ts::parseDocFile` | `(file: File)` | `{text, pages?, warning?}`（浏览器解析） |
| `lib/doc.ts::analyzeDoc` | `{text, docName, voc}` | `{summary, xItems[], yItems[], insights[], warning?}` |
| `lib/report/generate.ts::generateReportStream` | `(input, handlers, signal)` | `Promise<{markdown, tokens}>` |

### 7.3 报告生成事件协议（回调函数，不是 HTTP SSE）

```ts
type ReportHandlers = {
  onSection:    (e: { index: number; title: string; group: 1 | 2 | 3 | 4 }) => void;
  onDelta:      (e: { index: number; text: string }) => void;
  onSectionEnd: (e: { index: number; chars: number }) => void;
  onRetry:      (e: { group: number; attempt: number; reason: string }) => void;
  onDone:       (e: { runId: string; elapsedMs: number; tokens: { in: number; out: number } }) => void;
  onError:      (e: { code: string; message: string; group: number; retryable: boolean }) => void;
};
```

> 与 v1.0 的 HTTP SSE 事件一一对应，只是从"跨网络事件"变为"同进程回调"，实现更简单、无断线重连问题。

### 7.4 数据模型

```ts
interface Patent {
  patent_number: string; title: string; assignee: string; snippet: string;
  publication_date: string; country: string;
  source: "local_cache" | "user_document";
  source_url: string; retrieved_date: string; verified: boolean;
}
interface PatentStore {
  version: 2;
  topics: { topic: string; strong_keywords: string[]; patents: Patent[] }[];
}
interface Settings {            // localStorage: "aichemist.settings"
  apiKey?: string;              // 仅在"记住此设备"时持久化
  rememberKey: boolean;
  lang: "zh" | "en";
}
```

---

## 8. 前端实现要点（把踩过的坑写进规范）

1. **single-flight**：所有触发 LLM/流的按钮用 `startedRef` 防重入；`useEffect` 清理中 `AbortController.abort()`，保证 StrictMode 双挂载只产生一条流（2026-07 双流交错 bug 的根因）。
2. **不用 `EventSource`**；用 `fetch` + `getReader()`。
3. **渲染**：`react-markdown` + `remark-gfm`，禁 `rehype-raw`。
4. **三态**：每个异步区域都有 loading / empty / error；错误文案按 `AppError.code` 区分。
5. **证据徽标**：专利卡片显示来源徽标与可点外链；报告未知专利号自动标红（§4.5 校验）。
6. **Key 永不回显给他人**：设置框只显示掩码（`sk-••••1234`）；"测试连接"不打印 Key。
7. **静态资源路径**：所有 `public/` 资源或跳转用 `process.env.NEXT_PUBLIC_BASE_PATH` 前缀；`data/patents.json` 用静态 import，不走 `fetch`。

---

## 9. 测试与验收

| 层级 | 工具 | 覆盖 |
|---|---|---|
| 单元 | Vitest | 缓存匹配与主题隔离、`assertRealPatent`、`streamChat` SSE 解析（mock fetch）、4 段分段器、zod schema、报告引用校验、docx/pptx 生成（产出 Blob 非空） |
| 集成 | Vitest + mock fetch | 各 `lib/*` 正常/异常分支（无 Key → NO_API_KEY、401 → BAD_API_KEY、非法 JSON → 重试 → 降级） |
| 构建门禁 | CI | `validate:patents` + `next build` 必须通过才允许部署 |
| 手工 E2E | 检查清单 | GitHub Pages 站点：贴 Key → 输入 `可降解压敏胶带` → 勾选 → 生成 → 导出 docx/pptx；上传 PDF；刷新恢复；切换英文 |

**Definition of Done（MVP）**：E2E 清单全过 + `npm run build` 零错误 + GitHub Pages 地址可直接访问 + 报告中 0 条无法溯源的专利。

---

## 10. 实施计划

| 阶段 | 内容 | 退出标准 |
|---|---|---|
| **Phase 0 脚手架**（0.5 天，✅ 已完成） | `create-next-app`（TS/Tailwind/App Router）、`output: 'export'`、`deploy.yml`、空首页、`validate-patents` 脚本、设置弹窗 | push 后 GitHub Pages 打开即见首页（含 basePath 正常） |
| **Phase 1 主链路**（2–3 天，✅ 已完成） | 迁移 `patents.json` + `lib/patents.ts` + `lib/scoring.ts` + `lib/voc.ts` + 屏 1/屏 2 + i18n + BYOK 设置 | 输入 VOC 能拿到策略和真实专利并勾选（Key 由设置框填） |
| **Phase 2 报告与导出**（2–3 天，✅ 已完成） | `lib/prompts/report.ts`（原样沿用 18 节模板与 prompt，`SKILL_REFERENCE` 由 `scripts/build-skill-reference.mjs` 生成）+ `lib/report/{sections,generate,verify}.ts` 4 段流式 + 屏 4 + `lib/export/{markdown,docx,pptx}.ts` 浏览器端导出 + 引用校验 + 单段重试 | 一份完整报告生成并可导出两种格式 ✅（浏览器实机验证 docx/pptx/md） |
| **Phase 3 文档与打磨**（1–2 天，✅ 已完成） | ✅ 浏览器端 PDF/docx/txt/md 解析（`lib/doc/parse.ts`，pdfjs legacy + mammoth，≤10MB/≤40,000 字符）+ `lib/doc/analyze.ts` + prompt（`lib/prompts/doc.ts`）+ 屏 3（`DocumentStep.tsx`，可跳过 / 无 Key 降级原文 / 仅内部资料也可生成报告）+ `copy-pdf-worker` 脚本；✅ 历史记录（FR-08：`lib/history.ts` + 首页"继续上次分析"/历史列表 + 屏 4 自动保存与恢复模式，恢复不重新生成）；✅ 系统自检（FR-11：`lib/selfcheck.ts` + `SelfCheckPanel` 设置弹窗面板 + 页脚状态点 + Key 12h 缓存探测）；✅ 错误文案打磨（`lib/errors.ts` 统一 `presentError`/`errorText`：code→i18n key / 是否引导设置 Key / retryable，组件不再各自 switch，新增 `err.http/schema/aborted` 与文档错误文案双语打磨） | E2E 清单全过，push 自动上线 |
| **Phase 4 可选** | 代理模式（团队共用 Key）、云端历史、Deep Search / Examiner 移植 | 按需排期 |

---

## 11. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| DeepSeek 未来收紧 CORS | 浏览器直连失效 | `lib/llm.ts` 已抽传输层（D10）：加一个 `proxy` 传输即可切到 P2 服务端代理，业务代码不动；上线后页面设 CSP 白名单并做健康自检提示 |
| 使用者 Key 泄露（公用电脑 / 截图 / 恶意脚本） | 被他人盗刷 | 默认不勾"记住此设备"；掩码显示；不写日志；不发给第三方；提示到 DeepSeek 控制台设**消费上限**；CSP 仅允许 `api.deepseek.com` |
| 公共仓库含源码 | 无密钥泄露（Key 不在仓库）；仅担心代码被复制 | 代码本身无敏感信息；Key 永远只在用户浏览器 |
| 使用者不会申请 Key | 上手门槛 | 设置框内给三步图文指引 + 直达链接 + "测试连接"反馈；错误文案明确 |
| 每段生成慢 / 超时 | 报告不完整 | 4 段独立 60s 超时 + 重试 1 次 + 局部重试按钮；保留已生成内容 |
| 18 节太长被截断 | 结论缺失 | 每段 `max_tokens 2400` + 不足时续写一次；报告尾部自检"是否包含全部节" |
| 中文在 PPT/Word 显示异常 | 导出不可用 | 只写常见字体名（微软雅黑 / 思源黑体 / Arial），不嵌字体；Windows/Mac 实测打开 |
| 扫描版 PDF 无文字层 | 导入为空 | 检测文字层为空明确提示；OCR 列为 P2 |
| 浏览器解析 10MB PDF 卡顿 | 体验差 | 限制 10MB；用 worker 解析（pdfjs 自带 worker）；先抽前 50 页 |
| 功能对齐遗漏（旧版 30+ 端点） | 回归 | §6.7 映射表为清单；旧版保留参考；按 FR 逐条验收 |
| GitHub Pages 构建排队 / 偶尔失败 | 暂时无法更新 | Actions 日志定位；可在本地 `npm run build` 先行验证；重新运行 workflow |
| 私有仓库 Pages 需付费 | — | 用 public 仓库（无密钥，可公开） |
| 专利缓存过期 / 主题缺失 | 检索为空 | 空态文案给出下一步（上传文档 / 扩充缓存）；`validate:patents` 防脏数据 |
| Next.js 升级频繁（16.x 月更） | 维护成本 | 锁定次版本；`npm run build` 在 CI 把关；只做安全补丁升级 |

---

## 12. 构建/运行参数

| 变量 | 何时设置 | 值 | 说明 |
|---|---|---|---|
| `NEXT_PUBLIC_BASE_PATH` | **CI 自动注入** | `${{ steps.pages.outputs.base_path }}` | 项目站点 `/<repo>`；用户站点或自定义域名时为空 |
| `NEXT_PUBLIC_BUILD_TIME` | 构建时自动 | ISO 时间 | 页脚"版本/构建时间" |
| DeepSeek API Key | **使用者运行时在设置里填** | — | 不进仓库、不进环境变量、不进构建产物 |

**没有任何"必须由部署者配置"的环境变量或 Secrets。**

---

## 13. 开放问题（确认后进入 Phase 0）

> 2026-12-25 已确认：① 采用 **public 仓库 + BYOK**；② 新工程放在 **`webapp_next/`**。以下 ③–⑤ 待确认（不阻塞 Phase 0，Phase 0 已开工）。

1. ~~仓库公开可以吗？~~ ✅ 已确认：public 仓库 + BYOK。
2. ~~BYOK（使用者自带 Key）可接受吗？~~ ✅ 已确认：接受；团队共用 Key 的代理模式留作 P2。
3. ~~**范围裁剪**：MVP 只做 4 屏核心链路（推荐，砍掉 Deep Search / Examiner），同意吗？~~ ✅ 已确认（Phase 1）。
4. ~~新工程位置~~ ✅ 已确认：`webapp_next/`。
5. ~~**报告模板**：18 节结构与现有 prompt 文案原样沿用（推荐，可 1:1 迁移）？~~ ✅ 已确认（Phase 2 原样沿用）。

---

## 14. 术语表

| 术语 | 含义 |
|---|---|
| VOC / CTQ | 客户之声 / 关键质量特性（可量化指标） |
| X-Y | X = 材料/工艺/参数；Y = 性能。X-Y 矩阵 = 结构-性能关系表 |
| White space | 专利与产品尚未覆盖的机会空白 |
| FTO | Freedom to Operate，自由实施（专利侵权风险） |
| DOE | Design of Experiments，实验设计（两轮：筛选 → 优化） |
| Gate | 人工确认节点 |
| BYOK | Bring Your Own Key：使用者自带 API Key |
| GitHub Pages | GitHub 提供的免费静态站点托管（只能托管静态文件） |
| CORS | 浏览器跨域请求许可（本方案已确认 DeepSeek 开放） |
| basePath | 站点挂在域名子路径（如 `/<repo>/`）时的前缀 |
| `output: 'export'` | Next.js 的纯静态导出模式，产出 `out/` |
