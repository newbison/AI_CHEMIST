import { searchLocalCache } from "./patents";
import { rankPatents } from "./scoring";
import type { ScoredPatent, SearchResult, SearchStrategy } from "./types";

export interface SearchBundle {
  result: SearchResult;
  ranked: ScoredPatent[];
  selected: string[];
}

export const DEFAULT_SELECTION = 8;

/**
 * 把"屏 1 的产出"（原 VOC + CTQ + 搜索角度）合成为一次真值库检索：
 * 1) 合并检索：任一主题强关键词出现在 VOC / CTQ / 角度查询里即命中该主题；
 * 2) 未命中则退回原 VOC、再退回 CTQ 单独检索（避免 CTQ 的改写影响匹配）；
 * 3) 按相关度排序，默认勾选前 8 篇。
 */
export function searchWorkflow(voc: string, ctq: string, strategies: SearchStrategy[] = []): SearchBundle {
  const parts = [voc, ctq, ...strategies.map((s) => s.query)].filter((s) => s && s.trim());
  let result = searchLocalCache(parts.join("\n"));

  for (const q of [voc, ctq]) {
    if (!result.matched_topic && q && q.trim()) result = searchLocalCache(q);
  }

  const rankQuery = [voc, ...strategies.map((s) => s.query)].filter(Boolean).join(" ");
  const ranked = rankPatents(result.patents, rankQuery, result.strong_keywords ?? []);
  return {
    result,
    ranked,
    selected: ranked.slice(0, DEFAULT_SELECTION).map((p) => p.patent_number),
  };
}
