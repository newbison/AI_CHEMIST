import { z } from "zod";
import type { Lang } from "./i18n";
import { chatJson, isFatalAppError } from "./json";
import { clarifyPrompt, enrichPrompt, strategiesPrompt } from "./prompts/voc";
import type {
  ClarifyResult,
  EnrichResult,
  SearchStrategy,
  StrategiesResult,
} from "./types";

/**
 * FR-01 VOC 理解与澄清（浏览器端直连 DeepSeek）。
 *
 * 约定：
 * - 所有输出经 zod 校验，失败在 chatJson 内自动重试 1 次；
 * - 再失败则"降级"（返回空问题 / 原文 / 空角度 + degraded=true），不把解析错误抛到界面；
 * - 认证类错误（401/402/无 Key）与用户取消照常上抛，由 UI 引导去设置里改 Key。
 */

export interface VocCallOptions {
  signal?: AbortSignal;
  /** 输出语言（默认中文）；英文模式下提示词与降级文案均为英文。 */
  lang?: Lang;
}

/* ------------------------------ zod schemas ------------------------------ */

const clarifySchema = z.object({
  analysis: z.string().optional().default(""),
  questions: z
    .array(
      z.object({
        id: z.string().min(1),
        question: z.string().min(1),
        options: z.array(z.string().min(1)).min(2),
        allow_custom: z.boolean().optional().default(true),
      }),
    )
    .optional()
    .default([]),
});

const enrichSchema = z.object({
  enriched_voc: z.string().optional().default(""),
  changes: z.array(z.string()).optional().default([]),
});

const strategiesSchema = z.object({
  strategies: z
    .array(
      z.object({
        angle: z.string().optional().default(""),
        query: z.string().min(1),
        rationale: z.string().optional().default(""),
      }),
    )
    .optional()
    .default([]),
  fallback_keywords: z.string().optional().default(""),
});

/* ------------------------------ 降级工具 ------------------------------ */

/** 从 VOC 原文朴素提取中文关键词（AI 不可用时的兜底：直接拿原文前 60 字给真值库匹配）。 */
function naiveKeywords(voc: string): string {
  return voc.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

function cleanStrategy(
  s: { angle?: string; query: string; rationale?: string },
  lang: Lang = "zh",
): SearchStrategy {
  return {
    angle: (s.angle ?? "").trim() || (lang === "zh" ? "未命名角度" : "Unnamed angle"),
    query: s.query.trim(),
    rationale: (s.rationale ?? "").trim(),
  };
}

/* ------------------------------ FR-01.1 澄清 ------------------------------ */

export async function clarifyVoc(
  input: { voc: string; numQuestions?: number },
  opts: VocCallOptions = {},
): Promise<ClarifyResult> {
  const voc = (input.voc ?? "").trim();
  if (!voc) return { questions: [], analysis: "" };

  try {
    const raw = await chatJson(
      [{ role: "user", content: clarifyPrompt(voc, input.numQuestions ?? 4, opts.lang ?? "zh") }],
      clarifySchema,
      { signal: opts.signal, temperature: 0.3, maxTokens: 2048 },
    );
    const questions = raw.questions
      .slice(0, 5)
      .map((q) => ({
        id: q.id.trim(),
        question: q.question.trim(),
        options: q.options.map((o) => o.trim()).filter((o) => o.length > 0),
        allow_custom: q.allow_custom,
      }))
      .filter((q) => q.id.length > 0 && q.question.length > 0 && q.options.length >= 2);
    return { questions, analysis: raw.analysis.trim() };
  } catch (e) {
    if (isFatalAppError(e)) throw e;
    return { questions: [], analysis: "", degraded: true };
  }
}

/* ------------------------------ FR-01.2 合成 CTQ ------------------------------ */

export async function enrichVoc(
  input: { voc: string; answers: { id: string; question: string; answer: string }[] },
  opts: VocCallOptions = {},
): Promise<EnrichResult> {
  const voc = (input.voc ?? "").trim();
  if (!voc) return { enriched_voc: "", changes: [] };

  const answered = input.answers.filter((a) => a.answer.trim().length > 0);
  if (answered.length === 0) return { enriched_voc: voc, changes: [] };

  const qaText = answered.map((a, i) => `Q${i + 1}: ${a.question}\nA: ${a.answer}`).join("\n\n");

  try {
    const raw = await chatJson(
      [{ role: "user", content: enrichPrompt(voc, qaText, opts.lang ?? "zh") }],
      enrichSchema,
      { signal: opts.signal, temperature: 0.2, maxTokens: 2048 },
    );
    const enriched = raw.enriched_voc.trim();
    if (!enriched) throw new Error("empty enriched_voc");
    return {
      enriched_voc: enriched,
      changes: raw.changes.map((c) => c.trim()).filter((c) => c.length > 0),
    };
  } catch (e) {
    if (isFatalAppError(e)) throw e;
    // 降级：保留原文 + 简单拼接答案，不丢用户信息
    const en = opts.lang === "en";
    return {
      enriched_voc: en ? `${voc}\n\n[Clarification answers]\n${qaText}` : `${voc}\n\n【澄清补充】\n${qaText}`,
      changes: [en ? "AI parsing failed — clarification answers were appended to the original VOC" : "AI 解析失败，已把澄清答案直接拼接在原文后"],
      degraded: true,
    };
  }
}

/* ------------------------------ FR-01.3 搜索角度 ------------------------------ */

export async function strategies(
  input: { voc: string; ctq?: string; numAngles?: number },
  opts: VocCallOptions = {},
): Promise<StrategiesResult> {
  const voc = (input.voc ?? "").trim();
  const fallback = naiveKeywords(voc);
  if (!voc) return { strategies: [], fallback_keywords: "", degraded: false };

  const lang = opts.lang ?? "zh";
  try {
    const raw = await chatJson(
      [{ role: "user", content: strategiesPrompt(voc, input.ctq, input.numAngles ?? 4, lang) }],
      strategiesSchema,
      { signal: opts.signal, temperature: 0.2, maxTokens: 1024 },
    );
    const list = raw.strategies.slice(0, 5).map((s) => cleanStrategy(s, lang)).filter((s) => s.query.length > 0);
    const keywords = raw.fallback_keywords.trim() || fallback;
    if (list.length === 0) {
      return { strategies: [], fallback_keywords: keywords, degraded: true };
    }
    return { strategies: list, fallback_keywords: keywords };
  } catch (e) {
    if (isFatalAppError(e)) throw e;
    return { strategies: [], fallback_keywords: fallback, degraded: true };
  }
}
