/**
 * 报告生成 prompt（原样移植自旧后端 webapp/backend/prompt_builder.py）。
 *
 * - system prompt：角色 + 核心规则（精简，~613 字符）
 * - user prompt：任务指令 → VOC → 入选专利 → skill 参考材料（末尾）
 * - 分段指令：4 段流式生成时追加在 user prompt 末尾（保持前缀稳定，利于 DeepSeek 上下文缓存命中）
 *
 * 设计说明：不改写旧 prompt 的正文文案，仅新增「本次输出范围」分段指令与续写指令。
 */
import type { Lang } from "../i18n";
import type { Patent } from "../types";
import { SKILL_REFERENCE } from "./skill-reference.generated";
import { REPORT_GROUPS, groupSections, headingLine } from "../report/sections";

/** 入选专利（可带详情文本；真值库目前只有摘要，保留该扩展位）。 */
export type ReportPatent = Patent & { detail_text?: string };

function n(value: string | undefined | null): string {
  return value === undefined || value === null ? "N/A" : value;
}

/** 原样移植 build_system_prompt。 */
export function buildReportSystemPrompt(lang: Lang): string {
  if (lang === "zh") {
    return (
      "# 你的角色\n\n" +
      "你是一个 R&D 智能报告生成器，同时扮演两个角色：\n" +
      "1. **rd-portfolio-rd-intelligence**（编排器）— VOC→CTQ→证据挖掘→" +
      "专利检索排序→专利抽取→X-Y 综合→风险筛查→DOE 设计→后实验学习→组合复制。\n" +
      "2. **patent-xy-extraction-skill**（抽取器）— 从专利中抽取 X/Y/DOE/X-Y 关系。\n\n" +
      "用户会给你 VOC 和专利列表，以及完整的工作流/rubric/模板参考材料（在用户消息末尾）。" +
      "你需要按编排器 workflow 01→09 顺序执行，在 04 步调用抽取器，" +
      "最终产出一份完整的 R&D 智能报告（Markdown 格式）。\n\n" +
      "## 关键规则\n" +
      "- 严格遵循用户消息中给出的 workflow 和 rubric\n" +
      "- 每条抽取必须标注层级：[事实]专利披露 / [抽取]AI规范化 / [推断]AI推断 / " +
      "[假设]R&D假设 / [DOE]实验建议\n" +
      "- 每个 X-Y 关系必须带：证据等级(0-5)、置信度、测试范围、混杂因素\n" +
      "- 不要把专利 claim 当作实验证据\n" +
      "- 不要给出法律 FTO 结论\n" +
      "- 报告结构遵循用户消息中的 final_report_template\n" +
      "- 直接输出报告正文，不要解释你将要做什么\n" +
      "- **保持输出语言一致**：用中文撰写报告正文，" +
      "英文仅用于专有名词（如专利号、公司名、技术术语）"
    );
  }
  return (
    "# Your Role\n\n" +
    "You are an R&D intelligence report generator playing two roles:\n" +
    "1. **rd-portfolio-rd-intelligence** (orchestrator) — VOC→CTQ→evidence mining→" +
    "patent search and ranking→patent extraction→X-Y synthesis→risk screening→DOE design→" +
    "post-experiment learning→portfolio replication.\n" +
    "2. **patent-xy-extraction-skill** (extractor) — extract X/Y/DOE/X-Y relationships from patents.\n\n" +
    "The user will give you a VOC and a list of patents, along with complete workflow/rubric/template " +
    "reference materials (at the end of the user message). " +
    "Follow the orchestrator workflow 01→09 in order, call the extractor at step 04, " +
    "and produce a complete R&D intelligence report (Markdown format).\n\n" +
    "## Key Rules\n" +
    "- Strictly follow the workflow and rubric in the user message\n" +
    "- Label each extraction with its tier: [Fact] patent disclosure / [Extracted] AI normalization / " +
    "[Inferred] AI inference / [Hypothesis] R&D hypothesis / [DOE] experiment suggestion\n" +
    "- Each X-Y relationship must include: evidence level (0-5), confidence, test scope, confounding factors\n" +
    "- Do not treat patent claims as experimental evidence\n" +
    "- Do not give legal FTO conclusions\n" +
    "- Report structure follows the final_report_template in the user message\n" +
    "- Output the report directly without explaining what you will do\n" +
    "- **Maintain consistent output language**: write the report in English. " +
    "Use other languages only for proper nouns (patent numbers, company names, technical terms)."
  );
}

/** 原样移植 _truncate_detail：保留 Abstract+Claims，按预算截断 Description。 */
export function truncateDetail(detailText: string, descBudget: number, lang: Lang = "zh"): string {
  const zh = lang === "zh";
  if (descBudget >= 5000) return detailText;

  let descStart = detailText.indexOf("\n[Description] ");
  if (descStart === -1) descStart = detailText.indexOf("[Description] ");
  if (descStart === -1) return detailText.slice(0, 6000);

  const beforeDesc = detailText.slice(0, descStart).trim();
  const description = detailText.slice(descStart);

  if (descBudget === 0) {
    return `${beforeDesc}\n[Description] (${zh ? `已截断，共省略 ${description.length} 字符` : `truncated, ${description.length} characters omitted`})`;
  }

  let truncated = description.slice(0, descBudget);
  const omitted = description.length - truncated.length;
  if (omitted > 0) truncated += zh ? `...(省略 ${omitted} 字符)` : `...(${omitted} characters omitted)`;
  return `${beforeDesc}\n${truncated}`;
}

/** 原样移植 build_user_prompt：任务指令 → VOC → 参考资料 → 入选专利 → skill 参考材料。 */
export function buildReportUserPrompt(
  voc: string,
  patents: ReportPatent[],
  docAnalysis?: string | null,
  lang: Lang = "zh",
): string {
  const zh = lang === "zh";
  const parts: string[] = [];

  const withDetail = patents.filter((p) => Boolean(p.detail_text)).length;
  const maxDeep = Math.min(patents.length, 15);

  if (patents.length === 0) {
    // FR-03 边界：未勾选任何专利时，唯一证据是屏 3 的内部资料（不虚构专利证据）
    parts.push(
      zh
        ? "# 任务：基于用户上传的内部资料生成 R&D 智能报告\n\n" +
            "本次**没有勾选任何专利**，唯一证据来源是下文的「用户上传的参考资料分析」。\n\n" +
            "## 关键要求\n" +
            "- 所有技术结论只能基于该内部资料；资料没写的，明确写「基于现有数据不足以完成此章节，建议补充 XX 实验或专利检索」\n" +
            "- **不得引用或编造任何专利号**（本次没有任何专利证据）；引用资料时写「内部资料」或文档名\n" +
            "- 每条发现标注层级（[事实]/[抽取]/[推断]/[假设]/[DOE]），并注明来自内部资料而非专利披露\n" +
            "- 写具体数值与测试条件；没有就写没有，不要泛泛而谈\n\n" +
            "报告结构遵循 final_report_template。直接输出报告正文。"
        : "# Task: write an R&D intelligence report from the user-uploaded internal document\n\n" +
            "**No patents were selected** for this run; the only evidence source is the \"Analysis of the user-uploaded reference document\" below.\n\n" +
            "## Key requirements\n" +
            "- Base every technical conclusion solely on that internal document; where it is silent, state \"Based on the available data this section cannot be completed; run XX experiment or a patent search\"\n" +
            "- **Do not cite or invent any patent numbers** (there is no patent evidence this run); when citing the document, write \"internal document\" or the document name\n" +
            "- Tag each finding with its level ([Fact]/[Extraction]/[Inference]/[Hypothesis]/[DOE]) and note that it comes from the internal document, not a patent disclosure\n" +
            "- Give concrete values and test conditions; if absent, say so — no vague statements\n\n" +
            "Follow final_report_template for the report structure. Output the report body directly.",
    );
  } else {
    parts.push(
      zh
        ? "# 任务：深度分析专利并生成 R&D 智能报告\n\n" +
            `下方共有 ${patents.length} 篇专利（其中 ${withDetail} 篇包含完整文本）。\n` +
            `**重要：你只需要深度分析其中最相关的 ${maxDeep} 篇，其余的可简要归类。**\n\n` +
            "## 工作流程\n" +
            `1. 快速浏览所有 ${patents.length} 篇专利的摘要，按与 VOC 的相关性排序\n` +
            `2. 选出最相关的 ${maxDeep} 篇，逐篇阅读完整文本（Claims + Description）\n` +
            "3. 对每篇深度分析的专利，抽取 X→Y 关系并标注层级\n" +
            "4. 横向比较不同专利的技术方案\n" +
            "5. 生成完整报告\n\n" +
            "## 关键要求\n" +
            "- **深度分析**：对选中的专利，逐篇提取具体的 X（材料/组分/工艺参数）" +
            "  → Y（性能/效果）数值关系，标注层级（事实/抽取/推断/假设/DOE）\n" +
            "- **必须引用专利号**：每条技术发现标注来源专利号\n" +
            "- **写具体数值**：不要写「提高了粘接力」，要写「粘接力从 3.2N/cm 提升到 8.7N/cm」\n" +
            "- **横向对比**：用表格比较不同专利的技术方案、性能数据、适用场景\n" +
            "- **不要泛泛而谈**：禁止「该领域有多种方案」这类空话\n" +
            "- **每个章节都要有内容**：不要输出空章节。如果某个章节没有足够信息，" +
            "写明「基于现有专利数据不足以完成此章节，建议补充 XX 实验」\n\n" +
            "报告结构遵循 final_report_template。" +
            "直接输出报告正文。"
        : "# Task: analyze the selected patents in depth and write an R&D intelligence report\n\n" +
            `There are ${patents.length} patents below (${withDetail} with full text).\n` +
            `**Important: analyze only the ${maxDeep} most relevant patents in depth; briefly group the rest.**\n\n` +
            "## Workflow\n" +
            `1. Quickly scan the abstracts of all ${patents.length} patents and rank them by relevance to the VOC\n` +
            `2. Pick the ${maxDeep} most relevant ones and read their full text (Claims + Description)\n` +
            "3. For each analyzed patent, extract X→Y relations and tag their evidence levels\n" +
            "4. Compare technical approaches across patents\n" +
            "5. Write the complete report\n\n" +
            "## Key requirements\n" +
            "- **Analyze in depth**: for each selected patent, extract concrete X (materials / components / process parameters)" +
            "  → Y (performance / effect) relationships with evidence levels (Fact/Extraction/Inference/Hypothesis/DOE)\n" +
            "- **Cite patent numbers**: every technical finding must name its source patent number\n" +
            "- **Use concrete numbers**: do not write \"improved adhesion\"; write \"adhesion increased from 3.2 N/cm to 8.7 N/cm\"\n" +
            "- **Compare across patents**: use tables to compare technical approaches, performance data and applicable scenarios\n" +
            "- **No vague statements**: avoid filler such as \"many approaches exist in this field\"\n" +
            "- **Every section must have content**: no empty sections. If a section lacks enough information, " +
            "state \"Based on the available patent data this section cannot be completed; run XX experiment\"\n\n" +
            "Follow final_report_template for the report structure. " +
            "Output the report body directly.",
    );
  }

  parts.push(zh ? `# 用户 VOC\n\n${voc}\n` : `# User VOC\n\n${voc}\n`);

  if (docAnalysis) {
    parts.push(
      zh
        ? `# 用户上传的参考资料分析\n\n${docAnalysis}\n`
        : `# Analysis of the user-uploaded reference document\n\n${docAnalysis}\n`,
    );
  }

  // 智能截断预算（与旧版一致）
  let descBudget: number;
  if (patents.length > 25) descBudget = 0;
  else if (patents.length > 15) descBudget = 1500;
  else if (patents.length > 8) descBudget = 3000;
  else descBudget = 5000;

  if (patents.length > 0) {
    parts.push(
      zh
        ? `# 入选专利（共 ${patents.length} 篇，${withDetail} 篇有完整文本）\n`
        : `# Selected patents (${patents.length} total, ${withDetail} with full text)\n`,
    );
    patents.forEach((p, idx) => {
      const hasDetail = Boolean(p.detail_text);
      const marker = hasDetail ? (zh ? "【完整文本】" : "[Full text]") : zh ? "【仅摘要】" : "[Abstract only]";
      let block = zh
        ? `## 专利 ${idx + 1}: ${n(p.patent_number)} ${marker}\n` +
          `- 标题: ${n(p.title)}\n` +
          `- 受让人: ${n(p.assignee)}\n` +
          `- 公开日: ${n(p.publication_date)}\n` +
          `- 来源: ${n(p.source)} | ${n(p.source_url)}\n` +
          `- 摘要/片段:\n${n(p.snippet)}\n`
        : `## Patent ${idx + 1}: ${n(p.patent_number)} ${marker}\n` +
          `- Title: ${n(p.title)}\n` +
          `- Assignee: ${n(p.assignee)}\n` +
          `- Publication date: ${n(p.publication_date)}\n` +
          `- Source: ${n(p.source)} | ${n(p.source_url)}\n` +
          `- Abstract / excerpt:\n${n(p.snippet)}\n`;
      if (hasDetail && p.detail_text) {
        block += zh
          ? `- 详情文本:\n${truncateDetail(p.detail_text, descBudget, lang)}\n`
          : `- Full text:\n${truncateDetail(p.detail_text, descBudget, lang)}\n`;
      }
      parts.push(block);
    });
  }

  parts.push(SKILL_REFERENCE);

  return parts.join("\n\n");
}

function sectionBulletList(sections: ReturnType<typeof groupSections>): string {
  return sections.map((s) => `- ${headingLine(s).replace(/^##\s*/, "")}`).join("\n");
}

/** 分段指令：本次只输出该段的章节，并承接前文。 */
export function buildGroupRequest(opts: { groupIndex: number; priorText?: string; lang: Lang }): string {
  const groups = groupSectionsForIndex(opts.groupIndex);
  const first = groups[0]?.n ?? 0;
  const last = groups[groups.length - 1]?.n ?? 0;
  const total = 4;

  if (opts.lang === "zh") {
    const prior = opts.priorText?.trim()
      ? `\n\n## 已生成的前文（仅供承接上下文与保持编号/数据一致，不要重复输出）\n\n${opts.priorText.trim()}`
      : "";
    return (
      `# 本次输出范围（分段生成，共 ${total} 段）\n\n` +
      `你正在分段撰写上述报告，本次**只输出**第 ${first}–${last} 节（共 ${groups.length} 节）：\n\n` +
      `${sectionBulletList(groups)}\n\n` +
      "## 分段要求\n" +
      `- 严格沿用 final_report_template 的节标题（含编号）与表格列：标题格式为 \`## ${first}. <Title>\`，不得改写标题、不得增删章节\n` +
      `- 直接从 \`## ${first}. <Title>\` 开始输出；不要重复输出前文已有的章节，不要写开场白、结语或任何解释\n` +
      "- 每个章节都要有实质内容：有数据就写具体数值并标注来源专利号；无数据时写明「基于现有专利数据不足以完成此章节，建议补充 XX 实验」；不得编造专利、数值或文献\n" +
      "- 只能引用上文「入选专利」中出现的专利号，不得引入不存在的专利\n" +
      "- 表格使用 Markdown 表格，保持模板的列顺序" +
      prior
    );
  }

  const prior = opts.priorText?.trim()
    ? `\n\n## Already written (context only — do not repeat)\n\n${opts.priorText.trim()}`
    : "";
  return (
    `# Output scope for this call (segmented generation, ${total} parts)\n\n` +
    `You are writing the report in ${total} segments. This call outputs **only** sections ${first}–${last} (${groups.length} sections):\n\n` +
    `${sectionBulletList(groups)}\n\n` +
    "## Segment rules\n" +
    `- Keep the exact final_report_template headings (with numbers) and table columns: heading format \`## ${first}. <Title>\`; do not rename, add or drop sections\n` +
    `- Start directly with \`## ${first}. <Title>\`; do not repeat earlier sections, do not write an introduction, conclusion note or explanation\n` +
    "- Every section must contain substance: give concrete numbers with the source patent number where available; otherwise state \"Based on the available patent data this section cannot be completed; run XX experiment\"; never invent patents, values or references\n" +
    "- Only cite patent numbers from the selected patents above; never introduce non-existent patents\n" +
    "- Use Markdown tables and keep the template column order" +
    prior
  );
}

/** 续写指令：上一轮因长度被截断、缺少某些节时再调一次。 */
export function buildContinuationRequest(missing: number[], groupIndex: number, lang: Lang): string {
  const missingText = groupSectionsForIndex(groupIndex)
    .filter((s) => missing.includes(s.n))
    .map((s) => headingLine(s))
    .join("\n");
  if (lang === "zh") {
    return (
      "你上一次的输出在中途结束（可能达到长度上限），缺少以下章节：\n\n" +
      `${missingText}\n\n` +
      "请紧接着上文继续输出，只输出缺失的章节：严格沿用上面的节标题与表格列，不要重复已经输出的内容，不要重新开始。"
    );
  }
  return (
    "Your previous output stopped early (likely hit the length limit). Missing sections:\n\n" +
    `${missingText}\n\n` +
    "Continue from where the text stopped and output only the missing sections, keeping the exact headings and table columns. Do not repeat earlier content and do not restart."
  );
}

/* -------------------------------------------------------------------------- */

function groupSectionsForIndex(index: number): ReturnType<typeof groupSections> {
  const g = REPORT_GROUPS.find((x) => x.index === index) ?? REPORT_GROUPS[0];
  return groupSections(g);
}
