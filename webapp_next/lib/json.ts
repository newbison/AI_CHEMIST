import type { z } from "zod";
import { AppError, toAppError } from "./errors";
import { chatOnce, type ChatMessage, type ChatOptions } from "./llm";

/**
 * 宽松提取 JSON：依次尝试 原文 → ```json 代码块 → 第一个 {...} → 第一个 [...]。
 * 模型偶尔会在 JSON 前后加解释文字，这里负责兜住。
 */
export function extractJson(text: string): unknown {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return null;

  const candidates: string[] = [trimmed];
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) candidates.push(fence[1].trim());

  const objStart = trimmed.indexOf("{");
  const objEnd = trimmed.lastIndexOf("}");
  if (objStart >= 0 && objEnd > objStart) candidates.push(trimmed.slice(objStart, objEnd + 1));

  const arrStart = trimmed.indexOf("[");
  const arrEnd = trimmed.lastIndexOf("]");
  if (arrStart >= 0 && arrEnd > arrStart) candidates.push(trimmed.slice(arrStart, arrEnd + 1));

  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      /* try next */
    }
  }
  return null;
}

/** 认证类 / 用户主动取消：必须上抛到 UI（提示去设置 Key 或不做降级）。 */
const FATAL_CODES: ReadonlySet<string> = new Set([
  "NO_API_KEY",
  "BAD_API_KEY",
  "INSUFFICIENT_BALANCE",
  "ABORTED",
]);

export function isFatalAppError(e: unknown): boolean {
  return e instanceof AppError && FATAL_CODES.has(e.code);
}

/**
 * 调 LLM 并校验 JSON：
 * - 解析 / schema 失败 → 自动重试 1 次（共 2 次尝试）；
 * - 网络 / 限流 / 超时等可重试错误 → 同样重试 1 次；
 * - 认证错误、取消 → 直接上抛；
 * - 两次都失败 → 抛出 SCHEMA_INVALID / 原错误（由调用方降级）。
 */
export async function chatJson<T>(
  messages: ChatMessage[],
  schema: z.ZodType<T>,
  opts: ChatOptions = {},
): Promise<T> {
  let lastError: AppError | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    let text: string;
    try {
      text = await chatOnce(messages, opts);
    } catch (e) {
      const appErr = toAppError(e);
      if (appErr.code === "NO_API_KEY" || appErr.code === "BAD_API_KEY" || appErr.code === "INSUFFICIENT_BALANCE" || appErr.code === "ABORTED") {
        throw appErr;
      }
      lastError = appErr;
      continue;
    }

    const parsed = extractJson(text);
    const result = schema.safeParse(parsed);
    if (result.success) return result.data;

    const firstIssue = result.error.issues[0];
    lastError = new AppError(
      "SCHEMA_INVALID",
      `模型输出不符合约定结构${firstIssue ? `: ${firstIssue.message}` : ""}`,
      { retryable: true, cause: result.error },
    );
  }

  throw lastError ?? new AppError("SCHEMA_INVALID", "模型输出无法解析", { retryable: true });
}
