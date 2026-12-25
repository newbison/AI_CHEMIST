import { describe, expect, it } from "vitest";
import {
  firstH1,
  isTableSeparator,
  parseInline,
  parseMarkdown,
  splitTableRow,
  stripInline,
} from "@/lib/export/markdown";
import { buildDocxDocument, exportDocxBuffer } from "@/lib/export/docx";
import { buildPptx, buildSlideSpecs, expandContentSlide, exportPptxBuffer } from "@/lib/export/pptx";
import { REPORT_SECTIONS, getGroup } from "@/lib/report/sections";

const SAMPLE_REPORT = [
  "# 可降解压敏胶带 R&D 智能报告",
  "",
  "## 1. Executive Summary",
  "",
  "- 客户需求：180 天降解率 ≥ 90%",
  "- 主要杠杆：**PLA/PBAT 基材** + 丙烯酸酯压敏胶",
  "",
  "## 2. Project and Portfolio Intake",
  "",
  "| 项 | 内容 |",
  "| --- | --- |",
  "| Project | 可降解压敏胶带 |",
  "| Platform | 压敏胶 |",
  "",
  "> 引用：CN113698874A",
  "",
  "```text",
  "DOE R1: 3 factors",
  "```",
  "",
  "## 3. VOC Translation",
  "",
  "1. 土壤降解 ≥ 90%",
  "2. 初粘 ≥ 8 号钢球",
].join("\n");

function fullReport(): string {
  const parts: string[] = ["# R&D 智能报告", ""];
  for (const group of [1, 2, 3, 4]) {
    for (const n of getGroup(group).sections) {
      const s = REPORT_SECTIONS.find((x) => x.n === n)!;
      parts.push(`## ${n}. ${s.title}`, "", `- 第 ${n} 节要点，引用 CN113698874A`, "");
      if (n === 4) {
        parts.push("| Customer Need | CTQ | Y Metric |", "| --- | --- | --- |", "| 可降解 | 180 天 ≥ 90% | 降解率 |", "");
      }
      if (n === 12) {
        const rows = Array.from({ length: 20 }, (_, i) => `| R${i + 1} | Factor ${i + 1} | Level |`);
        parts.push("| Run | Factor | Level |", "| --- | --- | --- |", ...rows, "");
      }
    }
  }
  return parts.join("\n");
}

describe("导出用 Markdown 解析（lib/export/markdown）", () => {
  it("解析标题 / 列表 / 表格 / 引用 / 代码块", () => {
    const blocks = parseMarkdown(SAMPLE_REPORT);
    expect(blocks[0]).toEqual({ type: "heading", level: 1, text: "可降解压敏胶带 R&D 智能报告" });
    expect(blocks[1]).toEqual({ type: "heading", level: 2, text: "1. Executive Summary" });
    expect(blocks[2]).toEqual({
      type: "list",
      ordered: false,
      items: [
        { text: "客户需求：180 天降解率 ≥ 90%", level: 0 },
        { text: "主要杠杆：**PLA/PBAT 基材** + 丙烯酸酯压敏胶", level: 0 },
      ],
    });
    const table = blocks.find((b) => b.type === "table");
    expect(table).toEqual({
      type: "table",
      headers: ["项", "内容"],
      rows: [
        ["Project", "可降解压敏胶带"],
        ["Platform", "压敏胶"],
      ],
    });
    expect(blocks.find((b) => b.type === "quote")).toEqual({ type: "quote", text: "引用：CN113698874A" });
    expect(blocks.find((b) => b.type === "code")).toEqual({ type: "code", text: "DOE R1: 3 factors" });
    expect(blocks[blocks.length - 1]).toMatchObject({ type: "list", ordered: true });
  });

  it("行内解析与去标记", () => {
    expect(parseInline("a **b** `c` [d](https://x)")).toEqual([
      { type: "text", text: "a " },
      { type: "bold", text: "b" },
      { type: "text", text: " " },
      { type: "code", text: "c" },
      { type: "text", text: " " },
      { type: "link", text: "d", href: "https://x" },
    ]);
    expect(stripInline("**粗体** 与 `code` 与 [链接](http://x)")).toBe("粗体 与 code 与 链接");
  });

  it("表格行拆分与分隔行识别（支持转义 \\|）", () => {
    expect(splitTableRow("| a | b\\|c |")).toEqual(["a", "b|c"]);
    expect(isTableSeparator("| --- | :---: |")).toBe(true);
    expect(isTableSeparator("| a | b |")).toBe(false);
    expect(firstH1("正文\n# 标题\n", "fallback")).toBe("标题");
  });
});

describe("docx 导出（lib/export/docx）", () => {
  it("buildDocxDocument 生成文档对象（覆盖列表 / 表格 / 代码 / 引用）", () => {
    const doc = buildDocxDocument(SAMPLE_REPORT, { date: new Date("2026-12-25") });
    expect(doc).toBeTruthy();
  });

  it("exportDocxBuffer 产出非空 .docx（ZIP 头 PK）", async () => {
    const buf = await exportDocxBuffer(SAMPLE_REPORT, { date: new Date("2026-12-25") });
    expect(buf.length).toBeGreaterThan(5000);
    expect(buf[0]).toBe(0x50); // 'P'
    expect(buf[1]).toBe(0x4b); // 'K'
  });
});

describe("pptx 导出（lib/export/pptx）", () => {
  it("buildSlideSpecs：封面 + 目录(分页) + 18 内容页 + 结尾页", () => {
    const specs = buildSlideSpecs(fullReport());
    const kinds = specs.map((s) => s.kind);
    expect(kinds[0]).toBe("cover");
    expect(kinds.filter((k) => k === "toc").length).toBe(2); // 18 个目录项 → 2 页
    expect(kinds.filter((k) => k === "content").length).toBeGreaterThanOrEqual(19); // 18 节 + 第 12 节超长续页
    expect(kinds[kinds.length - 1]).toBe("closing");
    expect(kinds.length).toBeGreaterThanOrEqual(10);
  });

  it("expandContentSlide：长表格按 8 行切块、长要点按 10 条分页", () => {
    const rows = Array.from({ length: 20 }, (_, i) => [`r${i}`]);
    const slides = expandContentSlide({
      title: "T",
      bullets: [],
      tables: [{ headers: ["h"], rows }],
    });
    expect(slides).toHaveLength(3);
    expect(slides[0].tables[0].rows).toHaveLength(8);
    expect(slides[2].title).toBe("T (cont.)");

    const bullets = Array.from({ length: 25 }, (_, i) => ({ text: `b${i}`, level: 0 }));
    const bs = expandContentSlide({ title: "B", bullets, tables: [] });
    expect(bs).toHaveLength(3);
    expect(bs[0].bullets).toHaveLength(10);
  });

  it("buildPptx 返回 pptxgenjs 实例（无异常），exportPptxBuffer 产出非空 .pptx", async () => {
    const pptx = buildPptx(SAMPLE_REPORT);
    expect(pptx).toBeTruthy();
    const buf = await exportPptxBuffer(SAMPLE_REPORT);
    expect(buf.length).toBeGreaterThan(5000);
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
  });
});
