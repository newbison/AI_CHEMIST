/**
 * 报告引用校验（FR-05 验收）：报告里出现的每个专利号必须落在提交的 patents[] 范围内。
 * 出现未知专利号 → UI 顶部标红警告（报告不能引入不存在的专利）。
 */
import type { Patent } from "../types";

const PATENT_RE = /\b(CN|US|EP|WO|JP|KR|DE|GB|FR|CA|TW|AU)\s?D?[0-9][0-9A-Za-z/]{4,}/g;

/** 专利号归一化：大写、去空白。 */
export function normalizePatentNumber(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

/** 去掉末尾种类代码（A / B1 / U …），用于宽松匹配同一专利的不同公布层级。 */
export function basePatentNumber(normalized: string): string {
  return normalized.replace(/[A-Z]{1,2}\d?$/, "");
}

function digitCount(s: string): number {
  let c = 0;
  for (const ch of s) if (ch >= "0" && ch <= "9") c++;
  return c;
}

/** 抽取文本中出现的候选专利号（归一化、去重、保持出现顺序）。 */
export function extractPatentNumbers(markdown: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const num = normalizePatentNumber(raw);
    if (digitCount(num) < 5 || seen.has(num)) return;
    seen.add(num);
    out.push(num);
  };
  for (const m of (markdown || "").matchAll(PATENT_RE)) {
    // A 报告常写合并引用 "US9017771B2/US8541481B2"：按 "/" 拆开；
    // 但 WO2021/123456A1 这类号码内的 "/" 不是分隔符（斜杠后不是国家码开头则拼回）。
    const parts = m[0].split("/");
    if (parts.length > 1) {
      const merged: string[] = [parts[0]];
      for (const part of parts.slice(1)) {
        if (/^(CN|US|EP|WO|JP|KR|DE|GB|FR|CA|TW|AU)\s?[0-9]/i.test(part)) merged.push(part);
        else merged[merged.length - 1] += "/" + part;
      }
      for (const raw of merged) push(raw);
    } else {
      push(m[0]);
    }
  }
  return out;
}

export interface CitationReport {
  ok: boolean;
  /** 报告中出现的全部专利号（归一化） */
  cited: string[];
  /** 不在入选 patents[] 内的专利号 */
  unknown: string[];
}

/** 校验报告引用：cited ⊆ patents[]（按完整号或去种类码的基础号匹配）。 */
export function verifyCitations(markdown: string, patents: readonly Patent[]): CitationReport {
  const allowedFull = new Set<string>();
  const allowedBase = new Set<string>();
  for (const p of patents) {
    const full = normalizePatentNumber(p.patent_number || "");
    if (!full) continue;
    allowedFull.add(full);
    allowedBase.add(basePatentNumber(full));
    // 基础号本身也视为合法（报告常写 CN113698874 省略种类码）
    allowedBase.add(full);
  }

  const cited = extractPatentNumbers(markdown);
  const unknown = cited.filter((c) => {
    if (allowedFull.has(c) || allowedBase.has(c)) return false;
    return !allowedBase.has(basePatentNumber(c));
  });

  return { ok: unknown.length === 0, cited, unknown };
}
