"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toAppError } from "@/lib/errors";
import { t, type I18nKey, type Lang } from "@/lib/i18n";
import { DOC_ACCEPT, analyzeDoc, formatDocAnalysisForReport, parseDocFile, previewText } from "@/lib/doc";
import type { DocAnalysis, DocExtract, DocRecord } from "@/lib/types";

interface DocumentStepProps {
  lang: Lang;
  voc: string;
  /** 已加入本次流程的内部资料（存在则回显，支持返回后再进入） */
  savedDoc: DocRecord | null;
  apiKeyConfigured: boolean;
  onOpenSettings: () => void;
  onSaveDoc: (doc: DocRecord | null) => void;
  onNext: () => void;
  onBack: () => void;
}

type Busy = null | "parsing" | "analyzing";

function parseErrKey(e: unknown): I18nKey {
  const err = toAppError(e);
  switch (err.code) {
    case "DOC_TOO_LARGE":
      return "doc.errTooLarge";
    case "DOC_UNSUPPORTED":
      return "doc.errUnsupported";
    case "DOC_NO_TEXT":
      return "doc.errNoText";
    case "DOC_EMPTY":
      return "doc.errEmpty";
    case "DOC_PARSE_FAILED":
      return "doc.errParse";
    case "BAD_API_KEY":
      return "err.badKey";
    case "NO_API_KEY":
      return "err.noKey";
    case "INSUFFICIENT_BALANCE":
      return "err.balance";
    case "RATE_LIMITED":
      return "err.rate";
    case "TIMEOUT":
      return "err.timeout";
    case "NETWORK":
      return "err.network";
    default:
      return "doc.errUnknown";
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ListBlock({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-3">
      <div className="text-[12px] font-medium text-slate-500">{title}</div>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] leading-6 text-slate-700">
        {items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
    </div>
  );
}

function AnalysisView({ lang, analysis }: { lang: Lang; analysis: DocAnalysis }) {
  return (
    <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">✓ {t(lang, "doc.parsed")}</span>
        {analysis.degraded && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">{t(lang, "doc.degraded")}</span>}
      </div>
      {analysis.summary && (
        <div className="mt-3">
          <div className="text-[12px] font-medium text-slate-500">{t(lang, "doc.summary")}</div>
          <p className="mt-1 text-[13px] leading-7 text-slate-800">{analysis.summary}</p>
        </div>
      )}
      <ListBlock title={t(lang, "doc.xItems")} items={analysis.xItems} />
      <ListBlock title={t(lang, "doc.yItems")} items={analysis.yItems} />
      <ListBlock title={t(lang, "doc.insights")} items={analysis.insights} />
    </div>
  );
}

/**
 * 屏 3：内部资料导入（FR-04，可选，Gate 3b）。
 *
 * - 全浏览器解析（PDF via pdfjs-dist / docx via mammoth / txt·md 编码回退），文件不上传。
 * - 解析成功后可让 AI 按 VOC 提取 X / Y / 洞察；未配 Key 或 AI 失败时降级为原文摘录，不阻塞流程。
 * - single-flight（busyRef + runIdRef）+ AbortController：卸载立即断开分析请求。
 * - 产出只是「用户提供的证据」（SearchOutcome.doc），不写成专利记录。
 */
export default function DocumentStep({
  lang,
  voc,
  savedDoc,
  apiKeyConfigured,
  onOpenSettings,
  onSaveDoc,
  onNext,
  onBack,
}: DocumentStepProps) {
  const [file, setFile] = useState<File | null>(null);
  const [extracted, setExtracted] = useState<DocExtract | null>(null);
  const [analysis, setAnalysis] = useState<DocAnalysis | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<I18nKey | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(
    () => () => {
      runIdRef.current++;
      abortRef.current?.abort();
      busyRef.current = false;
    },
    [],
  );

  function clearFileState() {
    runIdRef.current++;
    abortRef.current?.abort();
    busyRef.current = false;
    setBusy(null);
    setFile(null);
    setExtracted(null);
    setAnalysis(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function handleReset() {
    clearFileState();
    if (savedDoc) onSaveDoc(null);
  }

  async function handleFile(f: File) {
    if (busyRef.current) return;
    const runId = ++runIdRef.current;
    abortRef.current?.abort();
    busyRef.current = true;
    setBusy("parsing");
    setFile(f);
    setExtracted(null);
    setAnalysis(null);
    setError(null);
    if (savedDoc) onSaveDoc(null);
    try {
      const ex = await parseDocFile(f);
      if (runIdRef.current !== runId) return;
      setExtracted(ex);
    } catch (e) {
      if (runIdRef.current !== runId) return;
      console.error("[doc] parse failed:", e);
      setError(parseErrKey(e));
    } finally {
      if (runIdRef.current === runId) {
        busyRef.current = false;
        setBusy(null);
      }
    }
  }

  async function handleAnalyze() {
    if (!extracted || busyRef.current || !apiKeyConfigured) return;
    const runId = ++runIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    busyRef.current = true;
    setBusy("analyzing");
    setError(null);
    try {
      const result = await analyzeDoc({ text: extracted.text, docName: extracted.name, voc, lang }, { signal: controller.signal });
      if (runIdRef.current !== runId) return;
      setAnalysis(result);
      onSaveDoc({ name: extracted.name, analysis: formatDocAnalysisForReport(result, lang) });
    } catch (e) {
      if (runIdRef.current !== runId) return;
      if (toAppError(e).code !== "ABORTED") {
        console.error("[doc] analyze failed:", e);
        setError(parseErrKey(e));
      }
    } finally {
      if (runIdRef.current === runId) {
        busyRef.current = false;
        setBusy(null);
      }
    }
  }

  /** 不调 AI：把原文前 600 字符作为摘录证据加入流程（降级路径）。 */
  function handleUseRaw() {
    if (!extracted) return;
    const degraded: DocAnalysis = {
      docName: extracted.name,
      summary: previewText(extracted.text, 600),
      xItems: [],
      yItems: [],
      insights: [],
      degraded: true,
    };
    setAnalysis(degraded);
    onSaveDoc({ name: extracted.name, analysis: formatDocAnalysisForReport(degraded, lang) });
  }

  const confirmed = Boolean(savedDoc);
  const showSaved = confirmed && !file && !analysis;
  const parsing = busy === "parsing";
  const analyzing = busy === "analyzing";

  return (
    <div className="mx-auto max-w-4xl">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">{t(lang, "doc.title")}</h1>
        <p className="mt-2 text-sm leading-7 text-slate-600">{t(lang, "doc.subtitle")}</p>
        <p className="mt-1.5 text-xs text-slate-500">{t(lang, "doc.privacy")}</p>
      </header>

      {!apiKeyConfigured && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <span>{t(lang, "doc.needKey")}</span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-medium text-amber-900 transition hover:bg-amber-100"
          >
            {t(lang, "doc.setKey")}
          </button>
        </div>
      )}

      {showSaved && savedDoc ? (
        <section className="mt-5 rounded-2xl border border-teal-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-medium text-teal-800">✓ {t(lang, "doc.saved")}</span>
            <span className="max-w-[60%] truncate font-mono text-[12px] text-slate-500">{savedDoc.name}</span>
          </div>
          <div className="markdown-body mt-3">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{savedDoc.analysis}</ReactMarkdown>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="mt-4 inline-flex h-9 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800"
          >
            {t(lang, "doc.changeFile")}
          </button>
        </section>
      ) : (
        <>
          {/* 文件选择 / 拖拽区 */}
          <div
            role="button"
            tabIndex={0}
            aria-label={t(lang, "doc.dropHint")}
            onClick={() => {
              if (busy === null) inputRef.current?.click();
            }}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && busy === null) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
            className={`mt-5 cursor-pointer rounded-2xl border-2 border-dashed px-5 py-8 text-center transition ${
              dragOver ? "border-teal-500 bg-teal-50" : "border-slate-300 bg-white hover:border-teal-300"
            } ${file ? "text-left" : ""}`}
          >
            <input
              ref={inputRef}
              type="file"
              accept={DOC_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
            {file ? (
              <div className="flex items-center gap-3">
                <span aria-hidden className="text-xl">
                  📄
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-slate-900">{file.name}</div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {formatSize(file.size)}
                    {extracted && (
                      <>
                        {" · "}
                        {extracted.kind.toUpperCase()}
                        {extracted.pages !== undefined && ` · ${extracted.pages} ${t(lang, "doc.pages")}`}
                        {" · "}
                        {extracted.chars} {t(lang, "doc.chars")}
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleReset();
                  }}
                  disabled={parsing}
                  title={t(lang, "doc.remove")}
                  aria-label={t(lang, "doc.remove")}
                  className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-500 transition hover:border-rose-300 hover:text-rose-700 disabled:opacity-40"
                >
                  ✕
                </button>
              </div>
            ) : (
              <div>
                <div className="text-sm font-medium text-slate-700">📎 {t(lang, "doc.dropHint")}</div>
                <div className="mt-1.5 text-xs text-slate-500">{t(lang, "doc.dropFormats")}</div>
              </div>
            )}
          </div>

          {parsing && <p className="mt-3 text-[13px] text-teal-800">{t(lang, "doc.parsing")}</p>}
          {analyzing && <p className="mt-3 text-[13px] text-teal-800">{t(lang, "doc.analyzing")}</p>}

          {extracted?.truncated && (
            <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-5 text-amber-900">
              {t(lang, "doc.truncated")}
            </p>
          )}

          {error && (
            <div role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800">
              {t(lang, error)}
            </div>
          )}

          {/* 解析成功 → 分析入口 */}
          {extracted && !analysis && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleAnalyze()}
                disabled={!apiKeyConfigured || busy !== null}
                title={!apiKeyConfigured ? t(lang, "doc.needKey") : undefined}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"
              >
                {analyzing ? t(lang, "doc.analyzing") : t(lang, "doc.analyze")}
              </button>
              {!apiKeyConfigured && (
                <button
                  type="button"
                  onClick={handleUseRaw}
                  disabled={busy !== null}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800 disabled:opacity-50"
                >
                  {t(lang, "doc.useRaw")}
                </button>
              )}
              <details className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12px] text-slate-600">
                <summary className="cursor-pointer select-none">{t(lang, "doc.prevTitle")}</summary>
                <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-slate-600">
                  {previewText(extracted.text, 600)}
                </pre>
              </details>
            </div>
          )}

          {analysis && <AnalysisView lang={lang} analysis={analysis} />}

          {analysis && extracted && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleReset}
                disabled={busy !== null}
                className="inline-flex h-9 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800 disabled:opacity-50"
              >
                {t(lang, "doc.changeFile")}
              </button>
              <button
                type="button"
                onClick={() => void handleAnalyze()}
                disabled={!apiKeyConfigured || busy !== null}
                className="inline-flex h-9 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {analyzing ? t(lang, "doc.analyzing") : t(lang, "doc.reanalyze")}
              </button>
            </div>
          )}
        </>
      )}

      {/* 底部导航 */}
      <div className="mt-6 flex flex-col gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={onBack}
          disabled={busy !== null}
          className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800 disabled:opacity-50"
        >
          {t(lang, "doc.back")}
        </button>
        {confirmed ? (
          <button
            type="button"
            onClick={onNext}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 sm:ml-auto"
          >
            {t(lang, "doc.next")}
          </button>
        ) : (
          <button
            type="button"
            onClick={onNext}
            disabled={busy !== null}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800 disabled:opacity-50 sm:ml-auto"
          >
            {t(lang, "doc.skip")}
          </button>
        )}
      </div>
    </div>
  );
}
