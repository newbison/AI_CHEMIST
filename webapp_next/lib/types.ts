export type PatentSource = "local_cache" | "user_document";

/** 专利记录：source 只能是 local_cache（真值库）或 user_document（用户上传）——永远不来自 LLM。 */
export interface Patent {
  patent_number: string;
  title: string;
  assignee: string;
  snippet: string;
  publication_date: string;
  country: string;
  source: PatentSource;
  source_url: string;
  retrieved_date: string;
  verified: boolean;
  kind_code?: string;
  verify_note?: string;
}

export interface PatentTopic {
  topic: string;
  retrieved_date?: string;
  strong_keywords: string[];
  patents: Patent[];
}

/** data/patents.json 的结构（主题隔离）。 */
export interface PatentStore {
  version: 2;
  updated_date?: string;
  note?: string;
  topics: PatentTopic[];
}

export interface StoreSummary {
  version: number;
  updated: string;
  total: number;
  topics: { topic: string; count: number }[];
}

/** FR-02 本地真值检索结果。matched_topic=null 表示未覆盖该主题。 */
export interface SearchResult {
  keywords: string;
  total: number;
  matched_topic: string | null;
  /** 命中主题的强关键词（用于相关度打分；不参与隔离判断）。 */
  strong_keywords?: string[];
  patents: Patent[];
}

/* ------------------------------- FR-01 VOC ------------------------------- */

export interface ClarifyQuestion {
  id: string;
  question: string;
  options: string[];
  allow_custom: boolean;
}

export interface ClarifyResult {
  questions: ClarifyQuestion[];
  analysis: string;
  /** true = AI 输出无法解析/调用失败后降级（UI 应跳过澄清环节）。 */
  degraded?: boolean;
}

export interface VocAnswer {
  id: string;
  question: string;
  answer: string;
}

export interface EnrichResult {
  enriched_voc: string;
  changes: string[];
  degraded?: boolean;
}

export interface SearchStrategy {
  angle: string;
  query: string;
  rationale: string;
}

export interface StrategiesResult {
  strategies: SearchStrategy[];
  fallback_keywords: string;
  degraded?: boolean;
}

/* --------------------------- FR-03 相关度打分 ---------------------------- */

export interface ScoreBreakdown {
  /** 查询/主题关键词在标题中的覆盖（0–12） */
  title_match: number;
  /** 在摘要中的覆盖（0–10） */
  snippet_match: number;
  /** 受让人命中（0–4） */
  assignee_match: number;
  /** 公开日新鲜度（0–8） */
  date_freshness: number;
  /** 摘要完整度（0–4） */
  snippet_quality: number;
  /** 来源权威性（0–6） */
  source_authority: number;
  /** 已核实加分（0–6） */
  verified: number;
}

export interface ScoredPatent extends Patent {
  score: number;
  breakdown: ScoreBreakdown;
}

/* ------------------------------ FR-04 文档导入 ------------------------------ */

export type DocKind = "pdf" | "docx" | "txt" | "md";

/** 浏览器内解析结果（parseDocFile）。text 已截断到 ≤ 40,000 字符，chars 为截断前原文字符数。 */
export interface DocExtract {
  kind: DocKind;
  name: string;
  /** 原始文件字节数 */
  size: number;
  text: string;
  /** 截断前的原文字符数 */
  chars: number;
  /** PDF 页数（其它类型无） */
  pages?: number;
  truncated: boolean;
}

/** AI 文档分析结果（analyzeDoc，FR-04）。items 均为可直接阅读的单行文本。 */
export interface DocAnalysis {
  docName: string;
  summary: string;
  /** X：材料 / 组分 / 工艺参数 / 结构特征（带数值、出处） */
  xItems: string[];
  /** Y：性能 / 测试结果 / 指标（带数值、条件） */
  yItems: string[];
  /** 对研发决策有价值的要点 */
  insights: string[];
  /** true = AI 不可用 / 解析失败，已降级为原文摘录 */
  degraded?: boolean;
}

/** 已加入本次流程的内部资料（存于 SearchOutcome.doc，供屏 4 注入报告 prompt）。 */
export interface DocRecord {
  name: string;
  /** 已格式化为 Markdown 的分析（formatDocAnalysisForReport 产出） */
  analysis: string;
}

/* --------------------------- 屏 1 → 屏 2 数据流 --------------------------- */

/** 一次 VOC → 真值库检索的完整结果（由 Home 持有，供屏 1 / 屏 2 / 屏 3 / 屏 4 共享）。 */
export interface SearchOutcome {
  voc: string;
  ctq: string;
  changes: string[];
  strategies: SearchStrategy[];
  result: SearchResult;
  ranked: ScoredPatent[];
  /** 已勾选的专利号（默认前 8 篇）。 */
  selected: string[];
  /** 屏 3 产出的内部资料（可空；不作为专利记录）。 */
  doc?: DocRecord | null;
  /** FR-08：从历史记录恢复时的报告全文（有值时屏 4 直接展示，不自动重新生成）。 */
  restoredReport?: { id: string; markdown: string } | null;
}

export type Step = "input" | "patents" | "document" | "report";
