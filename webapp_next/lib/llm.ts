import { AppError, toAppError } from "./errors";
import { getApiKey } from "./settings";

export const DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions";
export const DEFAULT_MODEL = "deepseek-chat";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface StreamOptions {
  signal?: AbortSignal;
  model?: string;
  maxTokens?: number;
  temperature?: number;
}

function jsonHeaders(key: string): Record<string, string> {
  return { "Content-Type": "application/json", Authorization: `Bearer ${key}` };
}

function mapHttpError(status: number, detail: string): AppError {
  if (status === 401) return new AppError("BAD_API_KEY", "API Key 无效或已过期（401）", { status, retryable: false });
  if (status === 402) return new AppError("INSUFFICIENT_BALANCE", "DeepSeek 账户余额不足（402）", { status, retryable: false });
  if (status === 429) return new AppError("RATE_LIMITED", "请求过于频繁，请稍后重试（429）", { status, retryable: true });
  const snippet = detail.replace(/\s+/g, " ").slice(0, 160);
  return new AppError("LLM_HTTP", `DeepSeek 返回 ${status}${snippet ? `: ${snippet}` : ""}`, {
    status,
    retryable: status >= 500,
  });
}

function isAbort(e: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return (e instanceof DOMException && e.name === "AbortError") || (e instanceof Error && e.name === "AbortError");
}

/**
 * 流式调用 DeepSeek（OpenAI 兼容 /chat/completions），逐 chunk 产出文本。
 * 浏览器直连（CORS 已实测允许）；Key 仅发往 api.deepseek.com。
 */
export async function* streamChat(messages: ChatMessage[], opts: StreamOptions = {}): AsyncGenerator<string, void, void> {
  const key = getApiKey();
  if (!key) throw new AppError("NO_API_KEY", "尚未配置 DeepSeek API Key", { retryable: false });

  let res: Response;
  try {
    res = await fetch(DEEPSEEK_ENDPOINT, {
      method: "POST",
      headers: jsonHeaders(key),
      body: JSON.stringify({
        model: opts.model ?? DEFAULT_MODEL,
        messages,
        stream: true,
        temperature: opts.temperature ?? 0.3,
        max_tokens: opts.maxTokens ?? 2400,
      }),
      signal: opts.signal,
    });
  } catch (e) {
    if (isAbort(e, opts.signal)) throw new AppError("ABORTED", "已取消", { retryable: false });
    throw new AppError("NETWORK", "无法连接 DeepSeek，请检查网络后重试", { retryable: true, cause: e });
  }

  if (!res.ok) throw mapHttpError(res.status, await res.text().catch(() => ""));
  if (!res.body) throw new AppError("LLM_HTTP", "DeepSeek 未返回流式响应体", { retryable: true });

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") return;
        try {
          const json = JSON.parse(payload) as { choices?: { delta?: { content?: string } }[] };
          const delta = json.choices?.[0]?.delta?.content;
          if (delta) yield delta;
        } catch {
          /* 忽略心跳 / 注释等非 JSON 行 */
        }
      }
    }
  } catch (e) {
    if (isAbort(e, opts.signal)) throw new AppError("ABORTED", "已取消", { retryable: false });
    throw toAppError(e);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* already released */
    }
  }
}

export type TestFailCode = "NO_KEY" | "INVALID_KEY" | "NO_BALANCE" | "RATE_LIMITED" | "HTTP" | "NETWORK";

export interface TestResult {
  ok: boolean;
  message: string;
  /** 失败分类（FR-11 系统自检据此区分 Key 无效 / 余额不足 / 网络不可达）。 */
  code?: TestFailCode;
}

/** "测试连接"：发一条 max_tokens=1 的最小请求验证 Key 可用（不产生实质费用）。 */
export async function testConnection(apiKey: string, signal?: AbortSignal): Promise<TestResult> {
  const key = apiKey.trim();
  if (!key) return { ok: false, message: "请先填写 API Key", code: "NO_KEY" };
  const timeout = AbortSignal.timeout(15000);
  const merged = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const res = await fetch(DEEPSEEK_ENDPOINT, {
      method: "POST",
      headers: jsonHeaders(key),
      body: JSON.stringify({
        model: DEFAULT_MODEL,
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 1,
        stream: false,
      }),
      signal: merged,
    });
    if (res.ok) return { ok: true, message: "连接成功，Key 可用" };
    if (res.status === 401) return { ok: false, message: "Key 无效或已过期（401）", code: "INVALID_KEY" };
    if (res.status === 402) return { ok: false, message: "账户余额不足（402）", code: "NO_BALANCE" };
    if (res.status === 429) return { ok: false, message: "请求过于频繁（429），稍后再试", code: "RATE_LIMITED" };
    return { ok: false, message: `DeepSeek 返回 ${res.status}`, code: "HTTP" };
  } catch {
    return { ok: false, message: "网络错误或超时，无法连接 DeepSeek", code: "NETWORK" };
  }
}

export interface ChatOptions extends StreamOptions {
  /** 非流式调用硬超时（毫秒），默认 45s（FR-01 验收标准）。 */
  timeoutMs?: number;
}

function isTimeout(e: unknown, timeoutSignal: AbortSignal, userSignal?: AbortSignal): boolean {
  if (userSignal?.aborted) return false;
  if (timeoutSignal.aborted) return true;
  return e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError");
}

/**
 * 非流式调用（用于澄清 / CTQ / 搜索角度这类需要完整 JSON 的场景）。
 * 返回 message.content 原文；JSON 解析与 schema 校验在 lib/json.ts。
 */
export async function chatOnce(messages: ChatMessage[], opts: ChatOptions = {}): Promise<string> {
  const key = getApiKey();
  if (!key) throw new AppError("NO_API_KEY", "尚未配置 DeepSeek API Key", { retryable: false });

  const timeoutMs = opts.timeoutMs ?? 45000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeoutSignal]) : timeoutSignal;

  let res: Response;
  try {
    res = await fetch(DEEPSEEK_ENDPOINT, {
      method: "POST",
      headers: jsonHeaders(key),
      body: JSON.stringify({
        model: opts.model ?? DEFAULT_MODEL,
        messages,
        stream: false,
        temperature: opts.temperature ?? 0.3,
        max_tokens: opts.maxTokens ?? 2048,
      }),
      signal,
    });
  } catch (e) {
    if (opts.signal?.aborted) throw new AppError("ABORTED", "已取消", { retryable: false });
    if (isTimeout(e, timeoutSignal, opts.signal)) {
      throw new AppError("TIMEOUT", `AI 响应超过 ${Math.round(timeoutMs / 1000)} 秒已中止`, { retryable: true, cause: e });
    }
    throw new AppError("NETWORK", "无法连接 DeepSeek，请检查网络后重试", { retryable: true, cause: e });
  }

  if (!res.ok) throw mapHttpError(res.status, await res.text().catch(() => ""));

  let data: unknown;
  try {
    data = await res.json();
  } catch (e) {
    throw new AppError("LLM_HTTP", "DeepSeek 返回内容不是合法 JSON", { retryable: true, cause: e });
  }
  const content = (data as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new AppError("LLM_HTTP", "DeepSeek 响应缺少文本内容", { retryable: true });
  }
  return content;
}
