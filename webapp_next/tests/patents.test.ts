import { describe, expect, it } from "vitest";
import { getStoreSummary, normalizeQuery, searchLocalCache } from "@/lib/patents";

describe("本地真值检索（FR-02）", () => {
  it("可降解压敏胶带 → 只命中可降解主题，7 篇，不含电池胶带", () => {
    const r = searchLocalCache("可降解压敏胶带");
    expect(r.matched_topic).toContain("可降解");
    expect(r.total).toBe(7);
    expect(r.patents).toHaveLength(7);
    expect(r.patents.every((p) => p.source === "local_cache" && p.source_url.startsWith("http"))).toBe(true);
    expect(r.patents.some((p) => p.patent_number === "CN202411184457")).toBe(false);
  });

  it("锂电池终止胶带 → 只命中电池主题，8 篇，不含可降解专利", () => {
    const r = searchLocalCache("锂电池终止胶带");
    expect(r.matched_topic).toContain("锂电池");
    expect(r.total).toBe(8);
    expect(r.patents.some((p) => p.patent_number === "CN113698874A")).toBe(false);
  });

  it("泛词「压敏胶」不串味 → 0 篇，matched_topic=null", () => {
    const r = searchLocalCache("压敏胶");
    expect(r.matched_topic).toBeNull();
    expect(r.total).toBe(0);
    expect(r.patents).toHaveLength(0);
  });

  it("空串与无关查询 → 空结果", () => {
    expect(searchLocalCache("").total).toBe(0);
    expect(searchLocalCache("   ").total).toBe(0);
    expect(searchLocalCache("量子计算 芯片 散热").matched_topic).toBeNull();
  });

  it("查询归一化：空格 / 标点不影响命中", () => {
    expect(searchLocalCache("可降解 压敏胶带（2024）").total).toBe(7);
    expect(normalizeQuery(" 锂电池·终止胶带 ")).toBe("锂电池终止胶带");
  });

  it("summary 统计正确", () => {
    const s = getStoreSummary();
    expect(s.version).toBe(2);
    expect(s.topics).toHaveLength(2);
    expect(s.total).toBe(15);
  });
});
