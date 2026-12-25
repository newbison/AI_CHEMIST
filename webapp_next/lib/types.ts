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

/* --------------------------- 屏 1 → 屏 2 数据流 --------------------------- */

/** 一次 VOC → 真值库检索的完整结果（由 Home 持有，供屏 1 / 屏 2 共享）。 */
export interface SearchOutcome {
  voc: string;
  ctq: string;
  changes: string[];
  strategies: SearchStrategy[];
  result: SearchResult;
  ranked: ScoredPatent[];
  /** 已勾选的专利号（默认前 8 篇）。 */
  selected: string[];
}

export type Step = "input" | "patents" | "document" | "report";
