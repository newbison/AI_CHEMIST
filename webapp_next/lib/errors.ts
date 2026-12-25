export type AppErrorCode =
  | "NO_API_KEY"
  | "BAD_API_KEY"
  | "INSUFFICIENT_BALANCE"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "ABORTED"
  | "LLM_HTTP"
  | "SCHEMA_INVALID"
  | "NETWORK"
  | "UNKNOWN"
  /* 文档导入（FR-04，纯浏览器解析） */
  | "DOC_TOO_LARGE"
  | "DOC_UNSUPPORTED"
  | "DOC_PARSE_FAILED"
  | "DOC_EMPTY"
  | "DOC_NO_TEXT";

export interface AppErrorOptions {
  retryable?: boolean;
  status?: number;
  cause?: unknown;
}

/** 统一的错误类型：UI 按 code 映射文案，按 retryable 决定是否展示"重试"。 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly retryable: boolean;
  readonly status?: number;

  constructor(code: AppErrorCode, message: string, opts: AppErrorOptions = {}) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = "AppError";
    this.code = code;
    this.retryable = opts.retryable ?? false;
    this.status = opts.status;
  }
}

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (e instanceof Error) return new AppError("UNKNOWN", e.message, { cause: e });
  return new AppError("UNKNOWN", String(e));
}
