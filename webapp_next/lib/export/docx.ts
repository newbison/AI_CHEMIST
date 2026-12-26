/**
 * FR-06 导出：Markdown → Word (.docx)，全浏览器（docx 库，Packer.toBlob）。
 *
 * 版式沿用旧后端 docx_export.py 的意图：
 *   封面（标题 + 副标题 + 日期）→ H1 深蓝底白字横幅 → H2/H3 深蓝标题 →
 *   深蓝表头 + 斑马纹表格 → 页脚（报告标题 + 页码）。
 * 中文只写字体名（Microsoft YaHei），不嵌字体。
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  PageBreak,
  PageNumber,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type IBorderOptions,
  type ISectionOptions,
} from "docx";
import type { Lang } from "../i18n";
import { firstH1, parseInline, parseMarkdown, skipFirstH1, stripInline, type Block } from "./markdown";

const CN_FONT = "Microsoft YaHei";
const COLOR_PRIMARY = "1A3C6E";
const COLOR_SECONDARY = "2E5C8A";
const COLOR_ACCENT = "0D9488";
const COLOR_TEXT = "1F2937";
const COLOR_MUTED = "6B7280";
const COLOR_TABLE_ZEBRA = "F0F4F8";

const FONT_ATTRS = {
  ascii: CN_FONT,
  hAnsi: CN_FONT,
  eastAsia: CN_FONT,
  cs: CN_FONT,
  hint: "eastAsia",
};

export interface DocxOptions {
  title?: string;
  subtitle?: string;
  date?: Date;
  /** 封面文案语言（默认中文）；报告正文语言由生成阶段决定。 */
  lang?: Lang;
}

const NO_BORDER: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "auto" };
const CELL_BORDER: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: "D0D7DE" };
const HEADER_CELL_BORDER: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: "1A3C6E" };

/** 行内 Markdown → TextRun[]。 */
function inlineRuns(text: string, baseSize = 21): TextRun[] {
  const runs: TextRun[] = [];
  for (const seg of parseInline(text)) {
    if (seg.type === "bold") {
      runs.push(new TextRun({ text: seg.text, bold: true, size: baseSize, color: COLOR_PRIMARY, font: FONT_ATTRS }));
    } else if (seg.type === "code") {
      runs.push(new TextRun({ text: seg.text, size: Math.max(baseSize - 2, 16), color: COLOR_ACCENT, font: "Consolas" }));
    } else if (seg.type === "link") {
      runs.push(
        new TextRun({
          text: seg.text,
          size: baseSize,
          color: COLOR_SECONDARY,
          underline: { type: "single" },
          font: FONT_ATTRS,
        }),
      );
    } else if (seg.text) {
      runs.push(new TextRun({ text: seg.text, size: baseSize, color: COLOR_TEXT, font: FONT_ATTRS }));
    }
  }
  return runs.length > 0 ? runs : [new TextRun({ text: "", font: FONT_ATTRS })];
}

function coverPage(title: string, subtitle: string, date: Date, lang: Lang = "zh"): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (let i = 0; i < 6; i++) out.push(new Paragraph({ text: "" }));
  out.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [new TextRun({ text: title, bold: true, size: 56, color: COLOR_PRIMARY, font: FONT_ATTRS })],
    }),
  );
  out.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [new TextRun({ text: subtitle, size: 28, color: COLOR_SECONDARY, font: FONT_ATTRS })],
    }),
  );
  out.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [new TextRun({ text: "━".repeat(20), size: 24, color: COLOR_ACCENT, font: FONT_ATTRS })],
    }),
  );
  out.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: lang === "zh" ? `生成日期：${date.toISOString().slice(0, 10)}` : `Generated: ${date.toISOString().slice(0, 10)}`,
          size: 22,
          color: COLOR_MUTED,
          font: FONT_ATTRS,
        }),
      ],
    }),
  );
  out.push(new Paragraph({ children: [new PageBreak()] }));
  return out;
}

function h1Banner(text: string): (Table | Paragraph)[] {
  return [
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              shading: { type: ShadingType.CLEAR, fill: COLOR_PRIMARY, color: "auto" },
              borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
              margins: { top: 140, bottom: 140, left: 180, right: 180 },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: stripInline(text), bold: true, size: 36, color: "FFFFFF", font: FONT_ATTRS })],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    new Paragraph({ text: "" }),
  ];
}

function headingParagraph(level: 2 | 3 | 4, text: string): Paragraph {
  const size = level === 2 ? 30 : level === 3 ? 26 : 24;
  const color = level === 2 ? COLOR_PRIMARY : level === 3 ? COLOR_SECONDARY : COLOR_TEXT;
  return new Paragraph({
    heading: level === 2 ? HeadingLevel.HEADING_2 : level === 3 ? HeadingLevel.HEADING_3 : HeadingLevel.HEADING_4,
    spacing: { before: 260, after: 120 },
    children: [new TextRun({ text: stripInline(text), bold: true, size, color, font: FONT_ATTRS })],
  });
}

function tableBlock(headers: string[], rows: string[][]): (Table | Paragraph)[] {
  const cols = Math.max(headers.length, 1);
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h) =>
        new TableCell({
          shading: { type: ShadingType.CLEAR, fill: COLOR_PRIMARY, color: "auto" },
          borders: { top: HEADER_CELL_BORDER, bottom: HEADER_CELL_BORDER, left: HEADER_CELL_BORDER, right: HEADER_CELL_BORDER },
          verticalAlign: VerticalAlign.CENTER,
          margins: { top: 60, bottom: 60, left: 90, right: 90 },
          children: [
            new Paragraph({
              children: [new TextRun({ text: stripInline(h), bold: true, size: 19, color: "FFFFFF", font: FONT_ATTRS })],
            }),
          ],
        }),
    ),
  });

  const bodyRows = rows.map((row, ri) => {
    const zebra = ri % 2 === 1;
    const cells: TableCell[] = [];
    for (let j = 0; j < cols; j++) {
      cells.push(
        new TableCell({
          shading: zebra ? { type: ShadingType.CLEAR, fill: COLOR_TABLE_ZEBRA, color: "auto" } : undefined,
          borders: { top: CELL_BORDER, bottom: CELL_BORDER, left: CELL_BORDER, right: CELL_BORDER },
          verticalAlign: VerticalAlign.CENTER,
          margins: { top: 50, bottom: 50, left: 90, right: 90 },
          children: [
            new Paragraph({
              children: inlineRuns(row[j] ?? "", 18),
            }),
          ],
        }),
      );
    }
    return new TableRow({ children: cells });
  });

  return [
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [headerRow, ...bodyRows],
    }),
    new Paragraph({ text: "" }),
  ];
}

function blockToDocx(block: Block): (Paragraph | Table)[] {
  switch (block.type) {
    case "heading":
      if (block.level === 1) return h1Banner(block.text);
      return [headingParagraph(block.level, block.text)];
    case "paragraph":
      return [new Paragraph({ spacing: { after: 100 }, children: inlineRuns(block.text) })];
    case "list":
      return block.items.map((item, idx) => {
        const level = Math.min(item.level, 4);
        if (block.ordered) {
          return new Paragraph({
            indent: { left: 360 + level * 360 },
            spacing: { after: 60 },
            children: [new TextRun({ text: `${idx + 1}. `, font: FONT_ATTRS, size: 21, color: COLOR_TEXT }), ...inlineRuns(item.text)],
          });
        }
        return new Paragraph({
          bullet: { level },
          spacing: { after: 60 },
          children: inlineRuns(item.text),
        });
      });
    case "table":
      return tableBlock(block.headers, block.rows);
    case "code":
      return block.text.split("\n").map(
        (line) =>
          new Paragraph({
            spacing: { after: 0, line: 260 },
            children: [new TextRun({ text: line, font: "Consolas", size: 18, color: COLOR_ACCENT })],
          }),
      );
    case "quote":
      return [
        new Paragraph({
          indent: { left: 500 },
          spacing: { after: 100 },
          children: parseInline(block.text).map(
            (seg) =>
              new TextRun({
                text: seg.type === "link" ? seg.text : seg.text,
                italics: true,
                size: 20,
                color: COLOR_MUTED,
                font: FONT_ATTRS,
              }),
          ),
        }),
      ];
    case "hr":
      return [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 120 },
          children: [new TextRun({ text: "─".repeat(40), size: 18, color: COLOR_MUTED, font: FONT_ATTRS })],
        }),
      ];
  }
}

/** 构建 docx Document（便于测试 / 自定义导出）。 */
export function buildDocxDocument(markdown: string, opts: DocxOptions = {}): Document {
  const lang = opts.lang ?? "zh";
  const title = opts.title?.trim() || firstH1(markdown, lang === "zh" ? "R&D 智能报告" : "R&D Intelligence Report");
  const subtitle = opts.subtitle ?? "R&D Portfolio Intelligence Report";
  const date = opts.date ?? new Date();

  const blocks = skipFirstH1(parseMarkdown(markdown));
  const children: (Paragraph | Table)[] = [...coverPage(title, subtitle, date, lang)];
  for (const b of blocks) children.push(...blockToDocx(b));

  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({ text: `${title}  |  `, size: 16, color: COLOR_MUTED, font: FONT_ATTRS }),
          new TextRun({ children: [PageNumber.CURRENT], size: 16, color: COLOR_MUTED, font: FONT_ATTRS }),
        ],
      }),
    ],
  });

  const section: ISectionOptions = {
    properties: {
      page: {
        margin: { top: 1418, bottom: 1418, left: 1418, right: 1418 },
      },
    },
    footers: { default: footer },
    children,
  };

  return new Document({
    creator: "AI Chemist",
    title,
    description: subtitle,
    styles: {
      default: {
        document: {
          run: { font: FONT_ATTRS, size: 21, color: COLOR_TEXT },
          paragraph: { spacing: { line: 360, after: 80 } },
        },
      },
    },
    sections: [section],
  });
}

/** 导出 .docx Blob（浏览器下载用）。 */
export async function exportDocxBlob(markdown: string, opts: DocxOptions = {}): Promise<Blob> {
  const doc = buildDocxDocument(markdown, opts);
  return Packer.toBlob(doc);
}

/** 导出 .docx 字节（测试 / Node 环境用）。 */
export async function exportDocxBuffer(markdown: string, opts: DocxOptions = {}): Promise<Buffer> {
  const doc = buildDocxDocument(markdown, opts);
  return Packer.toBuffer(doc);
}
