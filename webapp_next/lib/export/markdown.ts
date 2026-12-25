/**
 * 轻量 Markdown 解析（docx / pptx 导出共用）。
 * 解析规则与旧后端 docx_export.py / pptx_export.py 的逐行解析保持一致：
 *   标题、段落、列表（含嵌套层级）、表格、代码块、引用、分隔线。
 * 只做块级 + 行内（**粗体**、`代码`、[链接](url)）两类，不追求完整 CommonMark。
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; text: string; href: string };

export interface ListItem {
  text: string;
  /** 嵌套层级（0 起）：按 2 个空格一级 */
  level: number;
}

export type Block =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: ListItem[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "code"; text: string }
  | { type: "quote"; text: string }
  | { type: "hr" };

const INLINE_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/;

/** 行内解析：**粗体** / `代码` / [文本](url)。 */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  for (const part of (text ?? "").split(INLINE_RE)) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      out.push({ type: "bold", text: part.slice(2, -2) });
    } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      out.push({ type: "code", text: part.slice(1, -1) });
    } else if (part.startsWith("[") && part.includes("](")) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
      if (m) out.push({ type: "link", text: m[1], href: m[2] });
      else out.push({ type: "text", text: part });
    } else {
      out.push({ type: "text", text: part });
    }
  }
  return out;
}

/** 去掉行内 Markdown 标记，返回纯文本（PPT 段落 / 表格单元格用）。 */
export function stripInline(text: string): string {
  return (text ?? "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim();
}

/** 拆分表格行：去掉首尾 `|` 后按 `|` 切分（支持 `\|` 转义）。 */
export function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && s[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (ch === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export function isTableSeparator(line: string): boolean {
  return /^\s*\|?[\s\-:]+(\|[\s\-:]+)+\|?\s*$/.test(line ?? "");
}

const HEADING_RE = /^(#{1,4})\s+(.*)$/;
const UL_RE = /^(\s*)[-*+]\s+(.*)$/;
const OL_RE = /^(\s*)\d+\.\s+(.*)$/;

/** 块级解析：逐行扫描，产出块序列。 */
export function parseMarkdown(markdown: string): Block[] {
  const lines = (markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // 代码块
    if (trimmed.startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buf.push(lines[i]);
        i++;
      }
      i++; // 跳过结束围栏
      blocks.push({ type: "code", text: buf.join("\n") });
      continue;
    }

    if (!trimmed) {
      i++;
      continue;
    }

    // 标题
    const hm = HEADING_RE.exec(line);
    if (hm) {
      const level = hm[1].length as 1 | 2 | 3 | 4;
      blocks.push({ type: "heading", level, text: hm[2].trim() });
      i++;
      continue;
    }

    // 分隔线
    if (trimmed === "---" || trimmed === "***" || trimmed === "___") {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    // 引用
    if (trimmed.startsWith(">")) {
      blocks.push({ type: "quote", text: trimmed.replace(/^>\s*/, "") });
      i++;
      continue;
    }

    // 表格
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2; // 跳过表头 + 分隔行
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        const cells = splitTableRow(lines[i]);
        // 补齐 / 截断到表头列数
        const row = Array.from({ length: headers.length }, (_, k) => cells[k] ?? "");
        rows.push(row);
        i++;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // 列表（连续项合并为一个块）
    const ul = UL_RE.exec(line);
    const ol = OL_RE.exec(line);
    if (ul || ol) {
      const ordered = Boolean(ol);
      const items: ListItem[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        const m = ordered ? OL_RE.exec(cur) : UL_RE.exec(cur);
        if (!m) {
          // 允许任意列表标记混排（模型偶尔 - 与 1. 混用）
          const alt = ordered ? UL_RE.exec(cur) : OL_RE.exec(cur);
          if (!alt) break;
          items.push({ text: alt[2].trim(), level: Math.floor(alt[1].length / 2) });
          i++;
          continue;
        }
        items.push({ text: m[2].trim(), level: Math.floor(m[1].length / 2) });
        i++;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // 普通段落
    blocks.push({ type: "paragraph", text: trimmed });
    i++;
  }

  return blocks;
}

/** 报告标题：第一个 H1，否则 fallback。 */
export function firstH1(markdown: string, fallback = "R&D 智能报告"): string {
  const m = /^#\s+(.+)$/m.exec(markdown ?? "");
  const title = m?.[1]?.trim();
  return title && title.length > 0 ? title : fallback;
}

/** 去掉第一个 H1（作为封面标题后，正文不再重复输出）。 */
export function skipFirstH1(blocks: Block[]): Block[] {
  const idx = blocks.findIndex((b) => b.type === "heading" && b.level === 1);
  if (idx < 0) return blocks;
  return [...blocks.slice(0, idx), ...blocks.slice(idx + 1)];
}
