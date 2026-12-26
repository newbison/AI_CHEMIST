/**
 * FR-06 导出：Markdown → PowerPoint (.pptx)，全浏览器（pptxgenjs，无 Node 子进程）。
 *
 * 设计目标：自然、清晰、大气。版式是一套偏编辑/咨询风格的演示系统：
 *   封面（墨绿底 + 留白排版）→ 目录（双栏）→ 内容页（眉标 + 标题 + 细线 + 正文/表格/注释块）→ 结尾页。
 * 与旧实现的关键差异：
 *   1) 按「实测文本高度」分页，而不是固定 10 条要点 / 8 行表格；表格行高按单元格换行数计算，
 *      列宽按内容长度加权分配，跨页自动重复表头；
 *   2) 正文按 12.5pt 舒适字号排布，14pt 标题体系，统一页边距、页眉页脚与页码；
 *   3) 不再把整页正文塞进单个文本框，而是逐块定位（要点圆点/小标题/注释块/表格各用独立几何）；
 *   4) 保留行内 **粗体** 作为强调，目录去掉「01  1.」这种重复编号。
 */
import PptxGenJS from "pptxgenjs";
import type { Lang } from "../i18n";
import { firstH1, parseInline, parseMarkdown, stripInline } from "./markdown";

const FONT = "Microsoft YaHei";

/* ------------------------------ 视觉主题 ------------------------------ */

const C = {
  paper: "FAF8F3",
  ink: "1B2A2F",
  slate: "3A4B4E",
  muted: "7C8B8C",
  accent: "1D6F63",
  accentInk: "15544B",
  accentTint: "E7EFEB",
  sand: "C9A876",
  hairline: "DCD5C6",
  zebra: "F3EFE5",
  tableHead: "E9F0EC",
  noteBg: "F0F3EF",
  white: "FFFFFF",
  coverMuted: "A7B8B6",
  coverSub: "C7D4D2",
  coverRule: "314C4A",
  coverGhost: "243C3A",
} as const;

const SLIDE_W = 13.333;
const SLIDE_H = 7.5;
const MX = 0.92;
export const CONTENT_W = SLIDE_W - MX * 2;
const BODY_TOP = 1.86;
const BODY_BOTTOM = 6.82;
const BODY_H = BODY_BOTTOM - BODY_TOP;
const TOC_PER_PAGE = 10;

const T = {
  bullet0: { size: 12.5, line: 19.5, gap: 6 / 72, indent: 0.30 },
  bullet1: { size: 11, line: 17, gap: 4 / 72, indent: 0.62 },
  para: { size: 12.5, line: 19.5, gap: 8 / 72 },
  sub3: { size: 13.5, line: 19, top: 11 / 72, bottom: 3 / 72 },
  sub4: { size: 12, line: 17, top: 6 / 72, bottom: 2 / 72 },
  note: { size: 10.2, line: 16, top: 6 / 72, bottom: 5 / 72, padX: 0.20, padY: 0.09, bar: 0.05 },
} as const;

/* ------------------------------ 类型 ------------------------------ */

export interface PptxOptions {
  title?: string;
  subtitle?: string;
  date?: string;
  tocTitle?: string;
  /** 封面/目录文案语言（默认中文）；报告正文语言由生成阶段决定。 */
  lang?: Lang;
}

export interface PptxTable {
  headers: string[];
  rows: string[][];
}

export type SlideBlock =
  | { kind: "subhead"; text: string; level: 3 | 4 }
  | { kind: "bullet"; text: string; level: 0 | 1; ordinal?: number }
  | { kind: "para"; text: string }
  | { kind: "note"; text: string }
  | { kind: "table"; headers: string[]; rows: string[][]; colW?: number[]; fontPt?: number };

export type ContentSpec = {
  kind: "content";
  title: string;
  sectionNo: string | null;
  sectionTotal: number | null;
  cont: boolean;
  blocks: SlideBlock[];
};

export type SlideSpec =
  | { kind: "cover"; title: string; subtitle: string; date: string }
  | {
      kind: "toc";
      items: string[];
      part: number;
      totalParts: number;
      /** 每个目录项对应的物理幻灯片序号（1 起，用于内部超链接跳转） */
      targets?: (number | null)[];
    }
  | { kind: "section"; title: string; index: number }
  | ContentSpec
  | { kind: "closing" };

/* ------------------------------ 文本度量 ------------------------------ */

/** 单个字符的近似字宽（em）：CJK = 1em，拉丁按类别估计。 */
function charEm(ch: string): number {
  const code = ch.codePointAt(0)!;
  if (code >= 0x2e80) return 1.0;
  if (ch === " " || ch === "\t") return 0.28;
  if (code >= 48 && code <= 57) return 0.56;
  if (code >= 65 && code <= 90) return 0.64;
  if (code >= 97 && code <= 122) return 0.52;
  if ("ilI.,:;'|!".includes(ch)) return 0.3;
  if ("mwMW".includes(ch)) return 0.82;
  if ("-_/()[]{}%#&@".includes(ch)) return 0.42;
  if (code > 127) return 0.62;
  return 0.55;
}

function rawEm(text: string, bold = false): number {
  let em = 0;
  for (const ch of text ?? "") em += charEm(ch);
  return bold ? em * 1.05 : em;
}

/** 估算文本在给定宽度、字号下的换行行数（贪心断词，CJK 逐字可断）。 */
export function wrapCount(text: string, widthIn: number, fontPt: number, bold = false): number {
  const maxEm = Math.max(1, (widthIn * 72 * 0.99) / fontPt);
  const bf = bold ? 1.05 : 1;
  let total = 0;
  for (const para of String(text ?? "").split("\n")) {
    if (!para) {
      total += 1;
      continue;
    }
    let lines = 1;
    let lineW = 0;
    let buf = "";
    const flush = () => {
      if (!buf) return;
      const w = rawEm(buf, bold) * 1.04;
      buf = "";
      if (lineW > 0 && lineW + w > maxEm) {
        lines++;
        lineW = w;
      } else {
        lineW += w;
      }
    };
    for (const ch of para) {
      if (ch === " " || ch === "\t") {
        flush();
        const w = charEm(" ") * fontPt * bf;
        if (lineW > 0 && lineW + w <= maxEm) lineW += w;
        continue;
      }
      const code = ch.codePointAt(0)!;
      if (code >= 0x2e80) {
        flush();
        if (lineW > 0 && lineW + 1 > maxEm) {
          lines++;
          lineW = 1;
        } else {
          lineW += 1;
        }
        continue;
      }
      buf += ch;
      if ("-/,;:?!)".includes(ch)) flush();
    }
    flush();
    total += lines;
  }
  return Math.max(1, total);
}

/* ------------------------------ 块度量 ------------------------------ */

interface BlockMeasure {
  /** 内容高度（in） */
  h: number;
  /** 与上一块的间距（in） */
  top: number;
  /** 与下一块的间距（in） */
  bottom: number;
}

function bulletIndent(b: Extract<SlideBlock, { kind: "bullet" }>): number {
  const st = b.level === 0 ? T.bullet0 : T.bullet1;
  return st.indent + (b.ordinal != null ? 0.24 : 0) + 0.02;
}

function measureTextBlock(b: Exclude<SlideBlock, { kind: "table" }>): BlockMeasure {
  if (b.kind === "subhead") {
    const st = b.level === 3 ? T.sub3 : T.sub4;
    const width = b.level === 3 ? CONTENT_W - 0.2 : CONTENT_W;
    const lines = wrapCount(b.text, width, st.size, true);
    return { h: (lines * st.line) / 72 + 0.02, top: st.top, bottom: st.bottom };
  }
  if (b.kind === "bullet") {
    const st = b.level === 0 ? T.bullet0 : T.bullet1;
    const width = CONTENT_W - bulletIndent(b);
    const lines = wrapCount(b.text, width, st.size, false);
    return { h: (lines * st.line) / 72 + 0.02, top: 0, bottom: st.gap };
  }
  if (b.kind === "para") {
    const lines = wrapCount(b.text, CONTENT_W, T.para.size, false);
    return { h: (lines * T.para.line) / 72 + 0.02, top: 0, bottom: T.para.gap };
  }
  // note
  const width = CONTENT_W - T.note.padX * 2 - 0.08;
  const lines = wrapCount(b.text, width, T.note.size, false);
  const h = (lines * T.note.line) / 72 + T.note.padY * 2 + 0.02;
  return { h, top: T.note.top, bottom: T.note.bottom };
}

/* ------------------------------ 表格布局 ------------------------------ */

export interface TableLayout {
  colW: number[];
  fontPt: number;
  padX: number;
  padY: number;
  lineH: number;
  headerH: number;
  rowH: number[];
  totalH: number;
}

export function layoutTable(
  table: PptxTable,
  width = CONTENT_W,
  override?: { colW?: number[]; fontPt?: number },
): TableLayout {
  const cols = Math.max(1, table.headers.length);
  const autoFont = cols <= 3 ? 10 : cols === 4 ? 9.4 : cols === 5 ? 8.9 : cols === 6 ? 8.5 : 8.0;
  const fontPt = override?.fontPt ?? autoFont;
  const padX = 0.075;
  const padY = 0.045;
  const lineH = (fontPt * 1.24) / 72;
  const clean = (s: string) => stripInline(s ?? "");

  let colW = override?.colW;
  if (!colW || colW.length !== cols) {
    const weights: number[] = [];
    const natural: number[] = [];
    const minW: number[] = [];
    const contentMax: number[] = [];
    const toIn = (em: number) => (em * fontPt) / 72;
    for (let j = 0; j < cols; j++) {
      const cells = [table.headers[j] ?? "", ...table.rows.map((r) => r[j] ?? "")].map(clean);
      let maxEm = 0;
      let sum = 0;
      let cnt = 0;
      let tokenEm = 0;
      for (const c of cells) {
        const em = rawEm(c, false);
        if (em > maxEm) maxEm = em;
        if (c) {
          sum += em;
          cnt++;
        }
        // 不可断行的拉丁/数字片段（专利号、牌号等）
        for (const m of c.matchAll(/[A-Za-z0-9_%./()\-–≥≤±×]+/g)) {
          tokenEm = Math.max(tokenEm, rawEm(m[0], false));
        }
      }
      const avg = cnt ? sum / cnt : 0;
      contentMax[j] = maxEm;
      weights.push(Math.max(2.4, Math.min(maxEm, 45) * 0.55 + Math.min(avg, 30) * 0.45));
      const he = rawEm(clean(table.headers[j] ?? ""), true);
      natural.push(toIn(maxEm) + padX * 2 + 0.12);
      minW.push(Math.min(2.2, Math.max(0.58, toIn(Math.max(tokenEm, he)) + padX * 2 + 0.06)));
    }
    // 整列内容都能一行放下 → 短列（专利号、受让人、标识列）；否则为长文本列
    const short = contentMax.map((em) => em <= 22);
    const allShort = short.every(Boolean);
    if (allShort) {
      const s = natural.reduce((a, b) => a + b, 0) || 1;
      colW = natural.map((x) => (x * width) / s);
    } else {
      const ws = new Array<number>(cols).fill(0);
      const fixed = new Array<boolean>(cols).fill(false);
      const longIdx: number[] = [];
      for (let j = 0; j < cols; j++) {
        if (short[j] && natural[j] <= width * 0.3) {
          ws[j] = Math.max(minW[j], natural[j]);
          fixed[j] = true;
        } else {
          longIdx.push(j);
        }
      }
      // 剩余宽度在长文本列间按权重分配，并保证每列不小于最小宽度
      for (let iter = 0; iter <= cols; iter++) {
        const freeIdx = longIdx.filter((i) => !fixed[i]);
        if (freeIdx.length === 0) break;
        const fixedNow = ws.reduce((a, v, i) => a + (fixed[i] ? v : 0), 0);
        const freeW = width - fixedNow;
        const sumW = freeIdx.reduce((a, i) => a + weights[i], 0) || 1;
        let changed = false;
        for (const i of freeIdx) {
          ws[i] = (freeW * weights[i]) / sumW;
          if (ws[i] < minW[i]) {
            ws[i] = minW[i];
            fixed[i] = true;
            changed = true;
          }
        }
        if (!changed) break;
      }
      const s = ws.reduce((a, b) => a + b, 0) || 1;
      colW = ws.map((x) => (x * width) / s);
    }
  }

  const wrapCell = (text: string, j: number, bold: boolean) =>
    wrapCount(clean(text), Math.max(0.2, colW![j] - padX * 2), fontPt, bold);

  let hdrLines = 1;
  for (let j = 0; j < cols; j++) hdrLines = Math.max(hdrLines, wrapCell(table.headers[j] ?? "", j, true));
  const headerH = Math.max(0.34, hdrLines * lineH + padY * 2 + 0.03);

  const rowH = table.rows.map((row) => {
    let lines = 1;
    for (let j = 0; j < cols; j++) lines = Math.max(lines, wrapCell(row[j] ?? "", j, false));
    return Math.max(0.32, lines * lineH + padY * 2 + 0.02);
  });
  const totalH = headerH + rowH.reduce((a, b) => a + b, 0);
  return { colW, fontPt, padX, padY, lineH, headerH, rowH, totalH };
}

/* ------------------------------ 分页 ------------------------------ */

/** 在固定行数内切分长文本（优先在句读/空格处断开）。 */
function splitByLines(text: string, widthIn: number, fontPt: number, maxLines: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  if (!rest) return [""];
  while (rest) {
    if (wrapCount(rest, widthIn, fontPt) <= maxLines) {
      out.push(rest);
      break;
    }
    let lo = 1;
    let hi = rest.length;
    let best = 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (wrapCount(rest.slice(0, mid), widthIn, fontPt) <= maxLines) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    let cut = best;
    const minCut = Math.max(1, Math.floor(best * 0.55));
    for (let k = best; k >= minCut; k--) {
      if (/[。；！？；.;!?，,、\s]/.test(rest[k - 1])) {
        cut = k;
        break;
      }
    }
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return out;
}

/** 把单个超高的文本块按当前页可用高度切成多块（续表/续页）。 */
function splitTextBlock(
  b: Exclude<SlideBlock, { kind: "table" }>,
  maxH: number,
): Exclude<SlideBlock, { kind: "table" }>[] {
  const st = measureTextBlock(b);
  if (st.h <= maxH + 0.002) return [b];
  let width: number = CONTENT_W;
  let fontPt: number = T.para.size;
  let line: number = T.para.line;
  let maxLines = 2;
  if (b.kind === "bullet") {
    const s = b.level === 0 ? T.bullet0 : T.bullet1;
    width = CONTENT_W - bulletIndent(b);
    fontPt = s.size;
    line = s.line;
    maxLines = Math.floor((maxH * 72) / line);
  } else if (b.kind === "subhead") {
    return [b];
  } else if (b.kind === "note") {
    width = CONTENT_W - T.note.padX * 2 - 0.08;
    fontPt = T.note.size;
    line = T.note.line;
    maxLines = Math.floor(((maxH - T.note.padY * 2 - 0.02) * 72) / line);
  } else {
    maxLines = Math.floor((maxH * 72) / line);
  }
  maxLines = Math.max(2, maxLines);
  const plain = stripInline(b.text);
  const pieces = splitByLines(plain, width, fontPt, maxLines);
  if (pieces.length <= 1) return [b];
  return pieces.map((p) => ({ ...b, text: p }) as Exclude<SlideBlock, { kind: "table" }>);
}

/** 把一节内容按实测高度拆成多张内容页。 */
export function expandContentSlide(
  input: {
    title: string;
    blocks: SlideBlock[];
    sectionNo?: string | null;
    sectionTotal?: number | null;
  },
  _lang: Lang = "zh",
): ContentSpec[] {
  const specs: ContentSpec[] = [];
  let slideBlocks: SlideBlock[] = [];
  let cursor = 0;

  const flush = () => {
    specs.push({
      kind: "content",
      title: input.title,
      sectionNo: input.sectionNo ?? null,
      sectionTotal: input.sectionTotal ?? null,
      cont: specs.length > 0,
      blocks: slideBlocks,
    });
    slideBlocks = [];
    cursor = 0;
  };

  const blocks = [...input.blocks];
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];

    if (b.kind === "table") {
      const full = layoutTable(b, CONTENT_W, { colW: b.colW, fontPt: b.fontPt });
      let rowStart = 0;
      while (rowStart < b.rows.length) {
        const gap = cursor > 0 ? 0.12 : 0;
        if (
          cursor > 0 &&
          cursor + gap + full.headerH + full.rowH[rowStart] > BODY_H + 0.002
        ) {
          flush();
          continue;
        }
        const take: string[][] = [];
        let used = full.headerH;
        while (rowStart + take.length < b.rows.length) {
          const rh = full.rowH[rowStart + take.length];
          if (cursor + gap + used + rh > BODY_H + 0.002) break;
          used += rh;
          take.push(b.rows[rowStart + take.length]);
        }
        if (take.length === 0) {
          if (cursor > 0) {
            flush();
            continue;
          }
          // 单行高到放不下时仍保留一行，避免死循环
          take.push(b.rows[rowStart]);
          used = full.headerH + full.rowH[rowStart];
        }
        cursor += gap;
        slideBlocks.push({
          kind: "table",
          headers: b.headers,
          rows: take,
          colW: full.colW,
          fontPt: full.fontPt,
        });
        cursor += used + 0.10;
        rowStart += take.length;
        if (rowStart < b.rows.length) flush();
      }
      continue;
    }

    // 文本类块：放不下就翻页；单块超过整页则切分；小标题至少带走下一块的一截
    let block: SlideBlock = b;
    let guard = 0;
    while (guard++ < 200) {
      const m = measureTextBlock(block);
      const gap = cursor > 0 ? m.top : 0;
      let reserve = 0;
      if (block.kind === "subhead") {
        // 与后续连续的小标题以及第一块正文/表格绑定，避免小标题成为页面末尾的孤行
        let j = bi + 1;
        while (j < blocks.length && blocks[j].kind === "subhead") {
          const sm = measureTextBlock(blocks[j] as Exclude<SlideBlock, { kind: "table" }>);
          reserve += sm.top + sm.h + sm.bottom;
          j++;
        }
        const nb = blocks[j];
        if (nb) {
          if (nb.kind === "table") {
            const L = layoutTable(nb, CONTENT_W, { colW: nb.colW, fontPt: nb.fontPt });
            reserve += 0.12 + L.headerH + (L.rowH[0] ?? 0);
          } else {
            const nm = measureTextBlock(nb);
            reserve += nm.top + Math.min(nm.h, 0.8);
          }
        }
      }
      if (cursor + gap + m.h + reserve <= BODY_H + 0.002) {
        cursor += gap;
        slideBlocks.push(block);
        cursor += m.h + m.bottom;
        break;
      }
      if (cursor > 0 && slideBlocks.length > 0) {
        const avail = BODY_H - cursor - gap;
        const minSplit = block.kind === "note" ? 0.9 : 0.72;
        if (avail >= minSplit) {
          const pieces = splitTextBlock(block as Exclude<SlideBlock, { kind: "table" }>, avail);
          if (pieces.length > 1) {
            cursor += gap;
            slideBlocks.push(pieces[0]);
            cursor += measureTextBlock(pieces[0]).h;
            flush();
            blocks.splice(bi + 1, 0, ...pieces.slice(1));
            break;
          }
        }
        flush();
        continue;
      }
      // 整页都放不下：切分文本
      const pieces = splitTextBlock(block, BODY_H);
      if (pieces.length > 1) {
        slideBlocks.push(pieces[0]);
        cursor = BODY_H;
        flush();
        const rest = pieces.slice(1);
        blocks.splice(bi + 1, 0, ...rest);
        break;
      }
      slideBlocks.push(block);
      cursor += measureTextBlock(block).h + measureTextBlock(block).bottom;
      break;
    }
  }

  if (slideBlocks.length > 0 || specs.length === 0) flush();
  return specs;
}

/* ------------------------------ 文本 → 幻灯片 ------------------------------ */

function splitLeadingNumber(title: string): { no: string | null; text: string } {
  const m = /^(\d{1,2})\s*[.、．]\s*(.+)$/.exec(title.trim());
  if (m) return { no: m[1].padStart(2, "0"), text: m[2].trim() };
  return { no: null, text: title.trim() };
}

const CHI_RE = /[一-鿿]/;

/** 中文正文里的成对直引号改成全角弯引号（排版更自然，宽度度量同步生效）。 */
function polishZh(text: string): string {
  if (!text || !CHI_RE.test(text)) return text;
  const count = (text.match(/"/g) ?? []).length;
  if (count === 0 || count % 2 !== 0) return text;
  let open = true;
  return text.replace(/"/g, () => {
    const q = open ? "“" : "”";
    open = !open;
    return q;
  });
}

/** 把报告 Markdown 解析成幻灯片序列。 */
export function buildSlideSpecs(markdown: string, opts: PptxOptions = {}): SlideSpec[] {
  const lang = opts.lang ?? "zh";
  const title =
    opts.title?.trim() || firstH1(markdown, lang === "zh" ? "R&D 智能报告" : "R&D Intelligence Report");
  const subtitle = opts.subtitle ?? "R&D Portfolio Intelligence Report";
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  const blocks = parseMarkdown(markdown);
  const polish = (t: string) => (lang === "zh" ? polishZh(t) : t);

  // 目录来源：多个 H1 用 H1，否则用 H2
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
  const totalParts = Math.max(1, Math.ceil(tocItems.length / TOC_PER_PAGE));

  const specs: SlideSpec[] = [{ kind: "cover", title, subtitle, date }];
  for (let p = 1; p <= totalParts; p++) {
    specs.push({
      kind: "toc",
      items: tocItems.slice((p - 1) * TOC_PER_PAGE, p * TOC_PER_PAGE),
      part: p,
      totalParts,
    });
  }

  type Part =
    | { type: "section"; title: string; blocks: SlideBlock[] }
    | { type: "divider"; title: string; index: number };

  const parts: Part[] = [];
  const front: SlideBlock[] = [];
  let current: Extract<Part, { type: "section" }> | null = null;
  let skippedTitle = false;
  let dividerIndex = 0;
  let seenSection = false;

  const ensureSection = (): Extract<Part, { type: "section" }> | null => current;
  const push = (blk: SlideBlock) => {
    const cur = ensureSection();
    if (cur) cur.blocks.push(blk);
    else if (!seenSection) front.push(blk);
  };
  const closeSection = () => {
    if (current) {
      parts.push(current);
      current = null;
    }
  };

  for (const b of blocks) {
    if (b.type === "heading") {
      if (b.level === 1) {
        if (!skippedTitle) {
          skippedTitle = true;
          continue;
        }
        closeSection();
        dividerIndex += 1;
        parts.push({ type: "divider", title: splitLeadingNumber(stripInline(b.text)).text, index: dividerIndex });
        continue;
      }
      if (b.level === 2) {
        closeSection();
        seenSection = true;
        current = { type: "section", title: stripInline(b.text), blocks: [] };
        continue;
      }
      push({ kind: "subhead", text: polish(b.text), level: b.level === 3 ? 3 : 4 });
      continue;
    }
    if (b.type === "list") {
      const counters = [0, 0];
      for (const item of b.items) {
        const lv = item.level > 0 ? 1 : 0;
        let ordinal: number | undefined;
        if (b.ordered) {
          counters[lv] += 1;
          counters[1 - lv] = 0;
          ordinal = counters[lv];
        }
        push({ kind: "bullet", text: polish(item.text), level: lv, ordinal });
      }
      continue;
    }
    if (b.type === "paragraph") {
      push({ kind: "para", text: polish(b.text) });
      continue;
    }
    if (b.type === "table") {
      push({
        kind: "table",
        headers: b.headers.map((h) => polish(stripInline(h))),
        rows: b.rows.map((r) => r.map((cell) => polish(stripInline(cell)))),
      });
      continue;
    }
    if (b.type === "quote") {
      push({ kind: "note", text: polish(b.text) });
      continue;
    }
    if (b.type === "code") {
      const text = b.text
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .join("   ");
      if (text) push({ kind: "note", text });
      continue;
    }
    // hr 忽略
  }
  closeSection();

  if (front.length > 0) {
    specs.push(
      ...expandContentSlide(
        {
          title: lang === "zh" ? "报告说明" : "About this Report",
          blocks: front,
          sectionNo: null,
          sectionTotal: null,
        },
        lang,
      ),
    );
  }

  const totalSections = h2s.length;
  let seq = 0;
  for (const part of parts) {
    if (part.type === "divider") {
      specs.push({ kind: "section", title: part.title, index: part.index });
      continue;
    }
    seq += 1;
    const parsed = splitLeadingNumber(part.title);
    specs.push(
      ...expandContentSlide(
        {
          title: parsed.text,
          blocks: part.blocks,
          sectionNo: parsed.no ?? String(seq).padStart(2, "0"),
          sectionTotal: totalSections > 0 ? totalSections : null,
        },
        lang,
      ),
    );
  }

  specs.push({ kind: "closing" });
  resolveTocTargets(specs);
  return specs;
}

/** 把目录项（H1 分隔页或 H2 章节首页）解析到物理幻灯片序号，供目录超链接跳转。 */
function resolveTocTargets(specs: SlideSpec[]) {
  const tocs = specs.filter((s): s is Extract<SlideSpec, { kind: "toc" }> => s.kind === "toc");
  if (tocs.length === 0) return;
  const norm = (t: string) => stripInline(t).replace(/\s+/g, " ").trim().toLowerCase();
  let cursor = 1;
  for (const toc of tocs) {
    const targets: (number | null)[] = [];
    for (const item of toc.items) {
      const parsed = splitLeadingNumber(stripInline(item));
      const want = norm(parsed.text);
      let found: number | null = null;
      for (let i = cursor; i < specs.length; i++) {
        const s = specs[i];
        if (s.kind === "section") {
          if (norm(s.title) === want) {
            found = i + 1;
            break;
          }
        } else if (s.kind === "content") {
          if (norm(s.title) !== want) continue;
          if (parsed.no && s.sectionNo && Number(s.sectionNo) !== Number(parsed.no)) continue;
          found = i + 1;
          break;
        }
      }
      targets.push(found);
      if (found != null) cursor = found;
    }
    toc.targets = targets;
  }
}

/* ------------------------------ pptxgenjs 渲染 ------------------------------ */

type Slide = PptxGenJS.Slide;

const NONE_BORDER = { type: "none" as const };
type Border4 = [PptxGenJS.BorderProps, PptxGenJS.BorderProps, PptxGenJS.BorderProps, PptxGenJS.BorderProps];

function inlineRuns(
  text: string,
  base: { size: number; color: string; bold?: boolean },
): { text: string; options: Record<string, unknown> }[] {
  const parts = parseInline(text ?? "");
  const src = parts.length ? parts : [{ type: "text" as const, text: text ?? "" }];
  return src.map((p) => {
    const em = p.type === "bold" || p.type === "code";
    return {
      text: p.text,
      options: {
        fontFace: FONT,
        fontSize: base.size,
        bold: Boolean(base.bold || em),
        color: em ? C.ink : base.color,
      },
    };
  });
}

function truncate(text: string, maxEm: number): string {
  if (rawEm(text) <= maxEm) return text;
  let out = "";
  let em = 0;
  for (const ch of text) {
    const w = charEm(ch);
    if (em + w > maxEm - 1) break;
    out += ch;
    em += w;
  }
  return out + "…";
}

function addFooter(pptx: PptxGenJS, slide: Slide, reportTitle: string, pageNo: number) {
  slide.addText(truncate(reportTitle, 56), {
    x: MX,
    y: 7.04,
    w: 9,
    h: 0.24,
    fontSize: 8,
    color: C.muted,
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "none",
    wrap: false,
  });
  slide.addText(String(pageNo).padStart(2, "0"), {
    x: SLIDE_W - MX - 0.8,
    y: 7.04,
    w: 0.8,
    h: 0.24,
    fontSize: 8.5,
    color: C.slate,
    fontFace: FONT,
    align: "right",
    margin: 0,
    valign: "middle",
    fit: "none",
  });
  void pptx;
}

function addRule(pptx: PptxGenJS, slide: Slide, y: number, stub = true) {
  slide.addShape(pptx.ShapeType.rect, {
    x: MX,
    y,
    w: CONTENT_W,
    h: 0.009,
    fill: { color: C.hairline },
    line: NONE_BORDER,
  });
  if (stub) {
    slide.addShape(pptx.ShapeType.rect, {
      x: MX,
      y: y - 0.014,
      w: 1.05,
      h: 0.042,
      fill: { color: C.accent },
      line: NONE_BORDER,
    });
  }
}

function addEyebrow(
  pptx: PptxGenJS,
  slide: Slide,
  opts: { sectionNo?: string | null; sectionTotal?: number | null; subtitle: string; right?: string },
) {
  const runs: { text: string; options: Record<string, unknown> }[] = [];
  if (opts.sectionNo) {
    const counter = opts.sectionTotal
      ? `${opts.sectionNo} / ${String(opts.sectionTotal).padStart(2, "0")}`
      : opts.sectionNo;
    runs.push({
      text: counter,
      options: { bold: true, color: C.accent, fontSize: 9, fontFace: FONT, charSpacing: 0.6 },
    });
    runs.push({ text: "      ", options: { fontSize: 9, fontFace: FONT } });
  }
  runs.push({
    text: opts.subtitle.toUpperCase(),
    options: { color: C.muted, fontSize: 8.4, fontFace: FONT, charSpacing: 1.3 },
  });
  slide.addText(runs, {
    x: MX,
    y: 0.56,
    w: CONTENT_W - 0.8,
    h: 0.24,
    margin: 0,
    valign: "middle",
    fit: "none",
    wrap: false,
  });
  if (opts.right) {
    slide.addText(opts.right, {
      x: SLIDE_W - MX - 0.8,
      y: 0.56,
      w: 0.8,
      h: 0.24,
      margin: 0,
      fontSize: 8.5,
      color: C.muted,
      fontFace: FONT,
      align: "right",
      valign: "middle",
      fit: "none",
    });
  }
  void pptx;
}

function balanceTwoLines(text: string, maxEm: number): string[] | null {
  const chars = Array.from(text);
  const total = rawEm(text, true);
  if (total <= maxEm || total > maxEm * 2) return null;
  let best: number | null = null;
  let bestDiff = Infinity;
  let semantic: number | null = null;
  let semanticDiff = Infinity;
  let em = 0;
  for (let i = 1; i < chars.length; i++) {
    em += charEm(chars[i - 1]) * 1.05;
    const prev = chars[i - 1];
    const next = chars[i];
    if (/[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next)) continue;
    const pre = em;
    const suf = total - em;
    if (pre > maxEm || suf > maxEm) continue;
    const diff = Math.abs(pre - suf);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
    // 语义断点：空格处、标点后、连词「与/及/和/或」前
    const isSemantic = /[\s]/.test(prev) || /[\s]/.test(next) || "与及和或：".includes(next) || "：，、；；".includes(prev) || "—".includes(prev);
    if (isSemantic && diff < semanticDiff) {
      semanticDiff = diff;
      semantic = i;
    }
  }
  if (semantic != null) best = semantic;
  if (best == null) return null;
  const a = chars.slice(0, best).join("").trim();
  const b = chars.slice(best).join("").trim();
  return a && b ? [a, b] : null;
}

function renderCover(pptx: PptxGenJS, spec: Extract<SlideSpec, { kind: "cover" }>) {
  const slide = pptx.addSlide();
  slide.background = { color: C.ink };

  // 装饰：右上大圆环 + 右下细环 + 一枚実心小圆点
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 9.55,
    y: -2.15,
    w: 7.4,
    h: 7.4,
    fill: { type: "none" },
    line: { color: C.sand, width: 0.9, transparency: 72 },
  });
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 10.95,
    y: 3.2,
    w: 4.7,
    h: 4.7,
    fill: { type: "none" },
    line: { color: C.accent, width: 1.1, transparency: 45 },
  });
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 11.55,
    y: 1.42,
    w: 0.5,
    h: 0.5,
    fill: { color: C.sand, transparency: 12 },
    line: NONE_BORDER,
  });

  const maxTitleW = 10.3;
  let titleSize = 28;
  let titleLines = 1;
  let displayTitle = spec.title;
  for (const sz of [40, 36, 32, 28]) {
    const maxEm = ((maxTitleW * 72) / sz) * 0.99;
    const total = rawEm(spec.title, true);
    if (total <= maxEm) {
      titleSize = sz;
      titleLines = 1;
      displayTitle = spec.title;
      break;
    }
    const pair = balanceTwoLines(spec.title, maxEm);
    if (pair) {
      titleSize = sz;
      titleLines = 2;
      displayTitle = pair.join("\n");
      break;
    }
    titleSize = sz;
    titleLines = Math.min(3, Math.ceil(total / maxEm));
    displayTitle = spec.title;
  }
  const titleLineH = (titleSize * 1.2) / 72;
  const titleH = titleLines * titleLineH;

  const overlineH = 0.26;
  const gap1 = 0.44;
  const ruleGap = 0.34;
  const ruleH = 0.045;
  const subGap = 0.30;
  const subH = 0.34;
  const totalH = overlineH + gap1 + titleH + ruleGap + ruleH + subGap + subH;
  const startY = Math.max(1.15, (SLIDE_H - totalH) / 2 - 0.28);

  slide.addText("AI CHEMIST", {
    x: MX,
    y: startY,
    w: 6,
    h: overlineH,
    fontSize: 10.5,
    bold: true,
    color: C.sand,
    charSpacing: 3,
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "none",
  });

  slide.addText(displayTitle, {
    x: MX,
    y: startY + overlineH + gap1,
    w: maxTitleW,
    h: titleH + 0.1,
    fontSize: titleSize,
    bold: true,
    color: C.white,
    fontFace: FONT,
    margin: 0,
    valign: "top",
    lineSpacing: titleSize * 1.2,
    fit: "none",
    wrap: true,
  });

  const ruleY = startY + overlineH + gap1 + titleH + ruleGap;
  slide.addShape(pptx.ShapeType.rect, {
    x: MX,
    y: ruleY,
    w: 0.95,
    h: ruleH,
    fill: { color: C.sand },
    line: NONE_BORDER,
  });

  slide.addText(spec.subtitle, {
    x: MX,
    y: ruleY + ruleH + subGap,
    w: 9.5,
    h: subH,
    fontSize: 14,
    color: C.coverSub,
    fontFace: FONT,
    margin: 0,
    valign: "top",
    fit: "none",
  });

  slide.addShape(pptx.ShapeType.rect, {
    x: MX,
    y: 6.5,
    w: CONTENT_W,
    h: 0.008,
    fill: { color: C.coverRule },
    line: NONE_BORDER,
  });
  slide.addText(spec.date, {
    x: MX,
    y: 6.66,
    w: 4,
    h: 0.3,
    fontSize: 11,
    color: C.coverMuted,
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "none",
  });
}

function renderToc(
  pptx: PptxGenJS,
  spec: Extract<SlideSpec, { kind: "toc" }>,
  tocTitle: string,
  reportTitle: string,
  pageNo: number,
  lang: Lang,
) {
  const slide = pptx.addSlide();
  slide.background = { color: C.paper };
  const parts = tocTitle.split("·").map((s) => s.trim());
  const main = parts[0] || "目录";
  const eyebrow = parts.length > 1 ? parts.slice(1).join(" · ") : "OVERVIEW";

  slide.addText(eyebrow.toUpperCase(), {
    x: MX,
    y: 0.62,
    w: 6,
    h: 0.26,
    fontSize: 8.8,
    bold: true,
    color: C.accent,
    charSpacing: 1.9,
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "none",
  });
  slide.addText(main, {
    x: MX,
    y: 0.9,
    w: 6.4,
    h: 0.62,
    fontSize: 30,
    bold: true,
    color: C.ink,
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "shrink",
  });
  if (spec.totalParts > 1) {
    slide.addText(`${spec.part} / ${spec.totalParts}`, {
      x: SLIDE_W - MX - 1.2,
      y: 1.1,
      w: 1.2,
      h: 0.28,
      fontSize: 9.5,
      color: C.muted,
      fontFace: FONT,
      align: "right",
      margin: 0,
      valign: "middle",
      fit: "none",
    });
  }
  addRule(pptx, slide, 1.66);

  const rows = Math.ceil(spec.items.length / 2);
  const gapX = 0.6;
  const colW = (CONTENT_W - gapX) / 2;
  const rowH = 0.62;
  const listH = rows * rowH;
  const startY = 2.06;
  const startIndex = (spec.part - 1) * TOC_PER_PAGE;

  const left = spec.items.slice(0, rows);
  const right = spec.items.slice(rows);

  const drawColumn = (items: string[], x: number, offset: number) => {
    items.forEach((raw, i) => {
      const y = startY + i * rowH;
      const idx = startIndex + offset + i + 1;
      const label = splitLeadingNumber(raw).text;
      const target = spec.targets?.[offset + i] ?? null;
      const tooltip = lang === "zh" ? `跳转到「${label}」` : `Go to "${label}"`;
      slide.addText(String(idx).padStart(2, "0"), {
        x,
        y,
        w: 0.55,
        h: 0.5,
        fontSize: 10.5,
        bold: true,
        color: C.accent,
        fontFace: FONT,
        margin: 0,
        valign: "middle",
        fit: "none",
      });
      slide.addText(label, {
        x: x + 0.56,
        y,
        w: colW - 0.56 - (target != null ? 0.26 : 0),
        h: 0.5,
        fontSize: 12.8,
        color: C.ink,
        fontFace: FONT,
        margin: 0,
        valign: "middle",
        fit: "shrink",
        wrap: false,
      });
      if (target != null) {
        slide.addText("→", {
          x: x + colW - 0.26,
          y,
          w: 0.26,
          h: 0.5,
          fontSize: 10,
          color: C.accent,
          fontFace: FONT,
          align: "right",
          margin: 0,
          valign: "middle",
          fit: "none",
        });
      }
      slide.addShape(pptx.ShapeType.rect, {
        x,
        y: y + 0.56,
        w: colW,
        h: 0.006,
        fill: { color: C.hairline, transparency: 25 },
        line: NONE_BORDER,
      });
      if (target != null) {
        // 透明热区覆盖整行（含编号/标题/箭头），点击任意位置跳转；文字保持原样式不出现下划线
        slide.addShape(pptx.ShapeType.rect, {
          x,
          y: y - 0.02,
          w: colW,
          h: 0.6,
          fill: { color: C.paper, transparency: 100 },
          line: NONE_BORDER,
          hyperlink: { slide: target, tooltip },
        });
      }
    });
  };
  drawColumn(left, MX, 0);
  if (right.length > 0) drawColumn(right, MX + colW + gapX, rows);

  if (right.length > 0) {
    slide.addShape(pptx.ShapeType.rect, {
      x: MX + colW + gapX / 2,
      y: startY + 0.05,
      w: 0.006,
      h: listH - 0.18,
      fill: { color: C.hairline, transparency: 40 },
      line: NONE_BORDER,
    });
  }

  addFooter(pptx, slide, reportTitle, pageNo);
}

function renderSection(pptx: PptxGenJS, spec: Extract<SlideSpec, { kind: "section" }>) {
  const slide = pptx.addSlide();
  slide.background = { color: C.ink };
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 9.9,
    y: -2.0,
    w: 7.0,
    h: 7.0,
    fill: { type: "none" },
    line: { color: C.sand, width: 0.9, transparency: 78 },
  });
  slide.addText(String(spec.index).padStart(2, "0"), {
    x: MX - 0.12,
    y: 1.35,
    w: 6.2,
    h: 2.4,
    fontSize: 150,
    bold: true,
    color: C.coverGhost,
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "none",
    lineSpacing: 150,
  });
  slide.addText("SECTION", {
    x: MX,
    y: 3.95,
    w: 4,
    h: 0.28,
    fontSize: 10,
    bold: true,
    color: C.sand,
    charSpacing: 3,
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "none",
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: MX,
    y: 4.34,
    w: 0.72,
    h: 0.045,
    fill: { color: C.accent, transparency: 15 },
    line: NONE_BORDER,
  });
  slide.addText(spec.title, {
    x: MX,
    y: 4.6,
    w: 10.6,
    h: 1.35,
    fontSize: 32,
    bold: true,
    color: C.white,
    fontFace: FONT,
    margin: 0,
    valign: "top",
    fit: "shrink",
    wrap: true,
  });
}

function renderClosing(pptx: PptxGenJS, reportTitle: string, lang: Lang) {
  const slide = pptx.addSlide();
  slide.background = { color: C.ink };
  slide.addShape(pptx.ShapeType.ellipse, {
    x: MX - 1.2,
    y: 1.0,
    w: 5.6,
    h: 5.6,
    fill: { type: "none" },
    line: { color: C.sand, width: 0.9, transparency: 76 },
  });
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 9.6,
    y: 3.6,
    w: 5.2,
    h: 5.2,
    fill: { type: "none" },
    line: { color: C.accent, width: 1.0, transparency: 50 },
  });
  slide.addText(lang === "zh" ? "THANK YOU" : "AI CHEMIST", {
    x: 1,
    y: 2.36,
    w: SLIDE_W - 2,
    h: 0.3,
    fontSize: 10,
    bold: true,
    color: C.sand,
    charSpacing: 3.4,
    align: "center",
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "none",
  });
  slide.addText(lang === "zh" ? "谢谢" : "Thank You", {
    x: 1,
    y: 2.72,
    w: SLIDE_W - 2,
    h: 1.15,
    fontSize: 46,
    bold: true,
    color: C.white,
    align: "center",
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "shrink",
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: (SLIDE_W - 0.9) / 2,
    y: 4.12,
    w: 0.9,
    h: 0.045,
    fill: { color: C.sand },
    line: NONE_BORDER,
  });
  slide.addText(reportTitle, {
    x: 1.2,
    y: 4.42,
    w: SLIDE_W - 2.4,
    h: 0.46,
    fontSize: 12.5,
    color: C.coverSub,
    align: "center",
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "shrink",
    wrap: false,
  });
}

function renderTableBlock(pptx: PptxGenJS, slide: Slide, block: Extract<SlideBlock, { kind: "table" }>, y: number) {
  const L = layoutTable(block, CONTENT_W, { colW: block.colW, fontPt: block.fontPt });
  const cols = Math.max(1, block.headers.length);
  const margin: [number, number, number, number] = [L.padY, L.padX, L.padY, L.padX];

  const headerRow = Array.from({ length: cols }, (_, j) => ({
    text: block.headers[j] ?? "",
    options: {
      bold: true,
      color: C.ink,
      fill: { color: C.tableHead },
      fontSize: L.fontPt,
      fontFace: FONT,
      align: "left" as const,
      valign: "middle" as const,
      margin,
      border: [NONE_BORDER, NONE_BORDER, { type: "solid" as const, color: C.accent, pt: 1.1 }, NONE_BORDER] as Border4,
    },
  }));
  const bodyRows = block.rows.map((row, ri) =>
    Array.from({ length: cols }, (_, j) => ({
      text: row[j] ?? "",
      options: {
        color: j === 0 ? C.ink : C.slate,
        fill: { color: ri % 2 === 1 ? C.zebra : C.white },
        fontSize: L.fontPt,
        fontFace: FONT,
        align: "left" as const,
        valign: "top" as const,
        margin,
        border: [NONE_BORDER, NONE_BORDER, { type: "solid" as const, color: C.hairline, pt: 0.5 }, NONE_BORDER] as Border4,
      },
    })),
  );

  slide.addTable([headerRow, ...bodyRows], {
    x: MX,
    y,
    w: CONTENT_W,
    colW: L.colW,
    rowH: [L.headerH, ...L.rowH],
    fontFace: FONT,
    fontSize: L.fontPt,
    autoPage: false,
  });
}

function renderContent(
  pptx: PptxGenJS,
  spec: ContentSpec,
  opts: { reportTitle: string; subtitle: string; pageNo: number; lang: Lang },
) {
  const slide = pptx.addSlide();
  slide.background = { color: C.paper };

  addEyebrow(pptx, slide, {
    sectionNo: spec.sectionNo,
    sectionTotal: spec.sectionTotal,
    subtitle: opts.subtitle,
    right: spec.cont ? (opts.lang === "zh" ? "续" : "CONT.") : undefined,
  });

  slide.addText(spec.title, {
    x: MX,
    y: 0.8,
    w: CONTENT_W,
    h: 0.64,
    fontSize: 23,
    bold: true,
    color: C.ink,
    fontFace: FONT,
    margin: 0,
    valign: "middle",
    fit: "shrink",
    wrap: true,
  });
  addRule(pptx, slide, 1.57);

  let cursor = 0; // 正文区内的相对游标（in）

  for (const b of spec.blocks) {
    if (b.kind === "table") {
      const gap = cursor > 0 ? 0.12 : 0;
      const L = layoutTable(b, CONTENT_W, { colW: b.colW, fontPt: b.fontPt });
      const tableH = L.headerH + L.rowH.reduce((a, v) => a + v, 0);
      renderTableBlock(pptx, slide, b, BODY_TOP + cursor + gap);
      cursor += gap + tableH + 0.10;
      continue;
    }

    const m = measureTextBlock(b);
    const gap = cursor > 0 ? m.top : 0;
    const y = BODY_TOP + cursor + gap;

    if (b.kind === "subhead") {
      const st = b.level === 3 ? T.sub3 : T.sub4;
      if (b.level === 3) {
        slide.addShape(pptx.ShapeType.rect, {
          x: MX,
          y: y + 0.045,
          w: 0.052,
          h: 0.245,
          fill: { color: C.accent },
          line: NONE_BORDER,
        });
      }
      slide.addText(b.text, {
        x: MX + (b.level === 3 ? 0.2 : 0),
        y: y - 0.015,
        w: CONTENT_W - (b.level === 3 ? 0.2 : 0),
        h: m.h + 0.08,
        fontSize: st.size,
        bold: true,
        color: b.level === 3 ? C.ink : C.accentInk,
        fontFace: FONT,
        margin: 0,
        valign: "top",
        lineSpacing: st.line,
        fit: "none",
        wrap: true,
      });
    } else if (b.kind === "bullet") {
      const st = b.level === 0 ? T.bullet0 : T.bullet1;
      const indent = bulletIndent(b);
      if (b.ordinal != null) {
        slide.addText(String(b.ordinal) + ".", {
          x: MX + (b.level === 0 ? 0 : 0.32),
          y: y - 0.02,
          w: st.indent + 0.16,
          h: (st.line / 72) + 0.14,
          fontSize: st.size - 0.5,
          bold: true,
          color: C.accent,
          fontFace: FONT,
          align: "right",
          margin: 0,
          valign: "top",
          fit: "none",
        });
      } else if (b.level === 0) {
        slide.addShape(pptx.ShapeType.ellipse, {
          x: MX + 0.045,
          y: y + (st.line / 72) / 2 - 0.036,
          w: 0.074,
          h: 0.074,
          fill: { color: C.accent },
          line: NONE_BORDER,
        });
      } else {
        slide.addShape(pptx.ShapeType.rect, {
          x: MX + 0.3,
          y: y + (st.line / 72) / 2 - 0.01,
          w: 0.09,
          h: 0.018,
          fill: { color: C.muted },
          line: NONE_BORDER,
        });
      }
      slide.addText(inlineRuns(b.text, { size: st.size, color: C.slate }), {
        x: MX + indent,
        y: y - 0.02,
        w: CONTENT_W - indent,
        h: m.h + 0.1,
        fontSize: st.size,
        color: C.slate,
        fontFace: FONT,
        margin: 0,
        valign: "top",
        lineSpacing: st.line,
        fit: "none",
        wrap: true,
      });
    } else if (b.kind === "para") {
      slide.addText(inlineRuns(b.text, { size: T.para.size, color: C.slate }), {
        x: MX,
        y: y - 0.02,
        w: CONTENT_W,
        h: m.h + 0.1,
        fontSize: T.para.size,
        color: C.slate,
        fontFace: FONT,
        margin: 0,
        valign: "top",
        lineSpacing: T.para.line,
        fit: "none",
        wrap: true,
      });
    } else {
      // note
      slide.addShape(pptx.ShapeType.rect, {
        x: MX,
        y,
        w: CONTENT_W,
        h: m.h,
        fill: { color: C.noteBg },
        line: NONE_BORDER,
      });
      slide.addShape(pptx.ShapeType.rect, {
        x: MX,
        y,
        w: T.note.bar,
        h: m.h,
        fill: { color: C.accent },
        line: NONE_BORDER,
      });
      slide.addText(inlineRuns(b.text, { size: T.note.size, color: C.slate }), {
        x: MX + T.note.padX + 0.03,
        y: y + T.note.padY - 0.02,
        w: CONTENT_W - T.note.padX * 2 - 0.08,
        h: m.h - T.note.padY * 2 + 0.08,
        fontSize: T.note.size,
        color: C.slate,
        fontFace: FONT,
        margin: 0,
        valign: "top",
        lineSpacing: T.note.line,
        fit: "none",
        wrap: true,
      });
    }
    cursor += gap + m.h + m.bottom;
  }

  addFooter(pptx, slide, opts.reportTitle, opts.pageNo);
}

/** 构建 PptxGenJS 实例（便于测试）。 */
export function buildPptx(markdown: string, opts: PptxOptions = {}): PptxGenJS {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "WIDE_16x9", width: SLIDE_W, height: SLIDE_H });
  pptx.layout = "WIDE_16x9";
  const lang = opts.lang ?? "zh";
  const title =
    opts.title?.trim() || firstH1(markdown, lang === "zh" ? "R&D 智能报告" : "R&D Intelligence Report");
  const subtitle = opts.subtitle ?? "R&D Portfolio Intelligence Report";
  pptx.title = title;
  pptx.subject = subtitle;
  pptx.author = "AI Chemist";
  pptx.company = "AI Chemist";
  pptx.theme = { headFontFace: FONT, bodyFontFace: FONT };

  const specs = buildSlideSpecs(markdown, { ...opts, title, subtitle });
  const tocTitle = opts.tocTitle ?? (lang === "zh" ? "目录 · CONTENTS" : "CONTENTS");
  let pageNo = 0;

  for (const spec of specs) {
    if (spec.kind === "cover") {
      renderCover(pptx, spec);
      continue;
    }
    if (spec.kind === "closing") {
      renderClosing(pptx, title, lang);
      continue;
    }
    pageNo += 1;
    if (spec.kind === "toc") {
      renderToc(pptx, spec, tocTitle, title, pageNo, lang);
    } else if (spec.kind === "section") {
      renderSection(pptx, spec);
    } else {
      renderContent(pptx, spec, { reportTitle: title, subtitle, pageNo, lang });
    }
  }
  return pptx;
}

const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/** 导出 .pptx Blob（浏览器下载用）。 */
export async function exportPptxBlob(markdown: string, opts: PptxOptions = {}): Promise<Blob> {
  const pptx = buildPptx(markdown, opts);
  const out = (await pptx.write({ outputType: "blob" })) as Blob;
  return out.type === PPTX_MIME ? out : new Blob([out], { type: PPTX_MIME });
}

/** 导出 .pptx 字节（测试 / Node 用）。 */
export async function exportPptxBuffer(markdown: string, opts: PptxOptions = {}): Promise<Uint8Array> {
  const pptx = buildPptx(markdown, opts);
  const out = await pptx.write({ outputType: "nodebuffer" });
  return out as Uint8Array;
}
