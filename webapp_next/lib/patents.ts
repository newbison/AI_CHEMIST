import raw from "@/data/patents.json";
import { assertRealPatent } from "./guards";
import type { PatentStore, SearchResult, StoreSummary } from "./types";

const store = raw as unknown as PatentStore;

/** 归一化查询 / 关键词：小写、去空白与常见中英文标点，避免"可降解 压敏胶带"这类写法漏匹配。 */
export function normalizeQuery(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[\s\u3000]+/g, "")
    .replace(/[，。、；：！？（）【】《》“”‘’"'·,.;:!?()[\]{}<>/\\_\-—–|]/g, "");
}

export function getStoreSummary(): StoreSummary {
  const topics = store.topics.map((t) => ({ topic: t.topic, count: t.patents.length }));
  return {
    version: store.version,
    updated: store.updated_date ?? "",
    total: topics.reduce((n, t) => n + t.count, 0),
    topics,
  };
}

/**
 * 本地真值检索（FR-02）：纯内存，无网络、无 LLM。
 * 命中某主题任一 strong_keyword → 只返回该主题；否则返回空（不串主题、不凑数）。
 */
export function searchLocalCache(query: string, limit = 20): SearchResult {
  const q = normalizeQuery(query);
  const empty: SearchResult = { keywords: query.trim(), total: 0, matched_topic: null, patents: [] };
  if (!q) return empty;

  const topic = store.topics.find((t) =>
    t.strong_keywords.some((k) => {
      const nk = normalizeQuery(k);
      return nk.length > 0 && q.includes(nk);
    }),
  );
  if (!topic) return empty;

  const patents = topic.patents.slice(0, Math.max(1, limit)).map((p) => assertRealPatent(p));
  return {
    keywords: query.trim(),
    total: patents.length,
    matched_topic: topic.topic,
    strong_keywords: topic.strong_keywords,
    patents,
  };
}
