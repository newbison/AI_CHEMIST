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
  patents: Patent[];
}

export type Step = "input" | "patents" | "document" | "report";
