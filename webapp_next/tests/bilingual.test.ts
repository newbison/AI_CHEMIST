import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detectLang, normalizeLang, t } from "@/lib/i18n";
import { searchLocalCache } from "@/lib/patents";
import { buildReportUserPrompt } from "@/lib/prompts/report";
import { SAMPLE_VOCS, SAMPLE_VOCS_EN, sampleVocs } from "@/lib/samples";
import { __resetSettingsCacheForTest, saveSettings } from "@/lib/settings";
import { clarifyVoc, enrichVoc, strategies } from "@/lib/voc";

function contentResponse(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("语言检测与字典", () => {
  it("normalizeLang 只接受 zh / en", () => {
    expect(normalizeLang("zh")).toBe("zh");
    expect(normalizeLang("en")).toBe("en");
    expect(normalizeLang("EN")).toBeNull();
    expect(normalizeLang("fr")).toBeNull();
    expect(normalizeLang(undefined)).toBeNull();
  });

  it("detectLang 优先级：URL ?lang= → 本地保存 → 浏览器语言 → 中文兜底", () => {
    expect(detectLang({ query: "en", stored: "zh", browser: "zh-CN" })).toBe("en");
    expect(detectLang({ query: "zh", stored: "en", browser: "en-US" })).toBe("zh");
    expect(detectLang({ query: "fr", stored: "en", browser: "zh-CN" })).toBe("en");
    expect(detectLang({ stored: "en", browser: "zh-CN" })).toBe("en");
    expect(detectLang({ browser: "zh-CN" })).toBe("zh");
    expect(detectLang({ browser: "en-GB" })).toBe("en");
    expect(detectLang({ browser: "ja-JP" })).toBe("en");
    expect(detectLang({})).toBe("zh");
  });

  it("中英字典同一 key 返回对应语言", () => {
    expect(t("zh", "meta.title")).toContain("从客户 VOC 到研发决策");
    expect(t("en", "meta.title")).toContain("From Customer VOC to R&D Decisions");
    expect(t("zh", "rp.rawVocPrefix")).toBe("客户原始 VOC：");
    expect(t("en", "rp.rawVocPrefix")).toBe("Customer's original VOC: ");
  });
});

describe("英文输入可直接命中真值库", () => {
  it("英文可降解压敏胶带 → 可降解主题 7 篇", () => {
    const r = searchLocalCache("Biodegradable pressure-sensitive adhesive tape for carton sealing, PLA/PBAT backing");
    expect(r.matched_topic).toContain("可降解");
    expect(r.total).toBe(7);
  });

  it("英文锂电池终止胶带 → 电池主题 8 篇", () => {
    const r = searchLocalCache("Lithium-ion battery cell termination tape, electrolyte resistant at 85 °C");
    expect(r.matched_topic).toContain("锂电池");
    expect(r.total).toBe(8);
  });

  it("词边界：display / plastic 不会被 PLA 误命中（不串味）", () => {
    expect(searchLocalCache("Transparent conductive film for flexible OLED display").matched_topic).toBeNull();
    expect(searchLocalCache("plastic recycling process").matched_topic).toBeNull();
  });

  it("中文命中行为不变", () => {
    expect(searchLocalCache("可降解压敏胶带").total).toBe(7);
    expect(searchLocalCache("压敏胶").matched_topic).toBeNull();
  });
});

describe("双语示例 VOC", () => {
  it("中英各 10 条且一一对应；未覆盖主题仍落到空态", () => {
    expect(SAMPLE_VOCS).toHaveLength(10);
    expect(SAMPLE_VOCS_EN).toHaveLength(10);
    expect(sampleVocs("zh")).toBe(SAMPLE_VOCS);
    expect(sampleVocs("en")).toBe(SAMPLE_VOCS_EN);
    expect(searchLocalCache(SAMPLE_VOCS[0]).matched_topic).toContain("锂电池");
    expect(searchLocalCache(SAMPLE_VOCS_EN[0]).matched_topic).toContain("锂电池");
    expect(searchLocalCache(SAMPLE_VOCS_EN[1]).matched_topic).toContain("可降解");
    expect(searchLocalCache(SAMPLE_VOCS_EN[2]).matched_topic).toBeNull();
    expect(searchLocalCache(SAMPLE_VOCS[8]).matched_topic).toContain("Solventum");
    expect(searchLocalCache(SAMPLE_VOCS_EN[8]).matched_topic).toContain("Solventum");
    expect(searchLocalCache(SAMPLE_VOCS[9]).matched_topic).toContain("负压");
    expect(searchLocalCache(SAMPLE_VOCS_EN[9]).matched_topic).toContain("负压");
  });
});

describe("VOC 链路英文输出", () => {
  beforeEach(() => {
    __resetSettingsCacheForTest();
    saveSettings({ apiKey: "sk-test-key", rememberKey: true });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    __resetSettingsCacheForTest();
  });

  it("clarifyVoc(lang=en) 发送英文提示词并解析问题", async () => {
    const fetchMock = vi.fn(async () =>
      contentResponse(
        JSON.stringify({
          analysis: "Likely battery or industrial tape applications",
          questions: [
            {
              id: "q1",
              question: "Which application area is your product mainly for?",
              options: ["Power battery cells — high-rate, heat resistant", "Energy storage cells — long cycle life"],
              allow_custom: true,
            },
          ],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const r = await clarifyVoc({ voc: "electrolyte-resistant battery tape" }, { lang: "en" });
    expect(r.questions[0].question).toContain("application area");
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.messages[0].content).toContain("You are an expert in materials science product applications");
    expect(body.messages[0].content).not.toContain("你是材料科学产品应用领域专家");
  });

  it("enrichVoc(lang=en) 失败降级为英文提示", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => contentResponse("not json")));
    const r = await enrichVoc(
      { voc: "battery tape", answers: [] },
      { lang: "en" },
    );
    // 没有答案时不调用模型
    expect(r.enriched_voc).toBe("battery tape");

    const r2 = await enrichVoc(
      { voc: "battery tape", answers: [{ id: "q1", question: "Q", answer: "power cells" }] },
      { lang: "en" },
    );
    expect(r2.degraded).toBe(true);
    expect(r2.enriched_voc).toContain("[Clarification answers]");
    expect(r2.changes[0]).toContain("AI parsing failed");
  });

  it("strategies(lang=en) 发送英文提示词并保留中文 fallback_keywords", async () => {
    const fetchMock = vi.fn(async () =>
      contentResponse(
        JSON.stringify({
          strategies: [{ angle: "Tape structure", query: "battery termination tape", rationale: "product patents" }],
          fallback_keywords: "锂电池 终止胶带",
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const r = await strategies({ voc: "battery tape" }, { lang: "en" });
    expect(r.strategies[0].angle).toBe("Tape structure");
    expect(r.fallback_keywords).toBe("锂电池 终止胶带");
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.messages[0].content).toContain("You are a patent search strategy expert");
    expect(body.messages[0].content).toContain("fallback_keywords");
  });
});

describe("报告 prompt 英文版", () => {
  const PATENT = {
    patent_number: "CN202411184457",
    title: "Electrolyte-resistant pressure-sensitive adhesive",
    assignee: "SIDIKE New Materials",
    snippet: "Adds a tert-butyl calix[6]arene to suppress swelling in electrolyte.",
    publication_date: "2024-11-29",
    country: "CN",
    source: "local_cache" as const,
    source_url: "https://example.com/CN202411184457",
    retrieved_date: "2026-06-19",
    verified: true,
  };

  it("有专利：英文任务说明与字段标签，中文版保持原样", () => {
    const en = buildReportUserPrompt("battery tape", [PATENT], undefined, "en");
    expect(en).toContain("# Task: analyze the selected patents in depth");
    expect(en).toContain("# User VOC");
    expect(en).toContain("# Selected patents (1 total");
    expect(en).toContain("- Title: Electrolyte-resistant pressure-sensitive adhesive");
    expect(en).toContain("[Abstract only]");

    const zh = buildReportUserPrompt("锂电池终止胶带", [PATENT]);
    expect(zh).toContain("# 任务：深度分析专利并生成 R&D 智能报告");
    expect(zh).toContain("# 入选专利（共 1 篇");
    expect(zh).toContain("- 标题: Electrolyte-resistant pressure-sensitive adhesive");
  });

  it("零专利（仅内部资料）：英文边界说明", () => {
    const en = buildReportUserPrompt("battery tape", [], "## Document: spec.pdf", "en");
    expect(en).toContain("No patents were selected");
    expect(en).toContain("# Analysis of the user-uploaded reference document");
    expect(en).toContain("Do not cite or invent any patent numbers");
  });
});
