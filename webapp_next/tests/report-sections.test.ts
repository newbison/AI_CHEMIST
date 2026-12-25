import { describe, expect, it } from "vitest";
import {
  REPORT_GROUPS,
  REPORT_GROUP_COUNT,
  REPORT_SECTIONS,
  assembleReport,
  extractReportTitle,
  getGroup,
  groupSections,
  hasSectionHeading,
  headingLine,
  isGroupComplete,
  missingSectionNumbers,
  presentSectionNumbers,
  sectionGroupIndex,
  splitReportIntoGroups,
} from "@/lib/report/sections";

describe("18 节报告模板与 4 段分组（lib/report/sections）", () => {
  it("模板共 18 节，标题与 final_report_template 一致", () => {
    expect(REPORT_SECTIONS).toHaveLength(18);
    expect(REPORT_SECTIONS[0]).toEqual({ n: 1, title: "Executive Summary" });
    expect(REPORT_SECTIONS[17]).toEqual({ n: 18, title: "Review Gates" });
    expect(headingLine(REPORT_SECTIONS[7])).toBe("## 8. Cross-Evidence X-Y Synthesis");
  });

  it("4 段按顺序覆盖全部 18 节，无遗漏无重复", () => {
    expect(REPORT_GROUP_COUNT).toBe(4);
    const nums = REPORT_GROUPS.flatMap((g) => [...g.sections]);
    expect(nums).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(groupSections(getGroup(1)).map((s) => s.n)).toEqual([1, 2, 3, 4, 5]);
    expect(groupSections(getGroup(2)).map((s) => s.n)).toEqual([6, 7, 8]);
    expect(groupSections(getGroup(3)).map((s) => s.n)).toEqual([9, 10, 11, 12]);
    expect(groupSections(getGroup(4)).map((s) => s.n)).toEqual([13, 14, 15, 16, 17, 18]);
  });

  it("识别章节标题：支持中英文标点、不同标题层级，且不串号", () => {
    expect(hasSectionHeading("## 1. Executive Summary", 1)).toBe(true);
    expect(hasSectionHeading("### 11、Experiment Portfolio", 11)).toBe(true);
    expect(hasSectionHeading("## 2. 项目摄入", 2)).toBe(true);
    // `## 11.` 不能误判为第 1 节
    expect(hasSectionHeading("## 11. Experiment Portfolio", 1)).toBe(false);
    expect(hasSectionHeading("正文里提到 1. 不是标题", 1)).toBe(false);
  });

  it("missingSectionNumbers / isGroupComplete 按段判定", () => {
    const partial = "## 1. Executive Summary\n\n内容\n\n## 2. Project and Portfolio Intake\n\n内容";
    expect(missingSectionNumbers(partial, 1)).toEqual([3, 4, 5]);
    expect(isGroupComplete(partial, 1)).toBe(false);
    expect(isGroupComplete("## 6. A\n## 7. B\n## 8. C", 2)).toBe(true);
    expect(missingSectionNumbers("", 4)).toHaveLength(6);
  });

  it("assembleReport 拼接 4 段并去掉首尾空白", () => {
    const md = assembleReport(["  ## 1. A\n正文 ", "", "## 2. B  "]);
    expect(md).toBe("## 1. A\n正文\n\n## 2. B");
  });

  it("extractReportTitle 取第一个 H1，否则 fallback", () => {
    expect(extractReportTitle("# 可降解压敏胶带报告\n\n## 1. Executive Summary")).toBe("可降解压敏胶带报告");
    expect(extractReportTitle("## 1. Executive Summary")).toBe("R&D Portfolio Intelligence Report");
  });

  it("presentSectionNumbers 返回已出现的章节编号（排序去重）", () => {
    const md = "## 1. A\n## 3. B\n## 2. C\n## 1. A\n## 19. Z";
    expect(presentSectionNumbers(md)).toEqual([1, 2, 3]);
  });

  it("sectionGroupIndex 按分组映射章节编号", () => {
    expect(sectionGroupIndex(1)).toBe(1);
    expect(sectionGroupIndex(5)).toBe(1);
    expect(sectionGroupIndex(6)).toBe(2);
    expect(sectionGroupIndex(12)).toBe(3);
    expect(sectionGroupIndex(13)).toBe(4);
    expect(sectionGroupIndex(18)).toBe(4);
  });

  it("splitReportIntoGroups 把完整报告拆回 4 段（H1 等前导内容归第 1 段）", () => {
    const md = [
      "# 报告标题",
      "",
      "## 1. Executive Summary",
      "段1正文",
      "## 5. Evidence Mining Plan and Findings",
      "段1尾",
      "## 6. Patent Technical Extraction Summary",
      "段2正文",
      "## 9. White-Space and Design-Around Opportunities",
      "段3正文",
      "## 13. Lab Execution Plan",
      "段4正文",
      "## 18. Review Gates",
      "段4尾",
    ].join("\n");
    const groups = splitReportIntoGroups(md);
    expect(groups).toHaveLength(4);
    expect(groups[0]).toContain("# 报告标题");
    expect(groups[0]).toContain("## 5. Evidence Mining Plan and Findings");
    expect(groups[1]).toContain("## 6. Patent Technical Extraction Summary");
    expect(groups[1]).not.toContain("## 9.");
    expect(groups[2]).toContain("## 9.");
    expect(groups[3]).toContain("## 13.");
    expect(groups[3]).toContain("## 18. Review Gates");
    expect(groups.join("\n")).toContain("段4尾");
    expect(isGroupComplete(groups[3], 4)).toBe(false); // 第 14–17 节缺失
  });
});
