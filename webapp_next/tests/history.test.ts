import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HISTORY_STORAGE_KEY,
  MAX_HISTORY,
  addHistoryEntry,
  clearHistory,
  formatHistoryTime,
  getLatestHistory,
  historyFingerprint,
  isHistoryEntry,
  loadHistory,
  removeHistoryEntry,
  restoreOutcome,
  type AddHistoryInput,
  type HistoryEntry,
} from "@/lib/history";

class FakeStorage {
  map = new Map<string, string>();
  /** 模拟配额：写入值超过该长度即抛 QuotaExceededError */
  limit: number | null = null;
  getItem(k: string): string | null {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    if (this.limit !== null && v.length > this.limit) throw new Error("QuotaExceededError");
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

let storage: FakeStorage;

function input(over: Partial<AddHistoryInput> & { voc: string }): AddHistoryInput {
  return {
    ctq: over.voc,
    selected: ["CN113698874A"],
    report: `# 报告 ${over.voc}\n\n正文`,
    ...over,
  };
}

beforeEach(() => {
  storage = new FakeStorage();
  vi.stubGlobal("window", { localStorage: storage });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("FR-08 历史记录（lib/history）", () => {
  it("无 window（SSR）时安全降级：读为空、写返回 null", () => {
    vi.unstubAllGlobals();
    expect(loadHistory()).toEqual([]);
    expect(addHistoryEntry(input({ voc: "x" }))).toBeNull();
    expect(getLatestHistory()).toBeNull();
    expect(() => clearHistory()).not.toThrow();
  });

  it("保存并读取：最新在前，字段完整保留（含选专利与内部资料）", () => {
    const a = addHistoryEntry(
      input({ voc: "可降解压敏胶带", savedAt: "2026-12-25T01:00:00.000Z", doc: { name: "实验记录.pdf", analysis: "## 文档" } }),
    );
    const b = addHistoryEntry(input({ voc: "锂电池终止胶带", savedAt: "2026-12-25T02:00:00.000Z" }));
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();

    const list = loadHistory();
    expect(list.map((e) => e.voc)).toEqual(["锂电池终止胶带", "可降解压敏胶带"]);
    expect(list[1].doc).toEqual({ name: "实验记录.pdf", analysis: "## 文档" });
    expect(list[1].selected).toEqual(["CN113698874A"]);
    expect(list[0].report).toContain("# 报告 锂电池终止胶带");
    expect(getLatestHistory()?.voc).toBe("锂电池终止胶带");
    expect(storage.getItem(HISTORY_STORAGE_KEY)).toBeTruthy();
  });

  it("最多保留 10 份：超过后丢弃最旧记录", () => {
    for (let i = 0; i < 12; i++) {
      addHistoryEntry(
        input({ voc: `主题 ${i}`, savedAt: `2026-12-25T${String(i).padStart(2, "0")}:00:00.000Z` }),
      );
    }
    const list = loadHistory();
    expect(list).toHaveLength(MAX_HISTORY);
    expect(list[0].voc).toBe("主题 11");
    expect(list[9].voc).toBe("主题 2");
  });

  it("同一分析（VOC + CTQ + 专利集合 + 资料名）重复保存时更新原记录并置顶，不堆积重复项", () => {
    addHistoryEntry(input({ voc: "可降解压敏胶带", report: "# 第一版", savedAt: "2026-12-25T01:00:00.000Z" }));
    addHistoryEntry(input({ voc: "其它主题", savedAt: "2026-12-25T01:30:00.000Z" }));
    const updated = addHistoryEntry(
      input({ voc: "可降解压敏胶带", selected: ["CN113698874A"], report: "# 第二版", savedAt: "2026-12-25T02:00:00.000Z" }),
    );

    const list = loadHistory();
    expect(list).toHaveLength(2);
    expect(list[0].voc).toBe("可降解压敏胶带");
    expect(list[0].report).toBe("# 第二版");
    expect(list[0].id).toBe(updated?.id);
    expect(list[1].voc).toBe("其它主题");

    // 不同专利集合视为不同分析
    addHistoryEntry(input({ voc: "可降解压敏胶带", selected: ["CN102417801B"], report: "# 第三版" }));
    expect(loadHistory()).toHaveLength(3);
  });

  it("传入已有 id 时原位更新（从历史恢复后重新生成）", () => {
    const first = addHistoryEntry(input({ voc: "A", savedAt: "2026-12-25T01:00:00.000Z" }));
    addHistoryEntry(input({ voc: "B", savedAt: "2026-12-25T02:00:00.000Z" }));
    const again = addHistoryEntry(
      input({ id: first?.id, voc: "A", report: "# A 新版", savedAt: "2026-12-25T03:00:00.000Z" }),
    );
    const list = loadHistory();
    expect(list).toHaveLength(2);
    expect(list[0].id).toBe(first?.id);
    expect(again?.id).toBe(first?.id);
    expect(list[0].report).toBe("# A 新版");
  });

  it("损坏 / 不合法的存储数据被忽略，合法条目按时间倒序返回", () => {
    storage.map.set(HISTORY_STORAGE_KEY, "{not json");
    expect(loadHistory()).toEqual([]);

    const valid: HistoryEntry = {
      id: "ok",
      savedAt: "2026-12-25T01:00:00.000Z",
      voc: "可降解压敏胶带",
      ctq: "CTQ",
      selected: [],
      report: "# R",
    };
    storage.map.set(
      HISTORY_STORAGE_KEY,
      JSON.stringify([
        valid,
        { ...valid, id: "older", savedAt: "2026-12-24T01:00:00.000Z" },
        { ...valid, id: "no-report", report: 123 },
        { ...valid, id: "bad-selected", selected: [1] },
        { ...valid, id: "bad-date", savedAt: "not-a-date" },
        { ...valid, id: "bad-doc", doc: { name: "x" } },
        null,
      ]),
    );
    expect(loadHistory().map((e) => e.id)).toEqual(["ok", "older"]);
    expect(isHistoryEntry(valid)).toBe(true);
    expect(isHistoryEntry({ ...valid, id: "" })).toBe(false);
  });

  it("空 VOC / 空报告不保存", () => {
    expect(addHistoryEntry(input({ voc: "   " }))).toBeNull();
    expect(addHistoryEntry(input({ voc: "A", report: "   " }))).toBeNull();
    expect(loadHistory()).toEqual([]);
  });

  it("配额不足时逐条丢弃最旧记录后仍尽量保存最新记录", () => {
    for (let i = 0; i < 3; i++) {
      addHistoryEntry(
        input({ voc: `主题 ${i}`, savedAt: `2026-12-25T0${i}:00:00.000Z`, report: `# R${i}\n${"x".repeat(60)}` }),
      );
    }
    const twoEntries = JSON.stringify(loadHistory().slice(0, 2));
    storage.limit = twoEntries.length + 5;

    const saved = addHistoryEntry(
      input({ voc: "最新主题", savedAt: "2026-12-25T09:00:00.000Z", report: `# NEW\n${"y".repeat(60)}` }),
    );
    expect(saved).not.toBeNull();
    const list = loadHistory();
    expect(list.length).toBeLessThan(4);
    expect(list[0].voc).toBe("最新主题");

    // 单条都放不下：返回 null，且不破坏已有存储
    const before = storage.getItem(HISTORY_STORAGE_KEY);
    storage.limit = 5;
    expect(addHistoryEntry(input({ voc: "超大", report: "z".repeat(200) }))).toBeNull();
    expect(storage.getItem(HISTORY_STORAGE_KEY)).toBe(before);
  });

  it("删除单条 / 清空全部", () => {
    const a = addHistoryEntry(input({ voc: "A" }));
    addHistoryEntry(input({ voc: "B" }));
    const afterRemove = removeHistoryEntry(a?.id ?? "");
    expect(afterRemove.map((e) => e.voc)).toEqual(["B"]);
    expect(loadHistory().map((e) => e.voc)).toEqual(["B"]);

    // 删除最后一条：返回空数组且持久化为 []
    const bId = loadHistory()[0].id;
    expect(removeHistoryEntry(bId)).toEqual([]);
    expect(loadHistory()).toEqual([]);
    expect(storage.getItem(HISTORY_STORAGE_KEY)).toBe("[]");

    clearHistory();
    expect(loadHistory()).toEqual([]);
    expect(storage.getItem(HISTORY_STORAGE_KEY)).toBeNull();
  });

  it("restoreOutcome：重建真值库检索、过滤已不存在的专利号，并带回报告与内部资料", () => {
    const entry: HistoryEntry = {
      id: "h1",
      savedAt: "2026-12-25T01:00:00.000Z",
      voc: "可降解压敏胶带",
      ctq: "可降解压敏胶带 180 天降解率 ≥ 90%",
      selected: ["CN113698874A", "NOT-EXIST"],
      report: "# 恢复的报告\n\n## 1. Executive Summary\n内容",
      doc: { name: "内部实验.pdf", analysis: "## 文档: 内部实验.pdf" },
    };
    const out = restoreOutcome(entry);
    expect(out.voc).toBe("可降解压敏胶带");
    expect(out.result.matched_topic).toContain("可降解");
    expect(out.ranked.length).toBeGreaterThan(0);
    expect(out.selected).toEqual(["CN113698874A"]);
    expect(out.doc).toEqual(entry.doc);
    expect(out.restoredReport).toEqual({ id: "h1", markdown: entry.report });

    // 未覆盖主题：不编造专利，仍可查看恢复的报告
    const miss = restoreOutcome({ ...entry, voc: "完全未覆盖的主题", ctq: "", selected: ["X"] });
    expect(miss.result.matched_topic).toBeNull();
    expect(miss.ranked).toEqual([]);
    expect(miss.selected).toEqual([]);
    expect(miss.restoredReport?.markdown).toBe(entry.report);
  });

  it("fingerprint 与专利顺序无关；formatHistoryTime 输出本地 YYYY-MM-DD HH:mm", () => {
    const base = { voc: "A", ctq: "B", selected: ["P1", "P2"], doc: null };
    expect(historyFingerprint(base)).toBe(historyFingerprint({ ...base, selected: ["P2", "P1"] }));
    expect(historyFingerprint(base)).not.toBe(historyFingerprint({ ...base, doc: { name: "x", analysis: "" } }));

    const local = new Date(2026, 11, 25, 9, 5, 0);
    expect(formatHistoryTime(local.toISOString())).toBe("2026-12-25 09:05");
    expect(formatHistoryTime("bad")).toBe("bad");
  });
});
