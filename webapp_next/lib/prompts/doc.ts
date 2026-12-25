/**
 * FR-04 文档分析 prompt（浏览器端调 DeepSeek，非流式）。
 *
 * 定位：把用户上传的内部资料转成「可注入报告的私有证据」——
 * 只提取文档里真实存在的内容（数值 / 条件 / 出处），缺失就写"文档未提供"，绝不虚构。
 * 不产出专利记录，也不给法律 FTO 结论。
 */
import type { Lang } from "../i18n";

export interface DocAnalysisPromptInput {
  docName: string;
  text: string;
  /** 客户需求（VOC / CTQ），用于判断资料与需求的关联性 */
  voc?: string;
  lang: Lang;
}

export function docAnalysisPrompt(input: DocAnalysisPromptInput): string {
  const voc = (input.voc ?? "").trim();
  return input.lang === "zh" ? zhPrompt(input.docName, input.text, voc) : enPrompt(input.docName, input.text, voc);
}

function zhPrompt(docName: string, text: string, voc: string): string {
  return `你是材料 / 化工研发领域的技术文档分析专家。请把下面这份客户内部资料（文件名：${docName}）分析成可纳入 R&D 报告的结构化证据。

客户需求（VOC，仅用于判断资料与需求的关联；资料中与 VOC 无关但明确写出的技术事实同样要提取）：
${voc || "（未提供）"}

文档内容（可能已截断）：
---
${text}
---

要求：
1. summary：3–6 句话，交代文档类型（论文 / 实验报告 / 技术规范 / 竞品资料等）、研究对象、核心方法、主要结论。
2. xItems：文档明确给出的 X（材料 / 组分 / 配方 / 工艺参数 / 结构特征）。每条一句话，尽量带原文的**具体数值、单位与范围**，并注明出处位置（如「§3.2」「表 2」「图 4」）。
3. yItems：文档明确给出的 Y（性能 / 测试结果 / 指标）。每条带数值、单位与测试条件（温度、时间、介质等）；有测试方法请一并写出。
4. insights：3–6 条对研发决策有价值的要点：与 VOC / 目标性能的关系、可迁移的方法或配方思路、与专利证据可能互补或冲突之处、证据强度（数据量 / 是否设对照 / 是否重复验证）。
5. 只写文档里真实存在的内容。文档没写的，明确写「文档未提供」，**绝不虚构数值、文献、标准编号或专利号**；需要推测的地方以「[推断]」开头并说明依据。
6. 不要给出法律意义上的 FTO / 侵权结论，也不要评价专利有效性。
7. 全部用中文回答；专业术语、材料牌号、测试标准名可保留原文。

只返回一个 JSON 对象，不要任何解释文字或 Markdown 代码块：
{
  "summary": "文档摘要",
  "xItems": ["X 要点……", "……"],
  "yItems": ["Y 要点……", "……"],
  "insights": ["洞察……", "……"]
}`;
}

function enPrompt(docName: string, text: string, voc: string): string {
  return `You are a technical document analyst in materials / chemical R&D. Turn the customer's internal document below (file: ${docName}) into structured evidence that can be fed into an R&D report.

Customer need (VOC — only to judge relevance; technical facts explicitly stated in the document must be extracted even if unrelated to the VOC):
${voc || "(not provided)"}

Document content (may be truncated):
---
${text}
---

Requirements:
1. summary: 3–6 sentences covering the document type (paper / lab report / spec / competitor material), subject, core methods and main conclusions.
2. xItems: X stated in the document (materials / components / formulations / process parameters / structural features). One line each, keeping the **exact numbers, units and ranges** and citing the location (e.g. "§3.2", "Table 2", "Fig. 4").
3. yItems: Y stated in the document (performance / test results / metrics). Keep numbers, units and test conditions (temperature, time, medium); include the test method when given.
4. insights: 3–6 decision-relevant points: relation to the VOC / target performance, transferable methods or formulation ideas, where it may complement or conflict with patent evidence, and evidence strength (sample size / controls / repeats).
5. Only state what is actually in the document. When something is missing, write "not provided in the document" — **never invent numbers, references, standards or patent numbers**; mark any inference with "[Inference]" and give the basis.
6. Do not give legal FTO / infringement conclusions and do not assess patent validity.
7. Answer in English; keep material grades, test standards and proper nouns as-is.

Return only one JSON object, with no explanation text or Markdown code fence:
{
  "summary": "document summary",
  "xItems": ["X point …", "…"],
  "yItems": ["Y point …", "…"],
  "insights": ["insight …", "…"]
}`;
}
