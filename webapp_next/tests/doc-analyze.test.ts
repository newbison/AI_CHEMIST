import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_DOC_ANALYSIS_CHARS,
  analyzeDoc,
  formatDocAnalysisForReport,
  normalizeAnalysis,
} from "@/lib/doc/analyze";
import { AppError } from "@/lib/errors";
import { __resetSettingsCacheForTest, saveSettings } from "@/lib/settings";

function contentResponse(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

const DOC_TEXT = "本试验比较了三种丙烯酸酯压敏胶配方。配方 A 在 85°C/72h 电解液浸泡后剥离力保持率 82%。";
const DOC_NAME = "内部实验报告-2026Q3.docx";

const ANALYSIS_OK = JSON.stringify({
  summary: "内部实验报告，比较三种丙烯酸酯压敏胶配方的耐电解液性能。",
  xItems: ["配方 A：丙烯酸酯共聚物 + 交联剂 0.8 phr（§2.1）", "固化条件：120°C × 3min（表 1）"],
  yItems: ["85°C/72h 电解液浸泡后剥离力保持率 82%（表 2）"],
  insights: ["配方 A 的保持率高于 VOC 目标的 80%。"],
});

describe("FR-04 文档 AI 分析（lib/doc/analyze）", () => {
  beforeEach(() => {
    __resetSettingsCacheForTest();
    saveSettings({ apiKey: "sk-test-key", rememberKey: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    __resetSettingsCacheForTest();
  });

  it("analyzeDoc：解析 summary / xItems / yItems / insights，并把文档文本与 VOC 送进 prompt", async () => {
    const fetchMock = vi.fn(async () => contentResponse(ANALYSIS_OK));
    vi.stubGlobal("fetch", fetchMock);

    const r = await analyzeDoc({ text: DOC_TEXT, docName: DOC_NAME, voc: "可降解压敏胶带" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r.degraded).toBeUndefined();
    expect(r.docName).toBe(DOC_NAME);
    expect(r.summary).toContain("三种丙烯酸酯压敏胶");
    expect(r.xItems).toHaveLength(2);
    expect(r.yItems).toHaveLength(1);
    expect(r.insights).toHaveLength(1);

    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.stream).toBe(false);
    expect(body.max_tokens).toBe(2048);
    const prompt = body.messages[0].content as string;
    expect(prompt).toContain(DOC_NAME);
    expect(prompt).toContain("配方 A");
    expect(prompt).toContain("可降解压敏胶带");
    expect(prompt).toContain("summary");
  });

  it("normalizeAnalysis：宽松接住对象数组 / 非数组字段 / 别名字段", () => {
    const a = normalizeAnalysis(
      { summary: " 概述 ", xItems: [{ item: "单体组成", detail: "BA/AA 90:10" }], yItems: "单一字符串结果", insights: ["洞察 1", null, 42] },
      "d.pdf",
    );
    expect(a).not.toBeNull();
    expect(a!.summary).toBe("概述");
    expect(a!.xItems).toEqual(["单体组成 — BA/AA 90:10"]);
    expect(a!.yItems).toEqual(["单一字符串结果"]);
    expect(a!.insights).toEqual(["洞察 1", "42"]);

    expect(normalizeAnalysis({}, "d.pdf")).toBeNull();
    expect(normalizeAnalysis(null, "d.pdf")).toBeNull();
    expect(normalizeAnalysis([1, 2], "d.pdf")).toBeNull();
  });

  it("analyzeDoc：模型输出无法用时重试 1 次后降级为原文摘录（不抛错）", async () => {
    const fetchMock = vi.fn(async () => contentResponse("不是 JSON 也不是对象"));
    vi.stubGlobal("fetch", fetchMock);

    const r = await analyzeDoc({ text: DOC_TEXT, docName: DOC_NAME });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(r.degraded).toBe(true);
    expect(r.summary.startsWith(DOC_TEXT.slice(0, 20))).toBe(true);
    expect(r.xItems).toEqual([]);
    expect(r.insights).toEqual([]);
  });

  it("analyzeDoc：401 认证错误直接上抛 BAD_API_KEY（不重试、不降级）", async () => {
    const fetchMock = vi.fn(async () => new Response("unauthorized", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(analyzeDoc({ text: DOC_TEXT, docName: DOC_NAME })).rejects.toMatchObject({ code: "BAD_API_KEY" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("analyzeDoc：未配置 Key 抛 NO_API_KEY 且不发请求；空文本直接降级", async () => {
    saveSettings({ apiKey: "" });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(analyzeDoc({ text: DOC_TEXT, docName: DOC_NAME })).rejects.toBeInstanceOf(AppError);
    expect(fetchMock).not.toHaveBeenCalled();

    const empty = await analyzeDoc({ text: "   ", docName: DOC_NAME });
    expect(empty.degraded).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("formatDocAnalysisForReport：Markdown 分段含文档名 / 摘要 / X / Y / 洞察，中英标签切换", () => {
    const md = formatDocAnalysisForReport(
      {
        docName: DOC_NAME,
        summary: "摘要文本",
        xItems: ["X1", "X2"],
        yItems: ["Y1"],
        insights: ["I1"],
      },
      "zh",
    );
    expect(md).toContain(`## 文档: ${DOC_NAME}`);
    expect(md).toContain("**摘要**: 摘要文本");
    expect(md).toContain("**X（材料 / 工艺参数）**\n- X1\n- X2");
    expect(md).toContain("**Y（性能 / 结果）**\n- Y1");
    expect(md).toContain("**关键洞察**\n- I1");

    const en = formatDocAnalysisForReport(
      { docName: "d.pdf", summary: "S", xItems: ["X"], yItems: [], insights: [] },
      "en",
    );
    expect(en).toContain("## Document: d.pdf");
    expect(en).toContain("**Summary**: S");
    expect(en).toContain("**X (materials / process parameters)**");
    expect(en).not.toContain("关键洞察");
  });

  it("formatDocAnalysisForReport：总长封顶到 MAX_DOC_ANALYSIS_CHARS", () => {
    const md = formatDocAnalysisForReport(
      {
        docName: "big.pdf",
        summary: "字".repeat(MAX_DOC_ANALYSIS_CHARS + 500),
        xItems: ["x".repeat(1000)],
        yItems: [],
        insights: [],
      },
      "zh",
    );
    expect(md.length).toBeLessThanOrEqual(MAX_DOC_ANALYSIS_CHARS + 30);
    expect(md).toContain("[...已截断]");
  });
});
