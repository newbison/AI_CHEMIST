export type Lang = "zh" | "en";

/**
 * 双语字典（FR-07）：纯字典文件，不引 i18n 框架。
 * 新增文案时 zh / en 两边同步补齐（类型会强制要求 key 一致）。
 */
const zh = {
  "brand.tagline": "研发情报 · 从 VOC 到决策",
  "nav.apiKey": "API Key",
  "nav.settings": "设置",

  "hero.badge": "纯静态 · GitHub Pages · 自带 Key（BYOK）",
  "hero.title": "从客户一句模糊的 VOC，到一份有真实专利证据的研发决策报告。",
  "hero.subtitle":
    "AI Chemist 把客户原话拆成可量化的 CTQ，用真实、可追溯的专利抽取 X-Y 关系、标出空白机会与风险，并落到可执行的两轮 DOE 实验方案。不爬虫、不编造，数据只留在你的浏览器。",

  "stats.patents": "真实专利",
  "stats.patentsHint": "全部带来源链接",
  "stats.topics": "已核实主题",
  "stats.topicsHint": "主题隔离，不串味",
  "stats.verified": "数据校验",
  "stats.verifiedHint": "schema + 来源字段",
  "stats.llm": "DeepSeek Key",
  "stats.llmOn": "已配置",
  "stats.llmOff": "未配置",
  "stats.llmHint": "仅保存在本机浏览器",

  "steps.title": "四步主流程",
  "steps.subtitle": "界面只有 4 屏；每个关键节点都有人工确认（Gate），AI 是决策支持，不是决策者。",
  "steps.1.title": "输入 VOC 并澄清",
  "steps.1.desc": "AI 提出澄清问题，把客户原话合成含指标、目标值、测试方法的 CTQ。",
  "steps.1.status": "Phase 1",
  "steps.2.title": "真实专利证据",
  "steps.2.desc": "只从已核实的本地真值库取数，主题隔离；勾选要深挖的专利。",
  "steps.2.status": "已就绪 · 可试用",
  "steps.3.title": "内部资料（可选）",
  "steps.3.desc": "上传 PDF / Word，在浏览器内解析，补充私有证据。",
  "steps.3.status": "Phase 3",
  "steps.4.title": "报告与导出",
  "steps.4.desc": "分 4 段流式生成 18 节报告，一键导出 Word / PPT。",
  "steps.4.status": "Phase 2",

  "demo.title": "本地真值库自检",
  "demo.subtitle": "FR-02 已就绪",
  "demo.desc":
    "不联网、不调用模型：仅匹配打包进应用的已核实真实专利。试试主题词，或输入泛词「压敏胶」看「不串味」效果。",
  "demo.placeholder": "输入 VOC 或关键词，如：可降解压敏胶带",
  "demo.btn": "检索真值库",
  "demo.try": "试试：",
  "demo.chip1": "可降解压敏胶带",
  "demo.chip2": "锂电池终止胶带",
  "demo.chip3": "压敏胶",
  "demo.hit": "命中主题",
  "demo.miss": "未命中已核实主题",
  "demo.missHint":
    "该主题暂无已核实的专利缓存。系统不会用 AI 编造填充 —— 可等待文档上传（Phase 3）或扩充真值库。",
  "demo.link": "查看来源 ↗",
  "demo.noAssignee": "受让人未公开 / 待核实",
  "demo.verified": "真实 · 已核实",
  "demo.count": "篇",

  "settings.title": "DeepSeek API Key（自带 Key）",
  "settings.desc":
    "本站是纯静态站点，没有服务器保存密钥。Key 只保存在当前浏览器，且只会发送到 api.deepseek.com。",
  "settings.keyLabel": "API Key",
  "settings.keyPlaceholder": "sk-...",
  "settings.show": "显示",
  "settings.hide": "隐藏",
  "settings.remember": "记住此设备（存 localStorage）",
  "settings.rememberHint": "公用电脑建议不勾选：关闭标签页即失效。",
  "settings.test": "测试连接",
  "settings.testing": "测试中…",
  "settings.testOk": "连接成功，Key 可用",
  "settings.testFail": "连接失败",
  "settings.save": "保存",
  "settings.cancel": "稍后再说",
  "settings.clear": "清除 Key",
  "settings.needKey": "请先填写 API Key",
  "settings.security": "建议在 DeepSeek 控制台给这个 Key 设置消费上限。",
  "settings.getKey": "去创建 Key ↗",

  "footer.note": "AI Chemist 2.0 · 纯静态应用 · GitHub Pages 托管 · 浏览器直连 DeepSeek",
  "footer.built": "构建于",
  "footer.static": "无后端 · 无数据库 · API Key 只存在你的浏览器里",
} as const;

type DictKey = keyof typeof zh;

const en: Record<DictKey, string> = {
  "brand.tagline": "R&D intelligence · from VOC to decision",
  "nav.apiKey": "API Key",
  "nav.settings": "Settings",

  "hero.badge": "Static site · GitHub Pages · Bring Your Own Key",
  "hero.title": "From a vague customer VOC to an R&D decision report backed by real patents.",
  "hero.subtitle":
    "AI Chemist turns the customer's words into measurable CTQs, extracts structure–property (X–Y) relations from real, traceable patents, maps white space and risks, and lands on a two-round DOE plan. No crawling, no fabrication — data stays in your browser.",

  "stats.patents": "Real patents",
  "stats.patentsHint": "Every entry has a source URL",
  "stats.topics": "Verified topics",
  "stats.topicsHint": "Topic-isolated, no cross-matching",
  "stats.verified": "Data checks",
  "stats.verifiedHint": "Schema + provenance fields",
  "stats.llm": "DeepSeek Key",
  "stats.llmOn": "Configured",
  "stats.llmOff": "Not set",
  "stats.llmHint": "Stored only in this browser",

  "steps.title": "The four-step flow",
  "steps.subtitle": "Only four screens; every key step has a human gate. AI supports the decision — it does not make it.",
  "steps.1.title": "Enter and clarify the VOC",
  "steps.1.desc": "AI asks clarifying questions and turns the raw voice of customer into CTQs with metrics, targets and test methods.",
  "steps.1.status": "Phase 1",
  "steps.2.title": "Real patent evidence",
  "steps.2.desc": "Search reads only the verified local truth store, topic-isolated; pick the patents to dig into.",
  "steps.2.status": "Ready · try below",
  "steps.3.title": "Internal documents (optional)",
  "steps.3.desc": "Upload a PDF / Word file, parsed in the browser to add private evidence.",
  "steps.3.status": "Phase 3",
  "steps.4.title": "Report and export",
  "steps.4.desc": "An 18-section report streamed in 4 parts, exported to Word / PPT in one click.",
  "steps.4.status": "Phase 2",

  "demo.title": "Local truth-store check",
  "demo.subtitle": "FR-02 ready",
  "demo.desc":
    "No network, no model calls: matches only the verified patents bundled with the app. Try a topic, or the generic term \u201c压敏胶\u201d to see topic isolation.",
  "demo.placeholder": "Type a VOC or keyword, e.g. 可降解压敏胶带",
  "demo.btn": "Search the truth store",
  "demo.try": "Try:",
  "demo.chip1": "可降解压敏胶带",
  "demo.chip2": "锂电池终止胶带",
  "demo.chip3": "压敏胶",
  "demo.hit": "Matched topic",
  "demo.miss": "No verified topic matched",
  "demo.missHint":
    "No verified patent cache covers this topic yet. The app will not fill the gap with AI-invented patents — upload a document (Phase 3) or extend the truth store.",
  "demo.link": "View source ↗",
  "demo.noAssignee": "Assignee not published / unverified",
  "demo.verified": "Real · verified",
  "demo.count": "entries",

  "settings.title": "DeepSeek API Key (BYOK)",
  "settings.desc":
    "This is a static site — no server stores your key. It stays in this browser and is sent only to api.deepseek.com.",
  "settings.keyLabel": "API Key",
  "settings.keyPlaceholder": "sk-...",
  "settings.show": "Show",
  "settings.hide": "Hide",
  "settings.remember": "Remember on this device (localStorage)",
  "settings.rememberHint": "On a shared computer, leave unchecked: the key expires when the tab closes.",
  "settings.test": "Test connection",
  "settings.testing": "Testing…",
  "settings.testOk": "Connected — the key works",
  "settings.testFail": "Connection failed",
  "settings.save": "Save",
  "settings.cancel": "Later",
  "settings.clear": "Clear key",
  "settings.needKey": "Enter an API key first",
  "settings.security": "Tip: set a spending limit for this key in the DeepSeek console.",
  "settings.getKey": "Create a key ↗",

  "footer.note": "AI Chemist 2.0 · static app · hosted on GitHub Pages · browser talks to DeepSeek directly",
  "footer.built": "Built at",
  "footer.static": "No backend · no database · your API key never leaves your browser",
};

const DICT: Record<Lang, Record<DictKey, string>> = { zh, en };

export type I18nKey = DictKey;

export function t(lang: Lang, key: I18nKey): string {
  return DICT[lang][key] ?? DICT.zh[key];
}
