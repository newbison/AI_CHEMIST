import { t, type I18nKey, type Lang } from "./i18n";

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

/**
 * 单一错误文案映射（FR-11 打磨）：所有界面统一通过 presentError / errorText 取用户可读文案，
 * 组件不再各自维护 switch。needsKey=true 表示应引导用户去「设置」里检查或填写 Key。
 */
export interface ErrorPresentation {
  key: I18nKey;
  needsKey: boolean;
  retryable: boolean;
}

const PRESENTATION: Record<AppErrorCode, { key: I18nKey; needsKey?: boolean }> = {
  NO_API_KEY: { key: "err.noKey", needsKey: true },
  BAD_API_KEY: { key: "err.badKey", needsKey: true },
  INSUFFICIENT_BALANCE: { key: "err.balance", needsKey: true },
  RATE_LIMITED: { key: "err.rate" },
  TIMEOUT: { key: "err.timeout" },
  ABORTED: { key: "err.aborted" },
  LLM_HTTP: { key: "err.http" },
  SCHEMA_INVALID: { key: "err.schema" },
  NETWORK: { key: "err.network" },
  UNKNOWN: { key: "err.unknown" },
  DOC_TOO_LARGE: { key: "doc.errTooLarge" },
  DOC_UNSUPPORTED: { key: "doc.errUnsupported" },
  DOC_PARSE_FAILED: { key: "doc.errParse" },
  DOC_EMPTY: { key: "doc.errEmpty" },
  DOC_NO_TEXT: { key: "doc.errNoText" },
};

/**
 * 把任意异常转为界面文案描述。
 * fallback 用于某一场景覆盖默认兜底（如文档解析屏用 doc.errUnknown）。
 */
export function presentError(e: unknown, fallback: I18nKey = "err.unknown"): ErrorPresentation {
  const err = toAppError(e);
  const hit = PRESENTATION[err.code];
  /* 无法归类的错误（UNKNOWN）交给调用场景的 fallback，比如文档屏用 doc.errUnknown。 */
  if (err.code === "UNKNOWN" && fallback !== "err.unknown") {
    return { key: fallback, needsKey: false, retryable: err.retryable };
  }
  return { key: hit.key, needsKey: hit.needsKey ?? false, retryable: err.retryable };
}

/** 直接得到指定语言的用户可读文案。 */
export function errorText(lang: Lang, e: unknown, fallback: I18nKey = "err.unknown"): string {
  return t(lang, presentError(e, fallback).key);
}

/** "测试连接" / Key 探测的失败分类（与 AppErrorCode 不同，是一组更轻的探测状态码）。 */
export type ProbeFailCode = "NO_KEY" | "INVALID_KEY" | "NO_BALANCE" | "RATE_LIMITED" | "HTTP" | "NETWORK";

const PROBE_FAIL_KEY: Record<ProbeFailCode, I18nKey> = {
  NO_KEY: "err.noKey",
  INVALID_KEY: "sc.msgInvalidKey",
  NO_BALANCE: "sc.msgNoBalance",
  RATE_LIMITED: "sc.msgRateLimited",
  HTTP: "sc.msgHttp",
  NETWORK: "sc.msgNetwork",
};

/**
 * 探测失败原因的统一文案：设置弹窗「测试连接」与自检面板共用，按 code 走 i18n，
 * 保证英文界面不出现 testConnection 的中文原始 message；未知 code 才回退到原始信息。
 */
export function probeFailText(lang: Lang, code: string | undefined, fallback = ""): string {
  const key = code ? PROBE_FAIL_KEY[code as ProbeFailCode] : undefined;
  return key ? t(lang, key) : fallback;
}
