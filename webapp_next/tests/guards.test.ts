import { describe, expect, it } from "vitest";
import { assertRealPatent } from "@/lib/guards";
import type { Patent } from "@/lib/types";

const base: Patent = {
  patent_number: "CN900000001",
  title: "一种测试用压敏胶",
  assignee: "",
  snippet: "",
  publication_date: "",
  country: "CN",
  source: "local_cache",
  source_url: "https://example.com/CN900000001",
  retrieved_date: "2026-01-01",
  verified: true,
};

describe("反编造守卫（NFR-01）", () => {
  it("合法专利通过", () => {
    expect(assertRealPatent(base)).toBe(base);
  });

  it("LLM 来源被拒绝", () => {
    expect(() => assertRealPatent({ ...base, source: "llm_generated" as never })).toThrow(/非法专利来源/);
  });

  it("缺少 source_url 被拒绝", () => {
    expect(() => assertRealPatent({ ...base, source_url: "   " })).toThrow(/source_url/);
  });

  it("缺少专利号 / 标题被拒绝", () => {
    expect(() => assertRealPatent({ ...base, patent_number: "" })).toThrow(/patent_number/);
    expect(() => assertRealPatent({ ...base, title: "" })).toThrow(/标题/);
  });
});
