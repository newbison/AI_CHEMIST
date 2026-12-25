import type { Patent, ScoreBreakdown, ScoredPatent } from "./types";
import { normalizeQuery } from "./patents";

/**
 * FR-03 专利相关度打分（纯函数，无网络、无 LLM）。
 *
 * 旧版 10 维 50 分制依赖"检索计划"（分类号 / 同义词 / 目标申请人 / 查询优先级），
 * 纯静态版没有外部检索计划，故保留其"50 分制 + 分维度明细"的形态，
 * 改为只依赖本地可得的证据：查询词覆盖（标题 / 摘要 / 申请人）、日期新鲜度、
 * 摘要完整度、来源权威性与已核实标记。
 */

const MAX = {
  title_match: 12,
  snippet_match: 10,
  assignee_match: 4,
  date_freshness: 8,
  snippet_quality: 4,
  source_authority: 6,
  verified: 6,
} as const;

export const MAX_SCORE = Object.values(MAX).reduce((a, b) => a + b, 0); // 50

/** 查询分词：空白/标点切分 + 中文二元组（提升中文技术词的部分命中）。 */
export function queryTerms(query: string, strongKeywords: string[] = []): string[] {
  const set = new Set<string>();

  const addTerm = (n: string) => {
    if (n.length < 2) return;
    set.add(n);
    // 中文长词补二元组（"可降解" → 可降/降解）
    if (/^[\u4e00-\u9fff]{3,}$/.test(n)) {
      for (let i = 0; i < n.length - 1; i++) set.add(n.slice(i, i + 2));
    }
  };

  for (const k of strongKeywords) addTerm(normalizeQuery(k));
  for (const token of (query || "").split(/[\s,，。；;、/\\|()（）【】]+/)) {
    const n = normalizeQuery(token);
    if (!n) continue;
    // 整句中文查询不当作一个词（整句命中会吞掉所有子词），只取二元组；短词 / 英文词保留全词
    if (/^[\u4e00-\u9fff]{5,}$/.test(n)) {
      for (let i = 0; i < n.length - 1; i++) set.add(n.slice(i, i + 2));
    } else {
      addTerm(n);
    }
  }
  return Array.from(set);
}

/** 命中的"最长不重叠"词数：去掉被更长命中词包含的短词（如命中"可降解"后不再重复计"降解""可降"）。 */
function countHits(terms: string[], haystack: string): number {
  if (!haystack) return 0;
  const hits = terms.filter((t) => haystack.includes(t));
  const maximal = hits.filter((t) => !hits.some((o) => o !== t && o.length > t.length && o.includes(t)));
  return maximal.length;
}

/** 公开日新鲜度：越新越高（本地真值库多为 2020+ 中国专利）。 */
export function freshnessScore(publicationDate: string, now: Date = new Date()): number {
  const m = (publicationDate || "").match(/(19|20)\d{2}/);
  if (!m) return 0;
  const year = Number(m[0]);
  const current = now.getFullYear();
  const age = current - year;
  if (age <= 1) return MAX.date_freshness;
  if (age <= 3) return 7;
  if (age <= 6) return 5;
  if (age <= 11) return 3;
  return 1;
}

export function scorePatent(p: Patent, query: string, strongKeywords: string[] = [], now: Date = new Date()): ScoredPatent {
  const terms = queryTerms(query, strongKeywords);
  const title = normalizeQuery(p.title);
  const snippet = normalizeQuery(p.snippet);
  const assignee = normalizeQuery(p.assignee);

  const breakdown: ScoreBreakdown = {
    // 命中即加分并封顶（不按全部同义词做分母，避免冷门同义词稀释相关度）
    title_match: Math.min(MAX.title_match, countHits(terms, title) * 4),
    snippet_match: Math.min(MAX.snippet_match, Math.round(countHits(terms, snippet) * 3.5)),
    assignee_match: countHits(terms, assignee) > 0 ? MAX.assignee_match : 0,
    date_freshness: freshnessScore(p.publication_date, now),
    snippet_quality:
      p.snippet.length >= 120 ? 4 : p.snippet.length >= 60 ? 3 : p.snippet.length >= 20 ? 2 : p.snippet.length > 0 ? 1 : 0,
    source_authority: p.source === "local_cache" ? MAX.source_authority : 2,
    verified: p.verified ? MAX.verified : 0,
  };

  const score = (Object.keys(MAX) as (keyof typeof MAX)[]).reduce((sum, k) => sum + breakdown[k], 0);
  return { ...p, score, breakdown };
}

/** 按相关度降序；同分时公开日新者优先，再按专利号保证稳定。 */
export function rankPatents(patents: Patent[], query: string, strongKeywords: string[] = [], now: Date = new Date()): ScoredPatent[] {
  return patents
    .map((p) => scorePatent(p, query, strongKeywords, now))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.publication_date !== a.publication_date) return b.publication_date.localeCompare(a.publication_date);
      return a.patent_number.localeCompare(b.patent_number);
    });
}
