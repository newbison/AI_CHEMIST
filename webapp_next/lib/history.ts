/**
 * FR-08 历史记录（纯浏览器 localStorage，无服务端）。
 *
 * - 保存最近 10 份分析：VOC、CTQ、选定专利号、报告全文、时间（另存内部资料以便恢复后重生成）。
 * - 不跨设备、不上传；存储损坏 / 隐私模式 / 配额不足一律安全降级（不抛异常到界面）。
 * - 同一分析（VOC + CTQ + 所选专利 + 资料名相同）重复生成时更新原记录并置顶，避免堆积重复项。
 */
import { searchWorkflow } from "./search";
import type { DocRecord, SearchOutcome } from "./types";

export const HISTORY_STORAGE_KEY = "aichemist.history.v1";
export const MAX_HISTORY = 10;

export interface HistoryEntry {
  id: string;
  /** ISO 时间（保存时刻） */
  savedAt: string;
  voc: string;
  ctq: string;
  /** 选定专利号 */
  selected: string[];
  /** 报告全文（Markdown） */
  report: string;
  /** 内部资料（可选；用于恢复后重新生成时继续作为证据） */
  doc?: DocRecord | null;
}

export interface AddHistoryInput {
  /** 传入已有 id 表示更新该条（如从历史恢复后重新生成）；否则按指纹去重或新建 */
  id?: string;
  voc: string;
  ctq: string;
  selected: readonly string[];
  report: string;
  doc?: DocRecord | null;
  /** 仅测试用：覆盖保存时间 */
  savedAt?: string;
}

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

function newId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* ignore */
  }
  return `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null;
}

/** 运行时形状校验：损坏的记录直接丢弃，不让坏数据进 UI。 */
export function isHistoryEntry(v: unknown): v is HistoryEntry {
  if (!isRecord(v)) return false;
  const e = v;
  if (typeof e.id !== "string" || e.id.trim().length === 0) return false;
  if (typeof e.savedAt !== "string" || Number.isNaN(Date.parse(e.savedAt))) return false;
  if (typeof e.voc !== "string" || typeof e.ctq !== "string" || typeof e.report !== "string") return false;
  if (!Array.isArray(e.selected) || !e.selected.every((n) => typeof n === "string")) return false;
  if (e.doc !== undefined && e.doc !== null) {
    if (!isRecord(e.doc) || typeof e.doc.name !== "string" || typeof e.doc.analysis !== "string") return false;
  }
  return true;
}

/** 同一分析的指纹：VOC + CTQ + 所选专利集合 + 资料名。 */
export function historyFingerprint(e: Pick<HistoryEntry, "voc" | "ctq" | "selected" | "doc">): string {
  const selected = [...e.selected].sort().join(",");
  return `${e.voc}\u0001${e.ctq}\u0001${selected}\u0001${e.doc?.name ?? ""}`;
}

/** 读取历史（最新在前；损坏条目被过滤）。 */
export function loadHistory(): HistoryEntry[] {
  if (!hasWindow()) return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isHistoryEntry)
      .sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0))
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

/**
 * 写入 localStorage；配额不足时逐条丢弃最旧记录再试。
 * 返回是否成功（单条新记录都放不下则返回 false，原存储保持不变）。
 */
function persist(entries: HistoryEntry[]): boolean {
  if (!hasWindow()) return false;
  let list = entries.slice(0, MAX_HISTORY);
  if (list.length === 0) {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, "[]");
      return true;
    } catch {
      return false;
    }
  }
  while (list.length > 0) {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list));
      return true;
    } catch {
      if (list.length === 1) return false;
      list = list.slice(0, -1);
    }
  }
  return false;
}

/**
 * 添加一条历史：优先按 id 更新；否则按指纹更新已有记录；再否则新建并置顶。
 * 保存失败（空报告 / 无 window / 配额）返回 null。
 */
export function addHistoryEntry(input: AddHistoryInput): HistoryEntry | null {
  if (!hasWindow()) return null;
  if (!input.voc.trim() || !input.report.trim()) return null;

  const entry: HistoryEntry = {
    id: input.id?.trim() ? input.id.trim() : newId(),
    savedAt: input.savedAt ?? new Date().toISOString(),
    voc: input.voc,
    ctq: input.ctq || input.voc,
    selected: [...input.selected],
    report: input.report,
    ...(input.doc?.analysis?.trim() ? { doc: { name: input.doc.name, analysis: input.doc.analysis } } : {}),
  };

  const existing = loadHistory();
  const byId = existing.some((e) => e.id === entry.id);
  const fp = historyFingerprint(entry);
  const rest = existing.filter((e) => e.id !== entry.id && (byId || historyFingerprint(e) !== fp));
  const next = [entry, ...rest].slice(0, MAX_HISTORY);
  return persist(next) ? entry : null;
}

/** 删除一条；返回删除后的列表。 */
export function removeHistoryEntry(id: string): HistoryEntry[] {
  const next = loadHistory().filter((e) => e.id !== id);
  return persist(next) ? next : loadHistory();
}

/** 清空全部历史。 */
export function clearHistory(): void {
  if (!hasWindow()) return;
  try {
    window.localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function getLatestHistory(): HistoryEntry | null {
  return loadHistory()[0] ?? null;
}

/** 从历史记录重建完整工作流（真值库检索 + 选定专利过滤 + 恢复的报告全文）。 */
export function restoreOutcome(entry: HistoryEntry): SearchOutcome {
  const ctq = entry.ctq || entry.voc;
  const bundle = searchWorkflow(entry.voc, ctq, []);
  const available = new Set(bundle.ranked.map((p) => p.patent_number));
  const selected = entry.selected.filter((n) => available.has(n));
  return {
    voc: entry.voc,
    ctq,
    changes: [],
    strategies: [],
    ...bundle,
    selected,
    doc: entry.doc ?? null,
    restoredReport: { id: entry.id, markdown: entry.report },
  };
}

/** 本地时间 YYYY-MM-DD HH:mm（无效时间原样返回）。 */
export function formatHistoryTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
