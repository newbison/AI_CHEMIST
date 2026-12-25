"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { downloadBlob, exportFileName } from "@/lib/download";
import { AppError } from "@/lib/errors";
import { addHistoryEntry } from "@/lib/history";
import { t, type I18nKey, type Lang } from "@/lib/i18n";
import { currentMarkdown, generateReport } from "@/lib/report/generate";
import {
  REPORT_GROUP_COUNT,
  extractReportTitle,
  getGroup,
  isGroupComplete,
  presentSectionNumbers,
  splitReportIntoGroups,
} from "@/lib/report/sections";
import { verifyCitations } from "@/lib/report/verify";
import type { SearchOutcome } from "@/lib/types";

type GroupState = "pending" | "streaming" | "done" | "incomplete" | "error" | "stopped";
type Status = "idle" | "generating" | "done" | "error" | "stopped";
type ExportKind = "docx" | "pptx" | "md";

const GROUP_LABEL_KEYS: readonly I18nKey[] = ["rp.g1", "rp.g2", "rp.g3", "rp.g4"];
const GROUP_STATE_KEYS: Record<GroupState, I18nKey> = {
  pending: "rp.statePending",
  streaming: "rp.stateStreaming",
  done: "rp.stateDone",
  incomplete: "rp.stateIncomplete",
  error: "rp.stateFailed",
  stopped: "rp.stateStopped",
};

function errorKey(e: AppError): I18nKey {
  switch (e.code) {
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
      return "err.unknown";
  }
}

function partLabel(lang: Lang, n: number): string {
  return lang === "zh" ? `第 ${n} 段` : `Part ${n}`;
}

function emptyGroups(): string[] {
  return Array.from({ length: REPORT_GROUP_COUNT }, () => "");
}

/** 从完整报告推某段缺失章节（历史恢复用）。 */
function incompleteFromMarkdown(markdown: string): { index: number; missing: number[] }[] {
  const present = new Set(presentSectionNumbers(markdown));
  const out: { index: number; missing: number[] }[] = [];
  for (let i = 1; i <= REPORT_GROUP_COUNT; i++) {
    const missing = getGroup(i).sections.filter((n) => !present.has(n));
    if (missing.length > 0) out.push({ index: i, missing });
  }
  return out;
}

/** 从完整报告推 4 段状态（历史恢复用）。 */
function statesFromMarkdown(markdown: string): GroupState[] {
  const incompleteSet = new Set(incompleteFromMarkdown(markdown).map((x) => x.index));
  return Array.from({ length: REPORT_GROUP_COUNT }, (_, i) => (incompleteSet.has(i + 1) ? "incomplete" : "done"));
}

function stateClass(state: GroupState): string {
  switch (state) {
    case "done":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "streaming":
      return "border-teal-400 bg-teal-50 text-teal-900 ring-1 ring-teal-500/20";
    case "incomplete":
      return "border-amber-300 bg-amber-50 text-amber-900";
    case "error":
      return "border-rose-300 bg-rose-50 text-rose-900";
    case "stopped":
      return "border-slate-300 bg-slate-100 text-slate-700";
    default:
      return "border-slate-200 bg-white text-slate-500";
  }
}

interface ReportStepProps {
  lang: Lang;
  outcome: SearchOutcome;
  apiKeyConfigured: boolean;
  onOpenSettings: () => void;
  onBack: () => void;
  /** 报告内容变化（重新生成 / 失败清空）时通知父级，保持 restoredReport 与当前内容一致。 */
  onReportChange?: (restored: { id: string; markdown: string } | null) => void;
  /** 历史记录写入后通知父级刷新列表。 */
  onHistoryChange?: () => void;
}

/**
 * 屏 4：18 节报告（FR-05 / FR-06）。
 *
 * - 自动开始：4 段顺序流式，逐段回调更新；某段失败只重试该段（前文保留）。
 * - 停止：AbortController 立即断开 fetch，已生成内容保留。
 * - single-flight：卸载 abort + runId 守卫，StrictMode 双挂载只保留一条流。
 * - 引用校验：报告中出现的专利号必须 ⊆ 已勾选专利，否则顶部标红。
 * - 内部资料：屏 3 产出的分析（outcome.doc）注入报告 prompt；无勾选专利时也可仅凭资料生成（FR-03）。
 * - 导出：Word / PPT / MD 全部在浏览器端生成（动态 import，按需加载）。
 * - FR-08：生成成功后自动写入历史（最近 10 份）；从历史恢复时直接展示保存的报告全文，不自动重新生成。
 */
export default function ReportStep({
  lang,
  outcome,
  apiKeyConfigured,
  onOpenSettings,
  onBack,
  onReportChange,
  onHistoryChange,
}: ReportStepProps) {
  const selectedPatents = useMemo(
    () => outcome.ranked.filter((p) => outcome.selected.includes(p.patent_number)),
    [outcome.ranked, outcome.selected],
  );
  const hasDoc = Boolean(outcome.doc?.analysis?.trim());
  const docAnalysis = hasDoc ? (outcome.doc?.analysis ?? null) : null;
  const hasEvidence = selectedPatents.length > 0 || hasDoc;
  // FR-03：勾选专利即证据；未勾选任何专利时，至少要有「文档导入」证据才允许生成。
  const canGenerate = hasEvidence && apiKeyConfigured;

  // FR-08：从历史恢复的初始报告（仅首次挂载读取）
  const restoredInit = outcome.restoredReport ?? null;
  const [restoredMarkdown, setRestoredMarkdown] = useState<string | null>(restoredInit?.markdown ?? null);
  const restoredIdRef = useRef<string | null>(restoredInit?.id ?? null);
  const restoredRef = useRef(Boolean(restoredInit));
  const [savedToHistory, setSavedToHistory] = useState(false);

  const [groups, setGroups] = useState<string[]>(emptyGroups);
  const groupsRef = useRef<string[]>(restoredInit ? splitReportIntoGroups(restoredInit.markdown) : emptyGroups());
  const [states, setStates] = useState<GroupState[]>(() =>
    restoredInit ? statesFromMarkdown(restoredInit.markdown) : Array<GroupState>(REPORT_GROUP_COUNT).fill("pending"),
  );
  const [status, setStatus] = useState<Status>(restoredInit ? "done" : "idle");
  const [error, setError] = useState<AppError | null>(null);
  const [failedGroup, setFailedGroup] = useState(0);
  const [continuingGroup, setContinuingGroup] = useState(0);
  const [incomplete, setIncomplete] = useState<{ index: number; missing: number[] }[]>(() =>
    restoredInit ? incompleteFromMarkdown(restoredInit.markdown) : [],
  );
  const [elapsedMs, setElapsedMs] = useState(0);
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [exportError, setExportError] = useState<I18nKey | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);

  const inputForRun = useCallback(
    () => ({
      voc:
        outcome.ctq && outcome.ctq !== outcome.voc
          ? `${outcome.ctq}\n\n客户原始 VOC：${outcome.voc}`
          : outcome.voc,
      patents: selectedPatents,
      docAnalysis,
      lang,
    }),
    [outcome.ctq, outcome.voc, selectedPatents, docAnalysis, lang],
  );

  /** 发起/重试生成：startGroup 为 1 表示整份重新生成，>1 表示只重跑该段及之后。 */
  const run = useCallback(
    async (startGroup: number) => {
      if (selectedPatents.length === 0 && !hasDoc) return;
      const prior = groupsRef.current.slice(0, startGroup - 1);

      // 离开历史恢复视图：之后的展示以本次生成的段为准
      restoredRef.current = false;
      if (restoredMarkdown) {
        setRestoredMarkdown(null);
        onReportChange?.(null);
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const runId = ++runIdRef.current;
      const startedAt = Date.now();

      // 重置本轮状态：保留 startGroup 之前的段，之后的清空
      const base = Array.from({ length: REPORT_GROUP_COUNT }, (_, i) => (i < startGroup - 1 ? groupsRef.current[i] ?? "" : ""));
      groupsRef.current = base;
      setGroups(base);
      setStates(
        base.map((g, i) =>
          i < startGroup - 1 ? (isGroupComplete(g, i + 1) ? "done" : "incomplete") : "pending",
        ),
      );
      setStatus("generating");
      setError(null);
      setFailedGroup(0);
      setContinuingGroup(0);
      setIncomplete([]);
      setElapsedMs(0);
      setExportError(null);
      setSavedToHistory(false);

      const stillCurrent = () => runIdRef.current === runId;

      const result = await generateReport(inputForRun(), {
        signal: controller.signal,
        startGroup,
        priorGroups: prior,
        onGroupStart: (index) => {
          if (!stillCurrent()) return;
          setStates((prev) => prev.map((s, i) => (i === index - 1 ? "streaming" : s)));
        },
        onDelta: (index, text) => {
          if (!stillCurrent()) return;
          groupsRef.current = groupsRef.current.map((g, i) => (i === index - 1 ? g + text : g));
          setGroups([...groupsRef.current]);
          setContinuingGroup((c) => (c === index ? 0 : c));
        },
        onGroupEnd: (index, _text, complete, missing) => {
          if (!stillCurrent()) return;
          setContinuingGroup((c) => (c === index ? 0 : c));
          setStates((prev) => prev.map((s, i) => (i === index - 1 ? (complete ? "done" : "incomplete") : s)));
          if (!complete) {
            setIncomplete((prev) => [...prev.filter((x) => x.index !== index), { index, missing }]);
          }
        },
        onRetry: (info) => {
          if (!stillCurrent()) return;
          setContinuingGroup(info.index);
        },
      });

      if (!stillCurrent()) return;
      setElapsedMs(Date.now() - startedAt);

      if (result.ok) {
        groupsRef.current = result.groups;
        setGroups([...result.groups]);
        setIncomplete(result.incomplete);
        setStates(
          result.groups.map((g, i) => (isGroupComplete(g, i + 1) ? "done" : "incomplete")),
        );
        setStatus("done");

        // FR-08：生成成功自动写入历史（最近 10 份，仅当前浏览器）
        const saved = addHistoryEntry({
          id: restoredIdRef.current ?? undefined,
          voc: outcome.voc,
          ctq: outcome.ctq,
          selected: selectedPatents.map((p) => p.patent_number),
          report: result.markdown,
          doc: outcome.doc ?? null,
        });
        if (saved) restoredIdRef.current = saved.id;
        setSavedToHistory(Boolean(saved));
        onReportChange?.({ id: saved?.id ?? restoredIdRef.current ?? "", markdown: result.markdown });
        onHistoryChange?.();
      } else {
        setFailedGroup(result.failedGroup);
        setError(result.error);
        if (result.error.code === "ABORTED") {
          setStatus("stopped");
          setStates((prev) => prev.map((s, i) => (i === result.failedGroup - 1 && s === "streaming" ? "stopped" : s)));
        } else {
          setStatus("error");
          setStates((prev) => prev.map((s, i) => (i === result.failedGroup - 1 ? "error" : s)));
        }
      }
    },
    [inputForRun, selectedPatents, hasDoc, outcome.voc, outcome.ctq, outcome.doc, restoredMarkdown, onReportChange, onHistoryChange],
  );

  // 自动开始：挂载 / 配好 Key 后（cleanup abort；StrictMode 第二次挂载会重新发起）
  // 历史恢复视图不自动重新生成（用户可手动点"重新生成"）。
  useEffect(() => {
    if (!canGenerate || restoredRef.current) return;
    void run(1);
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canGenerate]);

  const markdown = useMemo(() => restoredMarkdown ?? currentMarkdown(groups), [restoredMarkdown, groups]);
  const verify = useMemo(
    () => (markdown.trim() ? verifyCitations(markdown, selectedPatents) : null),
    [markdown, selectedPatents],
  );
  const generatedSections = useMemo(() => presentSectionNumbers(markdown), [markdown]);

  function stop() {
    abortRef.current?.abort();
  }

  async function handleExport(kind: ExportKind) {
    if (!markdown.trim() || exporting) return;
    setExporting(kind);
    setExportError(null);
    try {
      const now = new Date();
      const title = extractReportTitle(markdown, lang === "zh" ? "R&D 智能报告" : "R&D Intelligence Report");
      if (kind === "md") {
        const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
        downloadBlob(blob, exportFileName("md", now));
      } else if (kind === "docx") {
        const { exportDocxBlob } = await import("@/lib/export/docx");
        const blob = await exportDocxBlob(markdown, {
          title,
          subtitle: "R&D Portfolio Intelligence Report",
          date: now,
        });
        downloadBlob(blob, exportFileName("docx", now));
      } else {
        const { exportPptxBlob } = await import("@/lib/export/pptx");
        const blob = await exportPptxBlob(markdown, {
          title,
          subtitle: "R&D Portfolio Intelligence Report",
          date: now.toISOString().slice(0, 10),
          tocTitle: lang === "zh" ? "目录 · CONTENTS" : "CONTENTS",
        });
        downloadBlob(blob, exportFileName("pptx", now));
      }
    } catch (e) {
      setExportError("rp.exportFail");
      console.error("[export]", e);
    } finally {
      setExporting(null);
    }
  }

  /* --------------------- 空态：既未选专利，也没有内部资料（且无历史报告） --------------------- */
  if (selectedPatents.length === 0 && !hasDoc && !restoredMarkdown) {
    return (
      <div className="mx-auto max-w-4xl">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">{t(lang, "rp.title")}</h1>
          <p className="mt-2 text-sm leading-7 text-slate-600">{t(lang, "rp.subtitle")}</p>
        </header>
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-6">
          <p className="text-sm leading-7 text-slate-600">{t(lang, "rp.noSelection")}</p>
          <button
            type="button"
            onClick={onBack}
            className="mt-4 inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800"
          >
            {t(lang, "rp.back")}
          </button>
        </div>
      </div>
    );
  }

  const generating = status === "generating";
  const hasMarkdown = markdown.trim().length > 0;
  const canExport = status === "done" && hasMarkdown;

  return (
    <div className="mx-auto max-w-4xl">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">{t(lang, "rp.title")}</h1>
        <p className="mt-2 text-sm leading-7 text-slate-600">{t(lang, "rp.subtitle")}</p>
      </header>

      {!apiKeyConfigured && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <span>{t(lang, "rp.needKey")}</span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-medium text-amber-900 transition hover:bg-amber-100"
          >
            {t(lang, "rp.setKey")}
          </button>
        </div>
      )}

      {/* 概要 */}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-600">
        {selectedPatents.length > 0 ? (
          <span className="rounded-full bg-teal-50 px-2.5 py-0.5 font-medium text-teal-800">
            {t(lang, "rp.basedOn")} {selectedPatents.length} {t(lang, "rp.patents")}
          </span>
        ) : hasDoc ? (
          <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-900">{t(lang, "rp.basedOnDoc")}</span>
        ) : null}
        {hasDoc && (
          <span
            title={outcome.doc?.name}
            className="max-w-[260px] truncate rounded-full bg-indigo-50 px-2.5 py-0.5 font-medium text-indigo-800"
          >
            📄 {t(lang, "rp.docChip")}
          </span>
        )}
        <span className="font-mono text-[12px] text-slate-500">
          {generatedSections.length} / 18
        </span>
        {generating && <span className="text-teal-800">{t(lang, "rp.generating")}</span>}
        {status === "done" && restoredMarkdown && (
          <span className="text-teal-800">↺ {t(lang, "rp.restored")}</span>
        )}
        {status === "done" && !restoredMarkdown && (
          <span className="text-emerald-700">
            ✓ {t(lang, "rp.done")} · {t(lang, "rp.elapsed")} {(elapsedMs / 1000).toFixed(1)}s
          </span>
        )}
        {status === "done" && savedToHistory && (
          <span className="text-[12px] text-slate-400">{t(lang, "rp.savedHistory")}</span>
        )}
        {status === "stopped" && <span className="text-slate-500">{t(lang, "rp.stopped")}</span>}
      </div>

      {/* 4 段进度 */}
      <ol className="mt-3 grid gap-2 sm:grid-cols-2">
        {states.map((st, i) => (
          <li
            key={i}
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px] transition ${stateClass(st)}`}
          >
            <span className="leading-5">{t(lang, GROUP_LABEL_KEYS[i])}</span>
            <span className="shrink-0 rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-medium">
              {t(lang, GROUP_STATE_KEYS[st])}
            </span>
          </li>
        ))}
      </ol>

      {continuingGroup > 0 && generating && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          {partLabel(lang, continuingGroup)} · {t(lang, "rp.continuing")}
        </div>
      )}

      {/* 生成失败：已生成内容保留，可只重试失败段 */}
      {status === "error" && error && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800"
        >
          <span>
            {t(lang, errorKey(error))}
            {failedGroup > 0 && <span className="ml-1 text-rose-600">· {partLabel(lang, failedGroup)}</span>}
          </span>
          <span className="flex flex-wrap gap-2">
            {failedGroup > 0 && (
              <button
                type="button"
                onClick={() => void run(failedGroup)}
                className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-medium text-rose-800 transition hover:bg-rose-100"
              >
                {t(lang, "rp.retryGroup")}
              </button>
            )}
            <button
              type="button"
              onClick={() => void run(1)}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-medium text-rose-800 transition hover:bg-rose-100"
            >
              {t(lang, "rp.regenerate")}
            </button>
          </span>
        </div>
      )}

      {status === "stopped" && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-700">
          <span>{t(lang, "rp.stopped")}</span>
          <button
            type="button"
            onClick={() => void run(incomplete.length > 0 ? incomplete[0].index : 1)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800"
          >
            {t(lang, "rp.regenerate")}
          </button>
        </div>
      )}

      {status === "done" && incomplete.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <span>
            {t(lang, "rp.incomplete")} · {t(lang, "rp.missingWarn")}{" "}
            {incomplete.map((x) => `§${x.missing.join(", §")}`).join("；")}
          </span>
          <span className="flex flex-wrap gap-2">
            {incomplete.map((x) => (
              <button
                key={x.index}
                type="button"
                onClick={() => void run(x.index)}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-medium text-amber-900 transition hover:bg-amber-100"
              >
                {partLabel(lang, x.index)} · {t(lang, "rp.retryGroup")}
              </button>
            ))}
          </span>
        </div>
      )}

      {/* 引用校验：未知专利号标红 */}
      {verify && !verify.ok && (
        <div role="alert" className="mt-4 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-[13px] text-rose-900">
          <div className="font-medium">{t(lang, "rp.verifyWarn")}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {verify.unknown.map((num) => (
              <code key={num} className="rounded bg-white px-1.5 py-0.5 font-mono text-[12px] text-rose-800 ring-1 ring-rose-200">
                {num}
              </code>
            ))}
          </div>
          <div className="mt-1.5 text-[12px] text-rose-700">{t(lang, "rp.verifyHint")}</div>
        </div>
      )}

      {/* 操作栏 */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {generating ? (
          <button
            type="button"
            onClick={stop}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-rose-300 hover:text-rose-700"
          >
            {t(lang, "rp.stop")}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void run(1)}
            disabled={!apiKeyConfigured || !hasEvidence}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t(lang, "rp.regenerate")}
          </button>
        )}

        {canExport && (
          <>
            <button
              type="button"
              onClick={() => void handleExport("docx")}
              disabled={exporting !== null}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-400 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {exporting === "docx" ? t(lang, "rp.exporting") : t(lang, "rp.downloadWord")}
            </button>
            <button
              type="button"
              onClick={() => void handleExport("pptx")}
              disabled={exporting !== null}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-400 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {exporting === "pptx" ? t(lang, "rp.exporting") : t(lang, "rp.downloadPpt")}
            </button>
            <button
              type="button"
              onClick={() => void handleExport("md")}
              disabled={exporting !== null}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-400 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {exporting === "md" ? t(lang, "rp.exporting") : t(lang, "rp.downloadMd")}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onBack}
          className="ml-auto inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800"
        >
          {t(lang, "rp.back")}
        </button>
      </div>

      {exportError && <p className="mt-2 text-xs text-rose-700">{t(lang, exportError)}</p>}

      {generating && !hasMarkdown && <p className="mt-3 text-xs text-slate-500">{t(lang, "rp.streamHint")}</p>}

      {/* 流式正文 */}
      {(hasMarkdown || generating) && (
        <article className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          {hasMarkdown ? (
            <div className="markdown-body">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
            </div>
          ) : (
            <p className="text-sm text-slate-400">{t(lang, "rp.waiting")}</p>
          )}
        </article>
      )}
    </div>
  );
}
