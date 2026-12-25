import { describe, expect, it } from "vitest";
import {
  buildContinuationRequest,
  buildGroupRequest,
  buildReportSystemPrompt,
  buildReportUserPrompt,
  truncateDetail,
} from "@/lib/prompts/report";
import { SKILL_REFERENCE } from "@/lib/prompts/skill-reference.generated";
import type { Patent } from "@/lib/types";

const PATENT: Patent = {
  patent_number: "CN113698874A",
  title: "一种可降解压敏胶及一种可降解压敏胶带",
  assignee: "某某新材料公司",
  snippet: "本发明公开了一种可降解压敏胶……180 天降解率 ≥ 90%",
  publication_date: "2022-11-25",
  country: "CN",
  source: "local_cache",
  source_url: "https://patents.google.com/patent/CN113698874A/zh",
  retrieved_date: "2026-07-07",
  verified: true,
};

describe("报告 prompt 移植（lib/prompts/report）", () => {
  it("system prompt 中文版沿用旧文案（角色 + 关键规则）", () => {
    const sp = buildReportSystemPrompt("zh");
    expect(sp).toContain("你是一个 R&D 智能报告生成器");
    expect(sp).toContain("严格遵循用户消息中给出的 workflow 和 rubric");
    expect(sp).toContain("不要把专利 claim 当作实验证据");
    expect(sp).toContain("不要给出法律 FTO 结论");
    expect(sp.length).toBeGreaterThan(400);
  });

  it("system prompt 英文版沿用旧文案", () => {
    const sp = buildReportSystemPrompt("en");
    expect(sp).toContain("You are an R&D intelligence report generator playing two roles");
    expect(sp).toContain("Do not give legal FTO conclusions");
  });

  it("user prompt：任务指令 → VOC → 专利 → skill 参考材料", () => {
    const up = buildReportUserPrompt("可降解压敏胶带 VOC", [PATENT]);
    expect(up).toContain("# 任务：深度分析专利并生成 R&D 智能报告");
    expect(up).toContain("下方共有 1 篇专利（其中 0 篇包含完整文本）");
    expect(up).toContain("# 用户 VOC");
    expect(up).toContain("可降解压敏胶带 VOC");
    expect(up).toContain("## 专利 1: CN113698874A 【仅摘要】");
    expect(up).toContain("- 受让人: 某某新材料公司");
    expect(up).toContain("https://patents.google.com/patent/CN113698874A/zh");
    // 参考材料原样附在末尾（与 legacy _build_skill_reference 完全一致）
    expect(up.endsWith(SKILL_REFERENCE)).toBe(true);
    expect(up).toContain("# 参考材料：编排器 Skill (rd-portfolio-rd-intelligence)");
    expect(up).toContain("# 参考材料：抽取器 Skill (patent-xy-extraction-skill)");
    // 原样沿用导致 prompt 较长（含完整 skill 参考）
    expect(up.length).toBeGreaterThan(65000);
  });

  it("user prompt 支持 doc_analysis 与详情文本（detailing 截断）", () => {
    const withDetail = {
      ...PATENT,
      detail_text: "[Abstract]\n摘要\n\n[Claims]\n1. 权利要求\n\n[Description] " + "X".repeat(100),
    };
    const up = buildReportUserPrompt("voc", [withDetail], "参考资料分析：补充了 X 数据");
    expect(up).toContain("# 用户上传的参考资料分析");
    expect(up).toContain("1 篇包含完整文本");
    expect(up).toContain("【完整文本】");
    expect(up).toContain("- 详情文本:");
  });

  it("truncateDetail 保留 Abstract+Claims、按预算截断 Description", () => {
    const detail = "[Abstract]\nA\n\n[Claims]\nC\n\n[Description] " + "D".repeat(500);
    const out = truncateDetail(detail, 100);
    expect(out).toContain("[Abstract]\nA");
    expect(out).toContain("[Claims]\nC");
    expect(out).toContain("...(省略");
    const zero = truncateDetail(detail, 0);
    expect(zero).toContain("[Description] (已截断，共省略");
    expect(truncateDetail(detail, 5000)).toBe(detail);
    expect(truncateDetail("no marker " + "x".repeat(7000), 10).length).toBe(6000);
  });

  it("分段指令：第 1 段要求只输出 1–5 节，第 4 段只输出 13–18 节", () => {
    const g1 = buildGroupRequest({ groupIndex: 1, lang: "zh" });
    expect(g1).toContain("只输出**第 1–5 节");
    expect(g1).toContain("- 1. Executive Summary");
    expect(g1).toContain("- 5. Evidence Mining Plan and Findings");
    expect(g1).not.toContain("- 6. Patent Technical Extraction Summary");

    const g4 = buildGroupRequest({ groupIndex: 4, lang: "zh" });
    expect(g4).toContain("第 13–18 节");
    expect(g4).toContain("- 18. Review Gates");

    const g2en = buildGroupRequest({ groupIndex: 2, lang: "en" });
    expect(g2en).toContain("outputs **only** sections 6–8");
  });

  it("分段指令：带前文时附上已生成内容（承接上下文）", () => {
    const req = buildGroupRequest({ groupIndex: 2, priorText: "## 1. Executive Summary\n前文内容", lang: "zh" });
    expect(req).toContain("## 已生成的前文");
    expect(req).toContain("前文内容");
  });

  it("续写指令只列出缺失章节", () => {
    const req = buildContinuationRequest([4, 5], 1, "zh");
    expect(req).toContain("## 4. CTQ Matrix");
    expect(req).toContain("## 5. Evidence Mining Plan and Findings");
    expect(req).not.toContain("## 1. Executive Summary");
    const en = buildContinuationRequest([7], 2, "en");
    expect(en).toContain("## 7. Test Method Comparability");
  });
});
