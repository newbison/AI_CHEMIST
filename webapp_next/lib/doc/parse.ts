/**
 * FR-04 文档导入 —— 浏览器内解析（PDF / Word .docx / TXT / Markdown）。
 *
 * 约定：
 * - 文件**不上传任何服务器**：PDF 用 pdfjs-dist、docx 用 mammoth、纯文本用 TextDecoder（UTF-8 失败回退 GB18030）。
 * - 原文件 ≤ 10MB；提取文本 ≤ 40,000 字符（超出截断并在 UI 提示）。
 * - 失败一律抛 AppError（DOC_UNSUPPORTED / DOC_TOO_LARGE / DOC_EMPTY / DOC_NO_TEXT / DOC_PARSE_FAILED），
 *   由 UI 映射为可读文案；解析失败不阻塞主流程（屏 3 可跳过）。
 * - 产出是「用户提供的证据」，不会写入专利库，也不经过 assertRealPatent。
 */
import { AppError } from "../errors";
import type { DocExtract, DocKind } from "../types";

export const MAX_DOC_BYTES = 10 * 1024 * 1024;
export const MAX_DOC_CHARS = 40_000;
export const DOC_ACCEPT = ".pdf,.docx,.txt,.md,.markdown";

const KIND_BY_EXT: Readonly<Record<string, DocKind>> = {
  pdf: "pdf",
  docx: "docx",
  txt: "txt",
  md: "md",
  markdown: "md",
};

/** 由文件名（扩展名）判定文档类型；不支持的类型返回 null。 */
export function detectDocKind(fileName: string): DocKind | null {
  const ext = (fileName ?? "").toLowerCase().split(".").pop() ?? "";
  return KIND_BY_EXT[ext] ?? null;
}

/** 统一换行、去 NUL / 行尾空白、压缩多余空行（各格式共用的文本归一化）。 */
export function normalizeText(raw: string): string {
  return (raw ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * 截断到 max 字符（优先切在换行处，保留可读段落）。
 * 返回截断后的文本与是否发生了截断。
 */
export function truncateText(text: string, max = MAX_DOC_CHARS): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  const head = text.slice(0, max);
  const cut = head.lastIndexOf("\n");
  const body = cut > max * 0.6 ? head.slice(0, cut) : head;
  return { text: body.trimEnd(), truncated: true };
}

function badCount(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 0xfffd) n++;
  return n;
}

/** 纯文本解码：BOM 优先；UTF-8 出现替换字符时回退 GB18030（中文 Windows 常见）。 */
export function decodeText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  const bad = badCount(utf8);
  if (bad > 0) {
    try {
      const gb = new TextDecoder("gb18030").decode(bytes);
      if (badCount(gb) < bad) return gb;
    } catch {
      /* 运行环境不支持 gb18030：保留 UTF-8 结果 */
    }
  }
  return utf8;
}

/* --------------------------------- PDF ---------------------------------- */

async function extractPdf(data: ArrayBuffer): Promise<{ text: string; pages: number }> {
  // legacy 构建自带 polyfill（Iterator helpers / Promise.withResolvers 等），兼容较早的 Chrome / Edge / Safari
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof window !== "undefined") {
    // worker 由 scripts/copy-pdf-worker.mjs 复制到 public/（同源，满足 CSP default-src 'self'）
    pdfjs.GlobalWorkerOptions.workerSrc = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/pdf.worker.min.mjs`;
  }

  let doc: Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]> | null = null;
  const task = pdfjs.getDocument({ data, useWorkerFetch: false, verbosity: 0 });
  try {
    doc = await task.promise;
    const pages: string[] = [];
    let chars = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let pageText = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        pageText += item.str;
        if (item.hasEOL) pageText += "\n";
      }
      const cleaned = normalizeText(pageText);
      if (cleaned) {
        pages.push(cleaned);
        chars += cleaned.length;
      }
      // 达到字符上限后停止解析后续页面（仅统计已读部分，页数仍为全文档页数）
      if (chars > MAX_DOC_CHARS) break;
    }
    if (pages.length === 0) {
      throw new AppError("DOC_NO_TEXT", "PDF 未检测到文字层（可能是扫描件或纯图片页）", { retryable: false });
    }
    return { text: pages.join("\n\n"), pages: doc.numPages };
  } catch (e) {
    if (e instanceof AppError) throw e;
    const name = (e as { name?: string } | null)?.name ?? "";
    if (name === "PasswordException") {
      throw new AppError("DOC_PARSE_FAILED", "PDF 已加密，无法解析（请先解密或另存为无密码的 PDF）", { cause: e });
    }
    throw new AppError("DOC_PARSE_FAILED", "PDF 解析失败：文件可能已损坏或不是有效的 PDF", { cause: e });
  } finally {
    try {
      await task.destroy();
    } catch {
      /* ignore */
    }
  }
}

/* --------------------------------- DOCX --------------------------------- */

interface MammothLike {
  extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value?: string }>;
}

async function extractDocx(data: ArrayBuffer): Promise<string> {
  try {
    const mod: unknown = await import("mammoth");
    const mammoth = (((mod as { default?: unknown }).default ?? mod) as MammothLike);
    const result = await mammoth.extractRawText({ arrayBuffer: data });
    return result?.value ?? "";
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError("DOC_PARSE_FAILED", "Word 文件解析失败：文件可能已损坏或不是 .docx", { cause: e });
  }
}

/* ------------------------------ parseDocFile ----------------------------- */

/**
 * 解析用户选择的文件（纯本地，不发网络请求）。
 * 返回的 text 已归一化并截断到 ≤ 40,000 字符；chars 为截断前原文字符数。
 */
export async function parseDocFile(file: File, opts: { maxChars?: number } = {}): Promise<DocExtract> {
  const maxChars = opts.maxChars ?? MAX_DOC_CHARS;
  const name = file.name || "document";

  const kind = detectDocKind(name);
  if (!kind) {
    throw new AppError("DOC_UNSUPPORTED", "仅支持 PDF、Word (.docx)、TXT、Markdown 文件", { retryable: false });
  }
  if (file.size > MAX_DOC_BYTES) {
    throw new AppError("DOC_TOO_LARGE", "文件超过 10MB 限制", { retryable: false });
  }
  if (file.size === 0) {
    throw new AppError("DOC_EMPTY", "文件内容为空", { retryable: false });
  }

  let raw: string;
  let pages: number | undefined;

  if (kind === "pdf") {
    const { text, pages: total } = await extractPdf(await file.arrayBuffer());
    raw = text;
    pages = total;
  } else if (kind === "docx") {
    raw = await extractDocx(await file.arrayBuffer());
  } else {
    raw = decodeText(await file.arrayBuffer());
  }

  const normalized = normalizeText(raw);
  if (!normalized) {
    throw new AppError("DOC_EMPTY", kind === "pdf" ? "PDF 未提取到文本" : "文件内容为空", { retryable: false });
  }

  const { text, truncated } = truncateText(normalized, maxChars);
  return {
    kind,
    name,
    size: file.size,
    text,
    chars: normalized.length,
    ...(pages !== undefined ? { pages } : {}),
    truncated,
  };
}

/** 供 UI 预览用：取前 n 个字符（不改变已提取的 text）。 */
export function previewText(text: string, n = 600): string {
  return text.length > n ? `${text.slice(0, n)}…` : text;
}
