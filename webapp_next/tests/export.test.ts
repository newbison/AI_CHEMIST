import JSZip from "jszip";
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
import {
  CONTENT_W,
  buildPptx,
  buildSlideSpecs,
  expandContentSlide,
  exportPptxBuffer,
  layoutTable,
  type SlideBlock,
} from "@/lib/export/pptx";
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
  it("buildSlideSpecs：封面 + 目录(分页) + 18 节内容页 + 结尾页，且目录编号去重", () => {
    const specs = buildSlideSpecs(fullReport());
    const kinds = specs.map((s) => s.kind);
    expect(kinds[0]).toBe("cover");
    expect(kinds.filter((k) => k === "toc").length).toBe(2); // 18 个目录项 → 2 页（每页 10 项）
    expect(kinds.filter((k) => k === "content").length).toBeGreaterThanOrEqual(19);
    expect(kinds[kinds.length - 1]).toBe("closing");
    expect(kinds.length).toBeGreaterThanOrEqual(10);
    const firstContent = specs.find((s) => s.kind === "content");
    expect(firstContent).toMatchObject({ title: "Executive Summary", sectionNo: "01", cont: false });
    const toc = specs.find((s) => s.kind === "toc");
    expect(toc && toc.kind === "toc" ? toc.items[0] : "").toBe("1. Executive Summary");
  });

  it("expandContentSlide：表格按高度分页（跨页带表头），要点按高度分页", () => {
    const rows = Array.from({ length: 40 }, (_, i) => ["r" + i, "内容内容内容内容内容内容内容内容内容内容"]);
    const slides = expandContentSlide({
      title: "T",
      blocks: [{ kind: "table", headers: ["h1", "h2"], rows }],
    });
    expect(slides.length).toBeGreaterThan(1);
    const seen: string[] = [];
    for (const s of slides) {
      const t = s.blocks[0];
      expect(t.kind).toBe("table");
      if (t.kind === "table") {
        expect(t.headers).toEqual(["h1", "h2"]);
        expect(t.colW).toBeDefined();
        seen.push(...t.rows.map((r) => r[0]));
      }
    }
    expect(seen).toEqual(rows.map((r) => r[0]));
    expect(slides[0].cont).toBe(false);
    expect(slides[1].cont).toBe(true);

    const blocks: SlideBlock[] = Array.from({ length: 30 }, (_, i) => ({
      kind: "bullet",
      text: `要点 ${i}：` + "这是一段用于撑开页面高度的测试文本。".repeat(2),
      level: 0,
    })) as SlideBlock[];
    const bs = expandContentSlide({ title: "B", blocks });
    expect(bs.length).toBeGreaterThan(1);
    expect(bs.flatMap((s) => s.blocks).length).toBe(30);
  });

  it("expandContentSlide：超长单段文本按页切分，不丢内容", () => {
    const text = "很长的一段正文，用于验证跨页拆分。" .repeat(160);
    const slides = expandContentSlide({ title: "P", blocks: [{ kind: "para", text }] });
    expect(slides.length).toBeGreaterThan(1);
    const joined = slides.flatMap((s) => s.blocks).map((b) => (b.kind === "para" ? b.text : "")).join("");
    expect(joined.replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
  });

  it("layoutTable：列宽总和等于可用宽度，长文本列更宽", () => {
    const l = layoutTable(
      {
        headers: ["ID", "Description"],
        rows: [["A1", "这是一段明显更长的描述文本，用于检查列宽分配"]],
      },
      CONTENT_W,
    );
    expect(l.colW.reduce((a, b) => a + b, 0)).toBeCloseTo(CONTENT_W, 3);
    expect(l.colW[1]).toBeGreaterThan(l.colW[0]);
  });


  it("保留有序列表编号，并将中文成对直引号转为弯引号", () => {
    const md = ["# T", "", "## 1. 标题", "", "1. 第一步", '2. 第二步："可执行"', "", "- 无序项", ""].join("\n");
    const specs = buildSlideSpecs(md);
    const content = specs.find((s) => s.kind === "content");
    expect(content && content.kind === "content").toBe(true);
    if (!content || content.kind !== "content") return;
    const ordinals = content.blocks
      .filter((b): b is Extract<SlideBlock, { kind: "bullet" }> => b.kind === "bullet")
      .map((b) => b.ordinal ?? 0);
    expect(ordinals).toEqual([1, 2, 0]);
    const second = content.blocks.filter((b) => b.kind === "bullet")[1];
    expect(second && second.kind === "bullet" ? second.text : "").toContain("“可执行”");
  });

  it("小标题不会单独落在页尾（与后续内容绑定）", () => {
    const filler = "填充文本。".repeat(120);
    const slides = expandContentSlide({
      title: "K",
      blocks: [
        { kind: "para", text: filler },
        { kind: "subhead", text: "孤立小标题", level: 4 },
        { kind: "bullet", text: "后续要点", level: 0 },
      ],
    });
    const flat = slides.flatMap((s) => s.blocks);
    const idx = flat.findIndex((b) => b.kind === "subhead");
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(flat[idx + 1]).toBeDefined();
  });

  it("buildPptx 返回 pptxgenjs 实例（无异常），exportPptxBuffer 产出非空 .pptx", async () => {
    const pptx = buildPptx(SAMPLE_REPORT);
    expect(pptx).toBeTruthy();
    const buf = await exportPptxBuffer(SAMPLE_REPORT);
    expect(buf.length).toBeGreaterThan(5000);
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
  });

  it("目录项解析到对应章节首页的物理页序号（跨目录分页）", () => {
    const sample = buildSlideSpecs(SAMPLE_REPORT);
    const toc = sample.find((s) => s.kind === "toc");
    expect(toc && toc.kind === "toc" ? toc.targets : null).toEqual([3, 4, 5]);

    const full = buildSlideSpecs(fullReport());
    const tocs = full.filter((s): s is Extract<typeof s, { kind: "toc" }> => s.kind === "toc");
    expect(tocs.map((t) => t.items.length)).toEqual([10, 8]);
    const targets = tocs.flatMap((t) => t.targets ?? []);
    expect(targets).toHaveLength(18);
    expect(targets.every((n) => typeof n === "number")).toBe(true);
    for (const n of targets) {
      const spec = full[(n as number) - 1];
      expect(spec?.kind).toBe("content");
    }
    // 每个目录链接指向各自章节的首页，且单调递增
    expect([...targets].sort((a, b) => (a as number) - (b as number))).toEqual(targets);
  });

  it("目录写入 PowerPoint 内部跳转链接（hlinksldjump + slide 关系）", async () => {
    const buf = await exportPptxBuffer(SAMPLE_REPORT);
    const zip = await JSZip.loadAsync(buf);
    const slide2 = await zip.file("ppt/slides/slide2.xml")!.async("string");
    const rels = await zip.file("ppt/slides/_rels/slide2.xml.rels")!.async("string");
    // 每个目录项一行透明热区，承载一次内部跳转（文字本身不加链接，避免出现下划线）
    expect(slide2.split("ppaction://hlinksldjump").length - 1).toBe(3);
    expect(slide2).not.toContain('u="sng"');
    expect(rels).toContain('Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slide3.xml"');
    expect(rels).toContain('Target="slide4.xml"');
    expect(rels).toContain('Target="slide5.xml"');
  });
});
