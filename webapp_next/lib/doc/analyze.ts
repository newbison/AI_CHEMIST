/**
 * FR-04 文档分析 —— 把浏览器内解析出的文本调 DeepSeek 转成结构化证据（非流式，走 chatJson）。
 *
 * 设计：
 * - 输出做"宽松归一化"（normalizeAnalysis）：模型偶尔把数组写成 [{item, detail}] 也能接住，
 *   不因 schema 细节反复失败；两次尝试仍失败则降级为原文摘录（degraded=true），不抛给界面。
 * - 认证类错误（无 Key / 401 / 402 / 用户取消）照常上抛，由 UI 引导去设置。
 * - 结果只作为「用户提供的参考资料分析」注入报告 prompt（见 lib/prompts/report.ts），
 *   不产生专利记录，也不参与专利引用校验的来源。
 */
import { z } from "zod";
import { AppError } from "../errors";
import type { Lang } from "../i18n";
import { chatJson, isFatalAppError } from "../json";
import { docAnalysisPrompt } from "../prompts/doc";
import type { DocAnalysis } from "../types";

/** 送入模型的文本上限（与 parseDocFile 的 40,000 字符上限一致）。 */
export const MAX_ANALYZE_CHARS = 40_000;
/** 注入报告 prompt 的分析文本上限（报告 prompt 本身已很长，控制在这里避免挤占上下文）。 */
export const MAX_DOC_ANALYSIS_CHARS = 4_000;

/* ------------------------------ 归一化工具 ------------------------------ */

/** 任意值 → 单行可读文本（对象取 item/value + detail 拼接；数组用「；」连接）。 */
export function toLine(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.replace(/\s+/g, " ").trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(toLine).filter(Boolean).join("；");
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const head = toLine(o.item ?? o.name ?? o.value ?? o.label ?? o.x ?? o.y ?? "");
    const detail = toLine(o.detail ?? o.description ?? o.evidence ?? o.note ?? "");
    if (head && detail) return `${head} — ${detail}`;
    if (head || detail) return head || detail;
    return Object.values(o).map(toLine).filter(Boolean).join("；");
  }
  return "";
}

/** 任意值 → 字符串数组（去空、截断到 max 条）。 */
export function toList(v: unknown, max = 20): string[] {
  const arr = Array.isArray(v) ? v : v === null || v === undefined || v === "" ? [] : [v];
  return arr.map(toLine).filter(Boolean).slice(0, max);
}

const docAnalysisSchema = z.object({
  summary: z.unknown().optional(),
  xItems: z.unknown().optional(),
  yItems: z.unknown().optional(),
  insights: z.unknown().optional(),
});

/**
 * 把模型返回的 JSON 对象归一化为 DocAnalysis。
 * 返回 null 表示完全拿不到可用内容（由调用方决定重试 / 降级）。
 */
export function normalizeAnalysis(raw: unknown, docName: string): DocAnalysis | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const summary = toLine(o.summary ?? o.abstract ?? o.overview ?? "");
  const xItems = toList(o.xItems ?? o.x_items ?? o.X ?? o.x);
  const yItems = toList(o.yItems ?? o.y_items ?? o.Y ?? o.y);
  const insights = toList(o.insights ?? o.key_insights ?? o.keyInsights);
  if (!summary && xItems.length === 0 && yItems.length === 0 && insights.length === 0) return null;
  return { docName, summary, xItems, yItems, insights };
}

/* ------------------------------ analyzeDoc ------------------------------ */

export interface AnalyzeDocInput {
  text: string;
  docName: string;
  voc?: string;
  lang?: Lang;
}

export interface AnalyzeDocOptions {
  signal?: AbortSignal;
  /** 单次非流式调用超时，默认 60s（长文档比 VOC 澄清更慢）。 */
  timeoutMs?: number;
}

/** 降级：保留原文摘录（600 字符），不丢用户信息、不虚构分析。 */
function degradedAnalysis(docName: string, text: string): DocAnalysis {
  return {
    docName,
    summary: text.slice(0, 600),
    xItems: [],
    yItems: [],
    insights: [],
    degraded: true,
  };
}

export async function analyzeDoc(input: AnalyzeDocInput, opts: AnalyzeDocOptions = {}): Promise<DocAnalysis> {
  const docName = (input.docName ?? "").trim() || "document";
  const lang: Lang = input.lang ?? "zh";
  const text = (input.text ?? "").replace(/\r\n?/g, "\n").trim();
  if (!text) return degradedAnalysis(docName, "");

  const promptText =
    text.length > MAX_ANALYZE_CHARS ? `${text.slice(0, MAX_ANALYZE_CHARS)}\n\n[...文档已截断，原文共 ${text.length} 字符...]` : text;

  try {
    const raw = await chatJson(
      [{ role: "user", content: docAnalysisPrompt({ docName, text: promptText, voc: input.voc, lang }) }],
      docAnalysisSchema,
      { signal: opts.signal, temperature: 0.2, maxTokens: 2048, timeoutMs: opts.timeoutMs ?? 60000 },
    );
    const analysis = normalizeAnalysis(raw, docName);
    if (!analysis) throw new AppError("SCHEMA_INVALID", "模型输出为空分析", { retryable: true });
    return analysis;
  } catch (e) {
    if (isFatalAppError(e)) throw e;
    return degradedAnalysis(docName, text);
  }
}

/* -------------------------- 格式化（注入报告用） -------------------------- */

/** 把分析结果格式化为 Markdown（报告 prompt 的「# 用户上传的参考资料分析」段落），总长 ≤ 4,000 字符。 */
export function formatDocAnalysisForReport(analysis: DocAnalysis, lang: Lang = "zh"): string {
  const zh = lang === "zh";
  const parts: string[] = [`## ${zh ? "文档" : "Document"}: ${analysis.docName}`];

  if (analysis.degraded && !zh) parts.push("> Note: AI analysis unavailable — the excerpt below is raw text only.");
  if (analysis.degraded && zh) parts.push("> 注：AI 分析不可用，以下仅为原文摘录片段。");
  if (analysis.summary) parts.push(`${zh ? "**摘要**" : "**Summary**"}: ${analysis.summary}`);

  const list = (title: string, items: string[]) => {
    if (items.length > 0) parts.push(`**${title}**\n${items.map((i) => `- ${i}`).join("\n")}`);
  };
  list(zh ? "X（材料 / 工艺参数）" : "X (materials / process parameters)", analysis.xItems);
  list(zh ? "Y（性能 / 结果）" : "Y (performance / results)", analysis.yItems);
  list(zh ? "关键洞察" : "Key insights", analysis.insights);

  let out = parts.join("\n\n");
  if (out.length > MAX_DOC_ANALYSIS_CHARS) {
    out = `${out.slice(0, MAX_DOC_ANALYSIS_CHARS).trimEnd()}\n\n${zh ? "[...已截断]" : "[...truncated]"}`;
  }
  return out;
}
