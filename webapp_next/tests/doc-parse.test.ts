import { describe, expect, it } from "vitest";
import {
  MAX_DOC_BYTES,
  decodeText,
  detectDocKind,
  normalizeText,
  parseDocFile,
  previewText,
  truncateText,
} from "@/lib/doc/parse";
import { AppError } from "@/lib/errors";

function txt(content: string | Uint8Array, name = "note.txt"): File {
  return new File([content as BlobPart], name);
}

async function expectCode(p: Promise<unknown>, code: string): Promise<void> {
  try {
    await p;
    throw new Error("should have thrown");
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
  }
}

describe("FR-04 文档解析（lib/doc/parse）", () => {
  it("detectDocKind：按扩展名识别 pdf / docx / txt / md，旧版 .doc 不支持", () => {
    expect(detectDocKind("report.PDF")).toBe("pdf");
    expect(detectDocKind("实验记录.docx")).toBe("docx");
    expect(detectDocKind("notes.txt")).toBe("txt");
    expect(detectDocKind("README.md")).toBe("md");
    expect(detectDocKind("a.markdown")).toBe("md");
    expect(detectDocKind("legacy.doc")).toBeNull();
    expect(detectDocKind("photo.png")).toBeNull();
    expect(detectDocKind("noext")).toBeNull();
  });

  it("normalizeText：统一换行、去 NUL、压缩空白与空行", () => {
    expect(normalizeText("A  B\r\nC\r\n\r\n\r\n\r\nD ")).toBe("A B\nC\n\nD");
    expect(normalizeText("x\u0000y \t\nz")).toBe("xy\nz");
    expect(normalizeText("   \n\n  ")).toBe("");
  });

  it("truncateText：未超限不截断；超限优先切在换行处并标记 truncated", () => {
    expect(truncateText("abc", 10)).toEqual({ text: "abc", truncated: false });

    const text = `${"a".repeat(100)}\n${"b".repeat(100)}`;
    const r = truncateText(text, 150);
    expect(r.truncated).toBe(true);
    expect(r.text).toBe("a".repeat(100));

    const noNewline = "c".repeat(200);
    const r2 = truncateText(noNewline, 150);
    expect(r2.truncated).toBe(true);
    expect(r2.text).toHaveLength(150);
  });

  it("decodeText：UTF-8 正常；GB18030 字节在 UTF-8 出现替换字符时回退", () => {
    const utf8 = new TextEncoder().encode("可降解压敏胶带");
    expect(decodeText(utf8.buffer as ArrayBuffer)).toBe("可降解压敏胶带");

    // “压敏胶” 的 GBK 编码：D1 B9 C3 F4 BD BA
    const gbk = new Uint8Array([0xd1, 0xb9, 0xc3, 0xf4, 0xbd, 0xba]);
    expect(decodeText(gbk.buffer as ArrayBuffer)).toBe("压敏胶");
  });

  it("parseDocFile：txt 正常解析并返回 kind/name/size/chars", async () => {
    const r = await parseDocFile(txt("第一段\r\n\r\n\r\n第二段", "实验记录.txt"));
    expect(r.kind).toBe("txt");
    expect(r.name).toBe("实验记录.txt");
    expect(r.text).toBe("第一段\n\n第二段");
    expect(r.chars).toBe("第一段\n\n第二段".length);
    expect(r.truncated).toBe(false);
  });

  it("parseDocFile：超过 40,000 字符会截断，chars 保留原文长度", async () => {
    const long = "line\n".repeat(12000); // 60,000 字符
    const r = await parseDocFile(txt(long, "big.md"));
    expect(r.kind).toBe("md");
    expect(r.truncated).toBe(true);
    expect(r.chars).toBeGreaterThan(59_000);
    expect(r.text.length).toBeLessThanOrEqual(40_000);
    expect(r.text.length).toBeGreaterThan(39_000);
  });

  it("parseDocFile：不支持的格式 / 超过 10MB / 空文件 分别抛对应 AppError", async () => {
    await expectCode(parseDocFile(txt("anything", "legacy.doc")), "DOC_UNSUPPORTED");

    const huge = new File([new Uint8Array(MAX_DOC_BYTES + 1)], "huge.pdf");
    await expectCode(parseDocFile(huge), "DOC_TOO_LARGE");

    await expectCode(parseDocFile(new File([], "empty.txt")), "DOC_EMPTY");
  });

  it("previewText：只取前 n 字符作预览", () => {
    expect(previewText("abcdef", 3)).toBe("abc…");
    expect(previewText("ab", 3)).toBe("ab");
  });
});
