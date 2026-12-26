/**
 * FR-06 导出：Markdown → PowerPoint (.pptx)，全浏览器（pptxgenjs，无 Node 子进程）。
 *
 * 版式沿用旧后端 pptx_export.py 的意图：
 *   封面（深蓝底）→ 目录页 → 章节分隔页（H1）→ 内容页（H2 标题 + 要点 + 表格）→ 结尾页。
 * 报告使用 `## n. Title` 作为章节，因此 18 节 = 18 张内容页（超长自动续页），≥ 10 页。
 * 中文字体只写字体名（Microsoft YaHei），不嵌字体。
 */
import PptxGenJS from "pptxgenjs";
import type { Lang } from "../i18n";
import { firstH1, parseMarkdown, stripInline } from "./markdown";

const FONT = "Microsoft YaHei";
const COLOR_PRIMARY = "1A3C6E";
const COLOR_SECONDARY = "2E5C8A";
const COLOR_ACCENT = "0D9488";
const COLOR_TEXT = "1F2937";
const COLOR_MUTED = "6B7280";
const COLOR_LIGHT_BG = "F0F4F8";
const COLOR_ZEBRA = "F0F4F8";

const SLIDE_W = 10;
const SLIDE_H = 5.625;
const MAX_TABLE_ROWS = 8;
const MAX_BULLETS = 10;
const BULLETS_WITH_TABLE = 4;
const TABLE_ROW_H = 0.3;

export interface PptxBullet {
  text: string;
  level: number;
  bold?: boolean;
}

export interface PptxTable {
  headers: string[];
  rows: string[][];
}

export type SlideSpec =
  | { kind: "cover"; title: string; subtitle: string; date: string }
  | { kind: "toc"; items: string[]; part: number; totalParts: number }
  | { kind: "section"; title: string; index: number }
  | { kind: "content"; title: string; bullets: PptxBullet[]; tables: PptxTable[] }
  | { kind: "closing" };

export interface PptxOptions {
  title?: string;
  subtitle?: string;
  date?: string;
  tocTitle?: string;
  /** 封面/目录文案语言（默认中文）；报告正文语言由生成阶段决定。 */
  lang?: Lang;
}

/** 把表格按最大行数切块（保留表头）。 */
function chunkTable(t: PptxTable, maxRows: number): PptxTable[] {
  if (t.rows.length <= maxRows) return [t];
  const chunks: PptxTable[] = [];
  for (let i = 0; i < t.rows.length; i += maxRows) {
    chunks.push({ headers: t.headers, rows: t.rows.slice(i, i + maxRows) });
  }
  return chunks;
}

/** 把收集到的要点/表格拆成多张内容页（避免溢出）。 */
export function expandContentSlide(slide: {
  title: string;
  bullets: PptxBullet[];
  tables: PptxTable[];
}): Extract<SlideSpec, { kind: "content" }>[] {
  const { title, bullets, tables } = slide;
  const out: Extract<SlideSpec, { kind: "content" }>[] = [];
  const label = (first: boolean) => (first ? title : `${title} (cont.)`);

  if (tables.length === 0) {
    if (bullets.length === 0) return [{ kind: "content", title, bullets: [], tables: [] }];
    for (let i = 0; i < bullets.length; i += MAX_BULLETS) {
      out.push({
        kind: "content",
        title: label(i === 0),
        bullets: bullets.slice(i, i + MAX_BULLETS),
        tables: [],
      });
    }
    return out;
  }

  const chunks: PptxTable[] = [];
  for (const t of tables) chunks.push(...chunkTable(t, MAX_TABLE_ROWS));

  let consumed = 0;
  chunks.forEach((t, idx) => {
    const isFirst = idx === 0;
    const take = isFirst ? bullets.slice(0, BULLETS_WITH_TABLE) : [];
    if (isFirst) consumed = take.length;
    out.push({
      kind: "content",
      title: isFirst ? title : `${title} (cont.)`,
      bullets: take,
      tables: [t],
    });
  });
  while (consumed < bullets.length) {
    out.push({
      kind: "content",
      title: label(false),
      bullets: bullets.slice(consumed, consumed + MAX_BULLETS),
      tables: [],
    });
    consumed += MAX_BULLETS;
  }
  return out;
}

/** 把报告 Markdown 解析成幻灯片序列。 */
export function buildSlideSpecs(markdown: string, opts: PptxOptions = {}): SlideSpec[] {
  const lang = opts.lang ?? "zh";
  const title = opts.title?.trim() || firstH1(markdown, lang === "zh" ? "R&D 智能报告" : "R&D Intelligence Report");
  const subtitle = opts.subtitle ?? "R&D Portfolio Intelligence Report";
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  const blocks = parseMarkdown(markdown);

  const specs: SlideSpec[] = [{ kind: "cover", title, subtitle, date }];

  // 先扫描 H2 作为目录（与 legacy 一致：若存在多个 H1 则用 H1，否则用 H2）
  const h1s: string[] = [];
  const h2s: string[] = [];
  let inCode = false;
  for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    if (line.trim().startsWith("```")) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = /^(#{1,2})\s+(.*)$/.exec(line);
    if (!m) continue;
    if (m[1].length === 1) h1s.push(m[2].trim());
    else h2s.push(m[2].trim());
  }
  const tocItems = h1s.length > 1 ? h1s.slice(1) : h2s;
  const tocPerPart = 9;
  const totalParts = Math.max(1, Math.ceil(tocItems.length / tocPerPart));
  for (let p = 1; p <= totalParts; p++) {
    specs.push({
      kind: "toc",
      items: tocItems.slice((p - 1) * tocPerPart, p * tocPerPart),
      part: p,
      totalParts,
    });
  }

  // 正文
  let skippedTitle = false;
  let current: { title: string; bullets: PptxBullet[]; tables: PptxTable[] } | null = null;
  let sectionIndex = 0;
  const pendingIntro: PptxBullet[] = [];

  const flush = () => {
    if (current) {
      specs.push(...expandContentSlide(current));
      current = null;
    }
  };

  for (const b of blocks) {
    if (b.type === "heading") {
      if (b.level === 1) {
        if (!skippedTitle) {
          skippedTitle = true;
          continue; // 第一个 H1 = 封面标题
        }
        flush();
        sectionIndex += 1;
        specs.push({ kind: "section", title: stripInline(b.text), index: sectionIndex });
        continue;
      }
      if (b.level === 2) {
        flush();
        current = { title: stripInline(b.text), bullets: [...pendingIntro], tables: [] };
        pendingIntro.length = 0;
        continue;
      }
      // H3 / H4 → 要点（加粗子标题）
      const bullet: PptxBullet = { text: stripInline(b.text), level: b.level - 2, bold: true };
      if (current) current.bullets.push(bullet);
      else pendingIntro.push(bullet);
      continue;
    }

    if (b.type === "table") {
      const table: PptxTable = { headers: b.headers, rows: b.rows };
      if (current) current.tables.push(table);
      else {
        // 标题前出现的表格：挂到第一张内容页（若有）
        current = { title: "Overview", bullets: [...pendingIntro], tables: [table] };
        pendingIntro.length = 0;
      }
      continue;
    }

    if (b.type === "list") {
      for (const item of b.items) {
        const bullet: PptxBullet = { text: stripInline(item.text), level: Math.min(item.level, 2) };
        if (current) current.bullets.push(bullet);
        else pendingIntro.push(bullet);
      }
      continue;
    }

    if (b.type === "paragraph") {
      const bullet: PptxBullet = { text: stripInline(b.text), level: 0 };
      if (current) current.bullets.push(bullet);
      else pendingIntro.push(bullet);
      continue;
    }

    if (b.type === "quote") {
      const bullet: PptxBullet = { text: stripInline(b.text), level: 1 };
      if (current) current.bullets.push(bullet);
      else pendingIntro.push(bullet);
      continue;
    }

    if (b.type === "code") {
      for (const line of b.text.split("\n")) {
        const bullet: PptxBullet = { text: line, level: 1 };
        if (current) current.bullets.push(bullet);
        else pendingIntro.push(bullet);
      }
      continue;
    }
    // hr 忽略
  }
  flush();

  if (pendingIntro.length > 0) {
    specs.push(...expandContentSlide({ title: "Overview", bullets: pendingIntro, tables: [] }));
  }

  specs.push({ kind: "closing" });
  return specs;
}

/* ------------------------------ 渲染到 pptxgenjs ------------------------------ */

function drawTitleBar(pptx: PptxGenJS, slide: PptxGenJS.Slide, text: string) {
  slide.background = { color: "FFFFFF" };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: SLIDE_W,
    h: 0.8,
    fill: { color: COLOR_PRIMARY },
    line: { color: COLOR_PRIMARY, width: 0 },
  });
  slide.addText(text, {
    x: 0.4,
    y: 0.1,
    w: 9.2,
    h: 0.6,
    fontSize: 20,
    bold: true,
    color: "FFFFFF",
    fontFace: FONT,
    valign: "middle",
    fit: "shrink",
    margin: 0,
  });
}

function renderCover(pptx: PptxGenJS, spec: Extract<SlideSpec, { kind: "cover" }>) {
  const slide = pptx.addSlide();
  slide.background = { color: COLOR_PRIMARY };
  slide.addText(spec.title, {
    x: 0.8,
    y: 1.7,
    w: 8.4,
    h: 1.7,
    fontSize: 34,
    bold: true,
    color: "FFFFFF",
    align: "center",
    valign: "middle",
    fontFace: FONT,
    fit: "shrink",
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: 3.5,
    y: 3.45,
    w: 3.0,
    h: 0.035,
    fill: { color: COLOR_ACCENT },
    line: { color: COLOR_ACCENT, width: 0 },
  });
  slide.addText(spec.subtitle, {
    x: 0.8,
    y: 3.65,
    w: 8.4,
    h: 0.5,
    fontSize: 16,
    color: "CADCFC",
    align: "center",
    fontFace: FONT,
    margin: 0,
  });
  slide.addText(spec.date, {
    x: 0.8,
    y: 4.7,
    w: 8.4,
    h: 0.4,
    fontSize: 12,
    color: "AABBCC",
    align: "center",
    fontFace: FONT,
    margin: 0,
  });
}

function renderToc(pptx: PptxGenJS, spec: Extract<SlideSpec, { kind: "toc" }>, tocTitle: string) {
  const slide = pptx.addSlide();
  const suffix = spec.totalParts > 1 ? ` (${spec.part}/${spec.totalParts})` : "";
  drawTitleBar(pptx, slide, `${tocTitle}${suffix}`);
  slide.addShape(pptx.ShapeType.rect, {
    x: 0.4,
    y: 0.86,
    w: 2.0,
    h: 0.03,
    fill: { color: COLOR_ACCENT },
    line: { color: COLOR_ACCENT, width: 0 },
  });
  const start = (spec.part - 1) * 9;
  spec.items.forEach((item, i) => {
    slide.addText(`${String(start + i + 1).padStart(2, "0")}    ${item}`, {
      x: 0.6,
      y: 1.15 + i * 0.44,
      w: 8.8,
      h: 0.4,
      fontSize: 15,
      bold: true,
      color: COLOR_PRIMARY,
      fontFace: FONT,
      valign: "middle",
      fit: "shrink",
      margin: 0,
    });
  });
}

function renderSection(pptx: PptxGenJS, spec: Extract<SlideSpec, { kind: "section" }>) {
  const slide = pptx.addSlide();
  slide.background = { color: COLOR_LIGHT_BG };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.18,
    h: SLIDE_H,
    fill: { color: COLOR_ACCENT },
    line: { color: COLOR_ACCENT, width: 0 },
  });
  slide.addText(`SECTION ${String(spec.index).padStart(2, "0")}`, {
    x: 1,
    y: 2.0,
    w: 8,
    h: 0.5,
    fontSize: 14,
    bold: true,
    color: COLOR_ACCENT,
    align: "center",
    fontFace: FONT,
    margin: 0,
  });
  slide.addText(spec.title, {
    x: 0.8,
    y: 2.5,
    w: 8.4,
    h: 1.1,
    fontSize: 28,
    bold: true,
    color: COLOR_PRIMARY,
    align: "center",
    valign: "middle",
    fontFace: FONT,
    fit: "shrink",
  });
}

function renderTable(pptx: PptxGenJS, slide: PptxGenJS.Slide, table: PptxTable, top: number): number {
  const cols = Math.max(table.headers.length, 1);
  const colW = SLIDE_W - 1.0 > 0 ? (SLIDE_W - 1.0) / cols : 1;
  const headerRow = table.headers.map((h) => ({
    text: stripInline(h),
    options: {
      bold: true,
      color: "FFFFFF",
      fill: { color: COLOR_PRIMARY },
      fontSize: 9,
      fontFace: FONT,
      valign: "middle" as const,
    },
  }));
  const bodyRows = table.rows.map((row, ri) =>
    Array.from({ length: cols }, (_, j) => ({
      text: stripInline(row[j] ?? ""),
      options: {
        color: COLOR_TEXT,
        fill: { color: ri % 2 === 1 ? COLOR_ZEBRA : "FFFFFF" },
        fontSize: 9,
        fontFace: FONT,
        valign: "middle" as const,
      },
    })),
  );
  const rows = [headerRow, ...bodyRows];
  slide.addTable(rows, {
    x: 0.5,
    y: top,
    w: SLIDE_W - 1.0,
    colW: Array.from({ length: cols }, () => colW),
    rowH: TABLE_ROW_H,
    border: { type: "solid", pt: 0.5, color: "D0D7DE" },
    autoPage: false,
    fontFace: FONT,
  });
  return TABLE_ROW_H * rows.length + 0.1;
}

function renderContent(pptx: PptxGenJS, spec: Extract<SlideSpec, { kind: "content" }>) {
  const slide = pptx.addSlide();
  drawTitleBar(pptx, slide, spec.title);
  let top = 1.05;

  for (const table of spec.tables) {
    top += renderTable(pptx, slide, table, top);
  }

  if (spec.bullets.length > 0) {
    const runs = spec.bullets.map((b) => ({
      text: stripInline(b.text),
      options: {
        bullet: { indent: b.level === 0 ? 15 : 10 },
        indentLevel: Math.min(b.level, 2),
        fontSize: b.level === 0 ? 13 : 11,
        color: b.level === 0 ? COLOR_TEXT : COLOR_MUTED,
        bold: Boolean(b.bold),
        fontFace: FONT,
        breakLine: true,
        paraSpaceAfter: 4,
      },
    }));
    slide.addText(runs, {
      x: 0.5,
      y: top + 0.05,
      w: SLIDE_W - 1.0,
      h: Math.max(SLIDE_H - top - 0.35, 0.6),
      valign: "top",
      fontFace: FONT,
      fontSize: 13,
      color: COLOR_TEXT,
      fit: "shrink",
    });
  }
}

function renderClosing(pptx: PptxGenJS, subtitle: string) {
  const slide = pptx.addSlide();
  slide.background = { color: COLOR_PRIMARY };
  slide.addText("Thank You", {
    x: 1,
    y: 2.1,
    w: 8,
    h: 1.0,
    fontSize: 40,
    bold: true,
    color: "FFFFFF",
    align: "center",
    valign: "middle",
    fontFace: FONT,
  });
  slide.addText(subtitle, {
    x: 1,
    y: 3.4,
    w: 8,
    h: 0.5,
    fontSize: 14,
    color: "AABBCC",
    align: "center",
    fontFace: FONT,
    margin: 0,
  });
}

/** 构建 PptxGenJS 实例（便于测试）。 */
export function buildPptx(markdown: string, opts: PptxOptions = {}): PptxGenJS {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_16x9"; // 10 x 5.625 in
  const lang = opts.lang ?? "zh";
  const title = opts.title?.trim() || firstH1(markdown, lang === "zh" ? "R&D 智能报告" : "R&D Intelligence Report");
  const subtitle = opts.subtitle ?? "R&D Portfolio Intelligence Report";
  pptx.title = title;
  pptx.subject = subtitle;
  pptx.author = "AI Chemist";
  pptx.company = "AI Chemist";
  pptx.theme = { headFontFace: FONT, bodyFontFace: FONT };

  const specs = buildSlideSpecs(markdown, { ...opts, title, subtitle });
  const tocTitle = opts.tocTitle ?? (lang === "zh" ? "目录 · CONTENTS" : "CONTENTS");
  for (const spec of specs) {
    if (spec.kind === "cover") renderCover(pptx, spec);
    else if (spec.kind === "toc") renderToc(pptx, spec, tocTitle);
    else if (spec.kind === "section") renderSection(pptx, spec);
    else if (spec.kind === "content") renderContent(pptx, spec);
    else renderClosing(pptx, subtitle);
  }
  return pptx;
}

const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/** 导出 .pptx Blob（浏览器下载用）。 */
export async function exportPptxBlob(markdown: string, opts: PptxOptions = {}): Promise<Blob> {
  const pptx = buildPptx(markdown, opts);
  const out = (await pptx.write({ outputType: "blob" })) as Blob;
  // pptxgenjs 的 blob type 是 application/zip；校正为 pptx MIME（便于系统正确识别）
  return out.type === PPTX_MIME ? out : new Blob([out], { type: PPTX_MIME });
}

/** 导出 .pptx 字节（测试 / Node 用）。 */
export async function exportPptxBuffer(markdown: string, opts: PptxOptions = {}): Promise<Uint8Array> {
  const pptx = buildPptx(markdown, opts);
  const out = await pptx.write({ outputType: "nodebuffer" });
  return out as Uint8Array;
}
