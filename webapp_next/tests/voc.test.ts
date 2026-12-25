import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clarifyVoc, enrichVoc, strategies } from "@/lib/voc";
import { __resetSettingsCacheForTest, saveSettings } from "@/lib/settings";

function contentResponse(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

const CLARIFY_OK = JSON.stringify({
  analysis: "可能面向动力电池或储能电芯",
  questions: [
    {
      id: "q1",
      question: "您的产品主要面向哪个应用领域？",
      options: ["动力电池电芯 — 高倍率、耐高温", "储能电芯 — 长循环、低成本", "消费电子电池 — 薄型化"],
      allow_custom: true,
    },
  ],
});

const ENRICH_OK = JSON.stringify({
  enriched_voc: "【补充】应用场景：动力电池电芯；目标：85°C/72h 电解液浸泡不脱落",
  changes: ["补充了应用场景：动力电池电芯", "明确了测试条件：85°C/72h"],
});

const STRATEGIES_OK = JSON.stringify({
  strategies: [
    { angle: "胶带本体结构", query: "pressure sensitive adhesive tape battery termination", rationale: "命中产品类" },
    { angle: "耐电解液配方", query: "acrylic adhesive electrolyte resistant battery", rationale: "命中配方类" },
  ],
  fallback_keywords: "锂电池 终止胶带 耐电解液",
});

describe("FR-01 VOC 澄清 / CTQ / 搜索角度（lib/voc）", () => {
  beforeEach(() => {
    __resetSettingsCacheForTest();
    saveSettings({ apiKey: "sk-test-key", rememberKey: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    __resetSettingsCacheForTest();
  });

  it("clarifyVoc：解析澄清问题与分析", async () => {
    const fetchMock = vi.fn(async () => contentResponse(CLARIFY_OK));
    vi.stubGlobal("fetch", fetchMock);

    const r = await clarifyVoc({ voc: "锂电池终止胶带，耐电解液" });
    expect(r.degraded).toBeUndefined();
    expect(r.analysis).toContain("动力电池");
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0].options).toHaveLength(3);
    expect(r.questions[0].allow_custom).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clarifyVoc：首次非法 JSON → 自动重试 1 次成功", async () => {
    const fetchMock = vi
      .fn(async () => contentResponse(CLARIFY_OK))
      .mockResolvedValueOnce(contentResponse("抱歉，我无法输出 JSON"));
    vi.stubGlobal("fetch", fetchMock);

    const r = await clarifyVoc({ voc: "锂电池终止胶带" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(r.questions).toHaveLength(1);
  });

  it("clarifyVoc：两次都非法 → 降级为无问题（不抛错）", async () => {
    const fetchMock = vi.fn(async () => contentResponse("not json"));
    vi.stubGlobal("fetch", fetchMock);

    const r = await clarifyVoc({ voc: "锂电池终止胶带" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(r.questions).toEqual([]);
    expect(r.degraded).toBe(true);
  });

  it("clarifyVoc：401 → 上抛 BAD_API_KEY，不重试", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(clarifyVoc({ voc: "x" })).rejects.toMatchObject({ code: "BAD_API_KEY" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("enrichVoc：无答案时不调用 LLM，原样返回", async () => {
    const fetchMock = vi.fn(async () => contentResponse(ENRICH_OK));
    vi.stubGlobal("fetch", fetchMock);

    const r = await enrichVoc({ voc: "原始 VOC", answers: [{ id: "q1", question: "Q", answer: "  " }] });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.enriched_voc).toBe("原始 VOC");
  });

  it("enrichVoc：正常合成 CTQ 与变更摘要", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => contentResponse(ENRICH_OK)));
    const r = await enrichVoc({
      voc: "锂电池终止胶带",
      answers: [{ id: "q1", question: "应用领域？", answer: "动力电池电芯" }],
    });
    expect(r.enriched_voc).toContain("【补充】");
    expect(r.changes).toHaveLength(2);
  });

  it("enrichVoc：解析失败 → 原文 + 拼接答案降级", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => contentResponse("not json")));
    const r = await enrichVoc({
      voc: "锂电池终止胶带",
      answers: [{ id: "q1", question: "应用领域？", answer: "动力电池电芯" }],
    });
    expect(r.degraded).toBe(true);
    expect(r.enriched_voc).toContain("锂电池终止胶带");
    expect(r.enriched_voc).toContain("动力电池电芯");
  });

  it("strategies：正常返回角度与降级关键词", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => contentResponse(STRATEGIES_OK)));
    const r = await strategies({ voc: "锂电池终止胶带", ctq: "CTQ 文本" });
    expect(r.strategies).toHaveLength(2);
    expect(r.strategies[0].query).toContain("adhesive");
    expect(r.fallback_keywords).toBe("锂电池 终止胶带 耐电解液");
  });

  it("strategies：解析失败 → 空角度 + 原文兜底关键词（degraded）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => contentResponse("not json")));
    const r = await strategies({ voc: "可降解压敏胶带" });
    expect(r.strategies).toEqual([]);
    expect(r.degraded).toBe(true);
    expect(r.fallback_keywords).toBe("可降解压敏胶带");
  });
});
