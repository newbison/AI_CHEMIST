import { describe, expect, it } from "vitest";
import { AppError, errorText, presentError, probeFailText, toAppError, type AppErrorCode } from "@/lib/errors";

const ALL_CODES: AppErrorCode[] = [
  "NO_API_KEY",
  "BAD_API_KEY",
  "INSUFFICIENT_BALANCE",
  "RATE_LIMITED",
  "TIMEOUT",
  "ABORTED",
  "LLM_HTTP",
  "SCHEMA_INVALID",
  "NETWORK",
  "UNKNOWN",
  "DOC_TOO_LARGE",
  "DOC_UNSUPPORTED",
  "DOC_PARSE_FAILED",
  "DOC_EMPTY",
  "DOC_NO_TEXT",
];

describe("presentError", () => {
  it("每个 AppErrorCode 都映射到独立文案 key（无重复遗漏）", () => {
    const keys = ALL_CODES.map((code) => presentError(new AppError(code, "x")).key);
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(ALL_CODES.length);
  });

  it("引导设置 Key 的只有三类 Key 相关错误", () => {
    const needsKey = ALL_CODES.filter((c) => presentError(new AppError(c, "x")).needsKey);
    expect(needsKey).toEqual(["NO_API_KEY", "BAD_API_KEY", "INSUFFICIENT_BALANCE"]);
  });

  it("透传 retryable", () => {
    expect(presentError(new AppError("NETWORK", "x", { retryable: true })).retryable).toBe(true);
    expect(presentError(new AppError("BAD_API_KEY", "x")).retryable).toBe(false);
  });

  it("非 AppError 走 fallback，文档屏可按场景覆盖兜底", () => {
    expect(presentError(new Error("boom")).key).toBe("err.unknown");
    expect(presentError("boom").key).toBe("err.unknown");
    expect(presentError(new Error("boom"), "doc.errUnknown").key).toBe("doc.errUnknown");
    expect(presentError(null, "doc.errUnknown")).toMatchObject({ key: "doc.errUnknown", needsKey: false });
  });

  it("文档错误不引导设置 Key", () => {
    expect(presentError(new AppError("DOC_NO_TEXT", "x"))).toMatchObject({
      key: "doc.errNoText",
      needsKey: false,
    });
  });
});

describe("errorText", () => {
  it("按语言返回对应文案且中英文都不为空", () => {
    for (const code of ALL_CODES) {
      const zh = errorText("zh", new AppError(code, "x"));
      const en = errorText("en", new AppError(code, "x"));
      expect(zh.length).toBeGreaterThan(0);
      expect(en.length).toBeGreaterThan(0);
      expect(zh).not.toBe(en);
    }
  });

  it("fallback 生效", () => {
    expect(errorText("zh", new Error("x"), "doc.errUnknown")).toBe("文件解析失败，请重试或跳过本步。");
  });
});

describe("probeFailText", () => {
  it("探测失败码按 code 走双语 i18n，不直接露出原始中文 message", () => {
    const codes = ["NO_KEY", "INVALID_KEY", "NO_BALANCE", "RATE_LIMITED", "HTTP", "NETWORK"];
    for (const code of codes) {
      const zh = probeFailText("zh", code, "原始信息");
      const en = probeFailText("en", code, "原始信息");
      expect(zh).not.toBe("原始信息");
      expect(en).not.toBe("原始信息");
      expect(zh).not.toBe(en);
    }
  });

  it("未知/缺失 code 回退到 fallback", () => {
    expect(probeFailText("zh", undefined, "超时")).toBe("超时");
    expect(probeFailText("en", "SOMETHING_ELSE", "raw")).toBe("raw");
    expect(probeFailText("zh", "WAT")).toBe("");
  });
});

describe("toAppError", () => {
  it("AppError 原样返回，普通 Error 归为 UNKNOWN 并保留 cause", () => {
    const orig = new AppError("TIMEOUT", "t", { retryable: true });
    expect(toAppError(orig)).toBe(orig);
    const wrapped = toAppError(new Error("boom"));
    expect(wrapped.code).toBe("UNKNOWN");
    expect(wrapped.message).toBe("boom");
  });
});
