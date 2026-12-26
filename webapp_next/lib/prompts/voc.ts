/**
 * VOC 相关提示词（从旧版 webapp/backend/voc_analyzer.py 原样移植，保持行为一致）。
 * 仅用于"理解需求"（澄清问题 / 合成 CTQ / 拆解搜索角度），绝不用于生成专利。
 * 中英双语：`lang` 决定模型输出语言；中文分支与旧版逐字一致。
 */
import type { Lang } from "../i18n";

/** FR-01.1：生成应用领域 / 场景细分选择（只问 q1，不追问具体性能数值）。 */
export function clarifyPrompt(voc: string, numQuestions: number, lang: Lang = "zh"): string {
  const n = Math.max(3, Math.min(5, numQuestions));
  if (lang === "en") {
    return `You are an expert in materials science product applications. Analyze the customer's product description (VOC) below and generate ${n} specific application areas / market segments for the user to choose from.

VOC:
${voc}

Requirements:
1. Do not ask for specific performance numbers (e.g., temperature, strength, transmittance).
2. Give distinct application areas / market segments, each with a short scene description.
3. Each option must be specific and clearly differentiated — avoid near-duplicates (e.g., phone brands only).
4. Option descriptions should capture the typical traits and key needs of that area; no precise numbers needed.
5. Generate exactly one question (q1); its options are the application areas.

Return JSON only, with no explanatory text:
{
  "analysis": "Brief analysis of the VOC naming the likely application directions (1–2 sentences)",
  "questions": [
    {
      "id": "q1",
      "question": "Which application area is your product mainly for?",
      "options": [
        "Area A — short description of this area's characteristics and key needs",
        "Area B — short description of this area's characteristics and key needs"
      ],
      "allow_custom": true
    }
  ]
}`;
  }
  return `你是材料科学产品应用领域专家。分析下面的客户产品描述(VOC)，
生成 ${n} 个具体的应用领域/市场细分方向供用户选择。

VOC:
${voc}

要求：
1. 不要问具体的性能数值（如温度、强度、透光率等具体数字）
2. 给出几个不同的应用领域/场景细分方向，每个方向附带简短的场景描述
3. 每个选项要具体且有区分度，不能都是非常相似的（如都是"手机"但不同品牌）
4. 选项描述包含该方向的典型应用特征即可，不需要精确数字
5. 只生成一个问题（q1），选项就是不同的领域方向

只返回 JSON，不要任何解释文字：
{
  "analysis": "对 VOC 的简单分析，指出可能的几个应用方向（1-2句话）",
  "questions": [
    {
      "id": "q1",
      "question": "您的产品主要面向哪个应用领域？",
      "options": [
        "领域A — 简短描述该领域的特点和关键需求",
        "领域B — 简短描述该领域的特点和关键需求"
      ],
      "allow_custom": true
    }
  ]
}`;
}

/** FR-01.2：把原始 VOC + 澄清答案合成为带指标、目标值、测试方法的 CTQ 文本。 */
export function enrichPrompt(originalVoc: string, qaText: string, lang: Lang = "zh"): string {
  if (lang === "en") {
    return `You are an R&D requirements analyst in materials science. Using the customer's original VOC and the clarification answers, produce an enhanced VOC (a measurable CTQ).

Original VOC:
${originalVoc}

Clarification Q&A:
${qaText}

Requirements:
1. Preserve all information from the original VOC.
2. Blend the new information from the answers in naturally (do not merely append it).
3. Rewrite in clear, professional language, structured (product / materials / performance / constraints / targets), pushing toward "quantifiable metric + target value + test method" wherever possible.
4. Mark newly added information with a "[Supplementary]" prefix.
5. If an answer contradicts the original VOC, follow the answer and mark it "[Corrected]".

Return JSON only, with no explanatory text:
{
  "enriched_voc": "full text of the enhanced VOC",
  "changes": ["Added application: power-battery cells", "Specified test condition: 85 °C / 72 h"]
}`;
  }
  return `你是材料科学研发需求分析专家。根据用户的原始 VOC 和澄清答案，生成一个增强版 VOC（可量化的 CTQ）。

原始 VOC:
${originalVoc}

澄清问答:
${qaText}

要求：
1. 保留原始 VOC 的所有信息
2. 把答案中的新信息自然融入（不要简单拼接）
3. 用专业但清晰的语言重写，结构化呈现（产品/材料/性能/约束/目标），尽可能落到"可量化指标 + 目标值 + 测试方法"
4. 标注哪些是新增信息（用【补充】前缀）
5. 如发现答案与原 VOC 矛盾，以答案为准并标注【修正】

只返回 JSON，不要任何解释文字：
{
  "enriched_voc": "增强版 VOC 全文",
  "changes": ["补充了应用场景：动力电池电芯", "明确了温度范围：85°C/72h"]
}`;
}

/** FR-01.3：从 VOC（+ CTQ）拆解 3–5 个互补的技术角度，并给出降级用的中文关键词。 */
export function strategiesPrompt(voc: string, ctq: string | undefined, numAngles: number, lang: Lang = "zh"): string {
  const n = Math.max(3, Math.min(5, numAngles));
  const hasCtq = Boolean(ctq && ctq.trim() && ctq.trim() !== voc.trim());
  if (lang === "en") {
    const ctqBlock = hasCtq ? `\n\nSynthesized measurable requirement (CTQ):\n${ctq}` : "";
    return `You are a patent search strategy expert. Analyze the customer need (VOC) below and break it into ${n} complementary technical angles.
For each angle, produce a set of precise English patent-search keywords, plus core Chinese keywords used for matching the local truth store.

VOC:
${voc}${ctqBlock}

Requirements:
1. Decompose along product body, key materials, core process, and performance / failure mechanisms; angles should complement each other without overlap.
2. Each query uses 3–7 English words — precise technical terms that appear in patents (not a full sentence).
3. Focus each query on "how patents would describe this technology", not a vague application scene.
4. fallback_keywords: 3–6 core Chinese technical keywords extracted from the VOC, space-separated, no generic words (e.g., a bare "胶带"). They are used to match the local Chinese patent store.
5. Return only a JSON object, with no explanatory text.

Example (VOC: lithium battery termination tape, electrolyte-resistant):
{
  "strategies": [
    {"angle": "Tape body structure", "query": "pressure sensitive adhesive tape battery termination", "rationale": "Directly hits termination-tape product patents"},
    {"angle": "Electrolyte-resistant adhesive formulation", "query": "acrylic adhesive electrolyte resistant lithium battery", "rationale": "Targets electrolyte resistance of adhesive formulations"},
    {"angle": "Backing film and insulation layer", "query": "polyimide PET film insulation battery tape", "rationale": "Backing selection and electrical insulation patents"},
    {"angle": "High-temperature aging and adhesion retention", "query": "adhesive peel strength high temperature electrolyte aging", "rationale": "Performance testing and failure-mechanism patents"}
  ],
  "fallback_keywords": "锂电池 终止胶带 耐电解液 压敏胶"
}`;
  }
  const ctqBlock = hasCtq ? `\n\n已合成的量化需求（CTQ）:\n${ctq}` : "";
  return `你是专利检索策略专家。分析下面的客户需求(VOC)，拆解出 ${n} 个互补的技术角度，
每个角度生成一组精准的英文专利检索关键词，并给出用于本地真值库匹配的中文核心关键词。

VOC:
${voc}${ctqBlock}

要求：
1. 从产品本体、关键材料、核心工艺、性能/失效机理等维度拆解，角度之间尽量互补不重叠
2. 每组 query 用 3-7 个英文词，是专利检索中会出现的精准技术术语组合（不要整句）
3. query 要聚焦"专利里会怎么写这个技术"，而不是泛泛的应用场景
4. fallback_keywords 是从 VOC 里提取的 3-6 个核心中文技术关键词，空格分隔，不要泛词（如单独的"胶带"）
5. 只返回 JSON 对象，不要任何解释文字

示例（VOC: 锂电池终止胶带，耐电解液浸泡）:
{
  "strategies": [
    {"angle": "胶带本体结构", "query": "pressure sensitive adhesive tape battery termination", "rationale": "直接命中终止胶带产品类专利"},
    {"angle": "胶粘剂耐电解液配方", "query": "acrylic adhesive electrolyte resistant lithium battery", "rationale": "聚焦胶粘剂配方的耐电解液性能"},
    {"angle": "基材与绝缘层", "query": "polyimide PET film insulation battery tape", "rationale": "基材选型与电气绝缘相关专利"},
    {"angle": "高温老化与粘接力保持", "query": "adhesive peel strength high temperature electrolyte aging", "rationale": "性能测试与失效机理类专利"}
  ],
  "fallback_keywords": "锂电池 终止胶带 耐电解液 压敏胶"
}`;
}
