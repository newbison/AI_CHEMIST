/**
 * 18 节报告模板（唯一标准：rd-portfolio-rd-intelligence/templates/final_report_template.md）。
 *
 * 分段生成：18 节按顺序切为 4 段，每段一次独立 LLM 调用（FR-05）。
 *   段 1：§1–§5   执行摘要 / 项目摄入 / VOC 翻译 / CTQ 矩阵 / 证据挖掘
 *   段 2：§6–§8   专利抽取摘要 / 测试方法可比性 / 跨证据 X-Y 综合
 *   段 3：§9–§12  空白与规避 / 可行性与风险 / 实验组合 / DOE 详情
 *   段 4：§13–§18 实验室执行 / 事后学习 / 知识库更新 / 组合复制 / 待解问题 / 审查关口
 */

export interface ReportSection {
  /** 章节编号（1–18，与模板一致） */
  n: number;
  /** 模板中的英文标题（原样） */
  title: string;
}

export const REPORT_SECTIONS: readonly ReportSection[] = [
  { n: 1, title: "Executive Summary" },
  { n: 2, title: "Project and Portfolio Intake" },
  { n: 3, title: "VOC Translation" },
  { n: 4, title: "CTQ Matrix" },
  { n: 5, title: "Evidence Mining Plan and Findings" },
  { n: 6, title: "Patent Technical Extraction Summary" },
  { n: 7, title: "Test Method Comparability" },
  { n: 8, title: "Cross-Evidence X-Y Synthesis" },
  { n: 9, title: "White-Space and Design-Around Opportunities" },
  { n: 10, title: "Feasibility and Risk Screen" },
  { n: 11, title: "Experiment Portfolio" },
  { n: 12, title: "DOE Details" },
  { n: 13, title: "Lab Execution Plan" },
  { n: 14, title: "Post-Experiment Learning Plan" },
  { n: 15, title: "Knowledge-Base Update Proposal" },
  { n: 16, title: "Portfolio Replication Guidance" },
  { n: 17, title: "Open Questions" },
  { n: 18, title: "Review Gates" },
] as const;

export type ReportGroupIndex = 1 | 2 | 3 | 4;

export interface ReportGroup {
  index: ReportGroupIndex;
  sections: readonly number[];
}

export const REPORT_GROUPS: readonly ReportGroup[] = [
  { index: 1, sections: [1, 2, 3, 4, 5] },
  { index: 2, sections: [6, 7, 8] },
  { index: 3, sections: [9, 10, 11, 12] },
  { index: 4, sections: [13, 14, 15, 16, 17, 18] },
] as const;

export const REPORT_GROUP_COUNT = REPORT_GROUPS.length;

export function getGroup(index: number): ReportGroup {
  return REPORT_GROUPS.find((g) => g.index === index) ?? REPORT_GROUPS[0];
}

export function groupSections(group: ReportGroup): ReportSection[] {
  return group.sections
    .map((n) => REPORT_SECTIONS.find((s) => s.n === n))
    .filter((s): s is ReportSection => Boolean(s));
}

/** 模板标题行：`## 1. Executive Summary` */
export function headingLine(section: ReportSection): string {
  return `## ${section.n}. ${section.title}`;
}

/** 章节标题行（H1–H4 + 编号）：`## 1. Executive Summary` / `### 11、Experiment Portfolio`。 */
const SECTION_HEADING_RE = /^\s{0,3}#{1,4}\s*(\d+)(?:\s*[.、．:：)）]\s*|\s+|$)(?!\d)/;

/** 报告文本中是否出现了第 n 节的标题。 */
export function hasSectionHeading(text: string, n: number): boolean {
  if (!text) return false;
  // 逐行检查，避免 `## 11.` 被 `1` 的宽松匹配误判
  for (const line of text.split(/\r?\n/)) {
    const m = SECTION_HEADING_RE.exec(line);
    if (m && Number(m[1]) === n) return true;
  }
  return false;
}

/** 某段中尚未出现的章节编号（用于续写判定 / 完整性标记）。 */
export function missingSectionNumbers(text: string, groupIndex: number): number[] {
  return getGroup(groupIndex).sections.filter((n) => !hasSectionHeading(text, n));
}

/** 校验文本是否完整包含某段全部章节标题。 */
export function isGroupComplete(text: string, groupIndex: number): boolean {
  return missingSectionNumbers(text, groupIndex).length === 0;
}

/** 拼接 4 段文本为完整报告（去掉段首尾空白，段间空一行）。 */
export function assembleReport(groups: readonly string[]): string {
  return groups
    .map((g) => (g ?? "").trim())
    .filter((g) => g.length > 0)
    .join("\n\n");
}

/** 提取报告标题：第一个 H1，否则 fallback。 */
export function extractReportTitle(markdown: string, fallback = "R&D Portfolio Intelligence Report"): string {
  const m = /^#\s+(.+)$/m.exec(markdown);
  const title = m?.[1]?.trim();
  return title && title.length > 0 ? title : fallback;
}

/** 已生成文本里出现过的章节标题编号（用于 UI 进度展示）。 */
export function presentSectionNumbers(text: string): number[] {
  const found = new Set<number>();
  for (const line of (text || "").split(/\r?\n/)) {
    const m = SECTION_HEADING_RE.exec(line);
    if (m) found.add(Number(m[1]));
  }
  return Array.from(found).filter((n) => n >= 1 && n <= 18).sort((a, b) => a - b);
}

/** 第 n 节属于哪一段（1–4）。 */
export function sectionGroupIndex(n: number): ReportGroupIndex {
  const g = REPORT_GROUPS.find((x) => x.sections.includes(n));
  return g?.index ?? 1;
}

/**
 * 把完整报告按章节编号拆回 4 段文本（用于历史恢复后只重试某段时保留前文）。
 * 第一个章节标题之前的内容（如 H1 标题）归入第 1 段；无章节的文本全部归第 1 段。
 */
export function splitReportIntoGroups(markdown: string): string[] {
  const buckets: string[][] = Array.from({ length: REPORT_GROUP_COUNT }, () => []);
  let current = 0;
  for (const line of (markdown || "").split(/\r?\n/)) {
    const m = SECTION_HEADING_RE.exec(line);
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= 18) current = sectionGroupIndex(n) - 1;
    }
    buckets[current].push(line);
  }
  return buckets.map((b) => b.join("\n").trim());
}
