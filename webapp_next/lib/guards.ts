import type { Patent, PatentSource } from "./types";

const ALLOWED_SOURCES: readonly PatentSource[] = ["local_cache", "user_document"];

/**
 * 反编造守卫（NFR-01）：
 * 任何进入界面的专利都必须带合法来源与可追溯 URL。
 * 典型触发场景：有人试图把 LLM 生成的记录塞进专利列表。
 */
export function assertRealPatent(p: Patent): Patent {
  const source = (p as { source?: unknown }).source;
  if (!ALLOWED_SOURCES.includes(source as PatentSource)) {
    throw new Error(`[anti-fabrication] 非法专利来源: ${String(source)}`);
  }
  if (!p.patent_number || !p.patent_number.trim()) {
    throw new Error("[anti-fabrication] 专利缺少 patent_number");
  }
  if (!p.title || !p.title.trim()) {
    throw new Error(`[anti-fabrication] 专利 ${p.patent_number} 缺少标题`);
  }
  if (!p.source_url || !p.source_url.trim()) {
    throw new Error(`[anti-fabrication] 专利 ${p.patent_number} 缺少 source_url`);
  }
  return p;
}
