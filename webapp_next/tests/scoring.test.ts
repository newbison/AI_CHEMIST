import { describe, expect, it } from "vitest";
import { MAX_SCORE, queryTerms, rankPatents, scorePatent } from "@/lib/scoring";
import { searchWorkflow } from "@/lib/search";
import { searchLocalCache } from "@/lib/patents";
import type { Patent } from "@/lib/types";

const NOW = new Date("2026-12-25T00:00:00Z");

function patent(over: Partial<Patent> & { patent_number: string }): Patent {
  return {
    title: "",
    assignee: "",
    snippet: "",
    publication_date: "2020-01-01",
    country: "CN",
    source: "local_cache",
    source_url: "https://patents.google.com/patent/X/zh",
    retrieved_date: "2026-12-25",
    verified: true,
    ...over,
  };
}

describe("FR-03 相关度打分（lib/scoring）", () => {
  it("满分上限 50，且分维度之和等于总分", () => {
    expect(MAX_SCORE).toBe(50);
    const s = scorePatent(
      patent({
        patent_number: "CN1",
        title: "可降解压敏胶带及其制备方法",
        snippet: "可降解压敏胶带".repeat(10),
        assignee: "可降解材料公司",
        publication_date: "2025-06-01",
      }),
      "可降解压敏胶带",
      ["可降解", "压敏胶带"],
      NOW,
    );
    const sum = Object.values(s.breakdown).reduce((a, b) => a + b, 0);
    expect(sum).toBe(s.score);
    expect(s.score).toBeLessThanOrEqual(50);
    expect(s.score).toBeGreaterThan(35);
  });

  it("查询分词：强关键词 + 中文二元组（去重）", () => {
    const terms = queryTerms("可降解压敏胶带", ["可降解"]);
    expect(terms).toContain("可降解");
    expect(terms).toContain("胶带");
    expect(new Set(terms).size).toBe(terms.length);
  });

  it("标题命中多者得分更高；未核实 / 无来源链接降分", () => {
    const good = patent({ patent_number: "A", title: "生物降解压敏胶带", snippet: "可降解压敏胶带" });
    const weak = patent({ patent_number: "B", title: "一种胶带", snippet: "", verified: false });
    const ranked = rankPatents([weak, good], "可降解压敏胶带", ["可降解", "压敏胶带"], NOW);
    expect(ranked[0].patent_number).toBe("A");
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
    expect(ranked[1].breakdown.verified).toBe(0);
  });

  it("公开日越新，新鲜度分越高；无日期为 0", () => {
    const y = (d: string) => scorePatent(patent({ patent_number: d, publication_date: d }), "x", [], NOW).breakdown.date_freshness;
    expect(y("2025-01-01")).toBeGreaterThan(y("2018-01-01"));
    expect(y("2018-01-01")).toBeGreaterThan(y("2005-01-01"));
    expect(y("")).toBe(0);
  });

  it("同分时按公开日新者优先（稳定排序）", () => {
    const a = patent({ patent_number: "A", title: "压敏胶带", publication_date: "2019-01-01" });
    const b = patent({ patent_number: "B", title: "压敏胶带", publication_date: "2024-01-01" });
    const ranked = rankPatents([a, b], "压敏胶带", [], NOW);
    expect(ranked[0].patent_number).toBe("B");
  });
});

describe("searchWorkflow：VOC → 真值库检索 → 排序 → 默认勾选", () => {
  it("可降解压敏胶带：命中 7 篇，按相关度排序，默认全选（<8）", () => {
    const b = searchWorkflow("可降解压敏胶带", "可降解压敏胶带（CTQ）", []);
    expect(b.result.matched_topic).toContain("可降解");
    expect(b.ranked).toHaveLength(7);
    expect(b.selected).toHaveLength(7);
    for (let i = 1; i < b.ranked.length; i++) {
      expect(b.ranked[i - 1].score).toBeGreaterThanOrEqual(b.ranked[i].score);
    }
  });

  it("锂电池终止胶带：命中 8 篇，默认选前 8", () => {
    const b = searchWorkflow("锂电池终止胶带，耐电解液 85°C/72h", "", []);
    expect(b.result.matched_topic).toContain("锂电池");
    expect(b.ranked).toHaveLength(8);
    expect(b.selected).toHaveLength(8);
    expect(b.selected[0]).toBe(b.ranked[0].patent_number);
  });

  it("CTQ 改写后仍可匹配（合并检索兜底）", () => {
    const b = searchWorkflow("锂电池终止胶带", "【补充】用于动力电池电芯，要求耐电解液", []);
    expect(b.result.matched_topic).toContain("锂电池");
  });

  it("未覆盖主题：0 篇，不串味", () => {
    const b = searchWorkflow("陶瓷基板 高导热 封装", "", []);
    expect(b.result.matched_topic).toBeNull();
    expect(b.ranked).toHaveLength(0);
    expect(b.selected).toHaveLength(0);
  });

  it("与直接检索一致：不修改缓存顺序", () => {
    const direct = searchLocalCache("可降解压敏胶带");
    const b = searchWorkflow("可降解压敏胶带", "", []);
    expect(b.result.patents.map((p) => p.patent_number).sort()).toEqual(
      direct.patents.map((p) => p.patent_number).sort(),
    );
  });
});
