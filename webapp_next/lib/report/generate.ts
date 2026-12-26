/**
 * FR-05 报告流式生成（浏览器端，纯 fetch + ReadableStream，无后端）。
 *
 * 18 节分 4 段顺序生成，每段一次独立 LLM 调用（max_tokens 2400，避免 8192 截断）：
 *   - 逐段流式回调 onDelta，段结束 onGroupEnd
 *   - 段内若缺少应有章节标题 → 自动续写一次（onRetry 通知）
 *   - 任一段失败：已生成的段落保留，返回 { ok:false, failedGroup, groups }，UI 只重试该段
 *   - AbortController 立即断开 fetch；StrictMode 双挂载由调用方 single-flight 保护
 *
 * 真值约束：本模块只做「生成」，专利只来自入参 patents[]；产出后由 verify.ts 校验引用。
 */
import { AppError, toAppError } from "../errors";
import { streamChat, type ChatMessage } from "../llm";
import {
  buildContinuationRequest,
  buildGroupRequest,
  buildReportSystemPrompt,
  buildReportUserPrompt,
  type ReportPatent,
} from "../prompts/report";
import { REPORT_GROUP_COUNT, assembleReport, missingSectionNumbers } from "./sections";

export interface ReportInput {
  voc: string;
  patents: ReportPatent[];
  docAnalysis?: string | null;
  lang: "zh" | "en";
}

export interface ReportHandlers {
  onGroupStart?: (index: number, total: number) => void;
  onDelta?: (index: number, text: string) => void;
  onGroupEnd?: (index: number, text: string, complete: boolean, missing: number[]) => void;
  onRetry?: (info: { index: number; attempt: number; reason: string }) => void;
}

export interface GenerateReportOptions extends ReportHandlers {
  signal?: AbortSignal;
  /** 从第几段开始（1..4）。重试某段时传该段序号，并配合 priorGroups。 */
  startGroup?: number;
  /** 已成功生成的段文本（下标 = 段序号-1），重试时承接上下文。 */
  priorGroups?: string[];
  /** 每段 max_tokens，默认 2400（避免单次输出被 8192 截断）。 */
  maxTokens?: number;
}

export type GenerateReportResult =
  | {
      ok: true;
      groups: string[];
      markdown: string;
      elapsedMs: number;
      chars: number;
      /** 仍缺章节的段（续写一次后依旧不完整）—— report 可用但需提示 */
      incomplete: { index: number; missing: number[] }[];
    }
  | {
      ok: false;
      groups: string[];
      /** 失败/被取消的段序号（1..4） */
      failedGroup: number;
      error: AppError;
    };

const DEFAULT_MAX_TOKENS = 2400;
/** 前文注入预算：超过则只保留最近的尾部，防止 prompt 过长。 */
export const MAX_PRIOR_CHARS = 16000;

/** 拼接已生成的段作为"前文"上下文，超过预算时保留最近部分。 */
export function clipPrior(groups: readonly string[], budget = MAX_PRIOR_CHARS): string {
  const joined = groups
    .map((g) => (g ?? "").trim())
    .filter(Boolean)
    .join("\n\n");
  if (joined.length <= budget) return joined;
  return `（前文过长，仅保留最近 ${budget} 字符）\n\n${joined.slice(joined.length - budget)}`;
}

function isAborted(signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted);
}

interface StreamGroupArgs {
  input: ReportInput;
  groupIndex: number;
  priorText: string;
  system: string;
  baseUser: string;
  maxTokens: number;
  signal?: AbortSignal;
  handlers: ReportHandlers;
}

/** 生成单段：首轮 + 若缺章节则续写 1 次。返回该段全文。 */
async function generateGroup(args: StreamGroupArgs): Promise<string> {
  const { input, groupIndex, priorText, system, baseUser, maxTokens, signal, handlers } = args;

  const groupRequest = buildGroupRequest({ groupIndex, priorText, lang: input.lang });
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: `${baseUser}\n\n${groupRequest}` },
  ];

  let text = "";
  const run = async (msgs: ChatMessage[]) => {
    for await (const delta of streamChat(msgs, { signal, maxTokens, temperature: 0.3 })) {
      text += delta;
      handlers.onDelta?.(groupIndex, delta);
    }
  };

  await run(messages);

  let missing = missingSectionNumbers(text, groupIndex);
  if (missing.length > 0 && !isAborted(signal)) {
    handlers.onRetry?.({
      index: groupIndex,
      attempt: 1,
      reason: input.lang === "zh" ? `缺少第 ${missing.join("、")} 节，续写一次` : `Missing §${missing.join(", ")} — continuing once`,
    });
    const previous = text;
    // 续写前确保换行分隔，避免续写内容与上一行黏连（章节标题需独占一行）
    if (previous && !previous.endsWith("\n")) {
      text += "\n\n";
      handlers.onDelta?.(groupIndex, "\n\n");
    }
    const contMessages: ChatMessage[] = [
      ...messages,
      { role: "assistant", content: previous || "（空输出）" },
      { role: "user", content: buildContinuationRequest(missing, groupIndex, input.lang) },
    ];
    await run(contMessages);
    missing = missingSectionNumbers(text, groupIndex);
  }

  return text;
}

/**
 * 生成报告（默认 4 段全部；重试单段时传 startGroup + priorGroups）。
 * 不抛异常：失败以 { ok:false } 返回，便于 UI 保留已生成段落。
 */
export async function generateReport(
  input: ReportInput,
  opts: GenerateReportOptions = {},
): Promise<GenerateReportResult> {
  const startedAt = Date.now();
  const maxTokens = opts.maxTokens ?? DEFAULT_MAX_TOKENS;
  const startGroup = Math.min(Math.max(opts.startGroup ?? 1, 1), REPORT_GROUP_COUNT);

  const groups: string[] = [];
  const priorIn = opts.priorGroups ?? [];
  for (let i = 0; i < REPORT_GROUP_COUNT; i++) groups.push(priorIn[i] ?? "");
  // 重试的段及其后面的段文本清空
  for (let i = startGroup - 1; i < REPORT_GROUP_COUNT; i++) groups[i] = "";

  const system = buildReportSystemPrompt(input.lang);
  const baseUser = buildReportUserPrompt(input.voc, input.patents, input.docAnalysis, input.lang);
  const incomplete: { index: number; missing: number[] }[] = [];

  // 若只重试后半段，之前的段需检查是否完整
  for (let g = 1; g < startGroup; g++) {
    const missing = missingSectionNumbers(groups[g - 1], g);
    if (missing.length > 0) incomplete.push({ index: g, missing });
  }

  for (let g = startGroup; g <= REPORT_GROUP_COUNT; g++) {
    if (isAborted(opts.signal)) {
      return {
        ok: false,
        groups,
        failedGroup: g,
        error: new AppError("ABORTED", "已停止生成", { retryable: false }),
      };
    }
    opts.onGroupStart?.(g, REPORT_GROUP_COUNT);
    try {
      const text = await generateGroup({
        input,
        groupIndex: g,
        priorText: clipPrior(groups.slice(0, g - 1)),
        system,
        baseUser,
        maxTokens,
        signal: opts.signal,
        handlers: opts,
      });
      groups[g - 1] = text;
      const missing = missingSectionNumbers(text, g);
      if (missing.length > 0) incomplete.push({ index: g, missing });
      opts.onGroupEnd?.(g, text, missing.length === 0, missing);
    } catch (e) {
      const err = isAborted(opts.signal)
        ? new AppError("ABORTED", "已停止生成", { retryable: false })
        : toAppError(e);
      return { ok: false, groups, failedGroup: g, error: err };
    }
  }

  const markdown = assembleReport(groups);
  return {
    ok: true,
    groups,
    markdown,
    elapsedMs: Date.now() - startedAt,
    chars: markdown.length,
    incomplete,
  };
}

/** 把当前已生成的段拼成报告文本（供 UI 流式展示 / 导出）。 */
export function currentMarkdown(groups: readonly string[]): string {
  return assembleReport(groups);
}
