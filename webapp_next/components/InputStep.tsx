"use client";

import { useEffect, useRef, useState } from "react";
import { AppError, toAppError } from "@/lib/errors";
import { t, type I18nKey, type Lang } from "@/lib/i18n";
import { searchLocalCache } from "@/lib/patents";
import { SAMPLE_VOCS } from "@/lib/samples";
import { searchWorkflow } from "@/lib/search";
import type { ClarifyQuestion, SearchOutcome, SearchStrategy, VocAnswer } from "@/lib/types";
import { clarifyVoc, enrichVoc, strategies } from "@/lib/voc";

interface InputStepProps {
  lang: Lang;
  initialVoc: string;
  apiKeyConfigured: boolean;
  onOpenSettings: () => void;
  onDone: (outcome: SearchOutcome) => void;
}

type Phase = "edit" | "clarify" | "review";
type Busy = null | "clarify" | "compose";

interface UiError {
  key: I18nKey;
  needsKey: boolean;
}

function describeError(e: unknown): UiError {
  const err = toAppError(e);
  if (err instanceof AppError) {
    switch (err.code) {
      case "BAD_API_KEY":
        return { key: "err.badKey", needsKey: true };
      case "NO_API_KEY":
        return { key: "err.noKey", needsKey: true };
      case "INSUFFICIENT_BALANCE":
        return { key: "err.balance", needsKey: true };
      case "RATE_LIMITED":
        return { key: "err.rate", needsKey: false };
      case "TIMEOUT":
        return { key: "err.timeout", needsKey: false };
      case "NETWORK":
        return { key: "err.network", needsKey: false };
    }
  }
  return { key: "err.unknown", needsKey: false };
}

function short(text: string, n: number): string {
  return text.length > n ? `${text.slice(0, n)}…` : text;
}

/**
 * 屏 1：输入 VOC → AI 澄清（Gate 2）→ 合成 CTQ + 搜索角度 → 检索本地真值库。
 *
 * - 单飞（busyRef）+ AbortController；卸载时 abort，杜绝 StrictMode 双挂载产生两条并发 LLM 流。
 * - 未配置 Key / 调用失败降级：仍可只走本地真值库（真专利永远本地读取，AI 不生成专利）。
 */
export default function InputStep({ lang, initialVoc, apiKeyConfigured, onOpenSettings, onDone }: InputStepProps) {
  const [phase, setPhase] = useState<Phase>("edit");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<UiError | null>(null);

  const [voc, setVoc] = useState(initialVoc);
  const [analysis, setAnalysis] = useState("");
  const [questions, setQuestions] = useState<ClarifyQuestion[]>([]);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});

  const [ctq, setCtq] = useState("");
  const [changes, setChanges] = useState<string[]>([]);
  const [angleList, setAngleList] = useState<SearchStrategy[]>([]);
  const [degraded, setDegraded] = useState(false);

  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  function begin(kind: Exclude<Busy, null>): AbortController | null {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(kind);
    setError(null);
    abortRef.current?.abort();
    const c = new AbortController();
    abortRef.current = c;
    return c;
  }

  function end() {
    busyRef.current = false;
    setBusy(null);
  }

  function effectiveAnswer(q: ClarifyQuestion): string {
    const picked = choice[q.id] ?? "";
    if (picked === "__custom__") {
      const text = (custom[q.id] ?? "").trim();
      return text ? `（自定义）${text}` : "";
    }
    return picked;
  }

  function collectAnswers(): VocAnswer[] {
    return questions
      .map((q) => ({ id: q.id, question: q.question, answer: effectiveAnswer(q) }))
      .filter((a) => a.answer.length > 0);
  }

  /** 屏 1 → 屏 2：本地真值库检索 + 相关度排序 + 默认勾选（同步，无网络）。 */
  function proceed(vocText: string, ctqText: string, changesList: string[], list: SearchStrategy[]) {
    const bundle = searchWorkflow(vocText, ctqText, list);
    onDone({
      voc: vocText,
      ctq: ctqText,
      changes: changesList,
      strategies: list,
      ...bundle,
    });
  }

  /** 调 AI 合成 CTQ（有答案时）+ 搜索角度；失败已由 lib/voc 降级为原文/空角度。 */
  async function compose(c: AbortController, vocText: string, answers: VocAnswer[]) {
    let ctqText = vocText;
    let changesList: string[] = [];
    let deg = false;

    if (answers.length > 0) {
      const enriched = await enrichVoc({ voc: vocText, answers }, { signal: c.signal });
      if (c.signal.aborted) return;
      ctqText = enriched.enriched_voc;
      changesList = enriched.changes;
      deg = deg || Boolean(enriched.degraded);
    }

    const st = await strategies({ voc: vocText, ctq: ctqText }, { signal: c.signal });
    if (c.signal.aborted) return;
    deg = deg || Boolean(st.degraded);

    setCtq(ctqText);
    setChanges(changesList);
    setAngleList(st.strategies);
    setDegraded(deg);
    setPhase("review");
  }

  async function handleClarify() {
    const vocText = voc.trim();
    if (!vocText) {
      setError({ key: "in.errEmpty", needsKey: false });
      return;
    }
    if (!apiKeyConfigured) {
      proceed(vocText, vocText, [], []);
      return;
    }
    const c = begin("clarify");
    if (!c) return;
    try {
      const r = await clarifyVoc({ voc: vocText }, { signal: c.signal });
      if (c.signal.aborted) return;
      if (r.questions.length === 0) {
        setDegraded(Boolean(r.degraded));
        await compose(c, vocText, []);
        return;
      }
      setAnalysis(r.analysis);
      setQuestions(r.questions);
      setChoice({});
      setCustom({});
      setPhase("clarify");
    } catch (e) {
      if (c.signal.aborted) return;
      setError(describeError(e));
    } finally {
      end();
    }
  }

  async function handleSubmitAnswers() {
    const vocText = voc.trim();
    const c = begin("compose");
    if (!c) return;
    try {
      await compose(c, vocText, collectAnswers());
    } catch (e) {
      if (c.signal.aborted) return;
      setError(describeError(e));
    } finally {
      end();
    }
  }

  function handleSkipClarify() {
    const vocText = voc.trim();
    if (!vocText) {
      setError({ key: "in.errEmpty", needsKey: false });
      return;
    }
    proceed(vocText, vocText, [], []);
  }

  function handleBackToEdit() {
    abortRef.current?.abort();
    busyRef.current = false;
    setBusy(null);
    setError(null);
    if (phase === "review") {
      setCtq("");
      setChanges([]);
      setAngleList([]);
      setDegraded(false);
    }
    setPhase("edit");
  }

  return (
    <div className="mx-auto max-w-3xl">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">{t(lang, "in.title")}</h1>
        <p className="mt-2 text-sm leading-7 text-slate-600">{t(lang, "in.subtitle")}</p>
      </header>

      {!apiKeyConfigured && phase !== "review" && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <span>{t(lang, "in.needKey")}</span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-medium text-amber-900 transition hover:bg-amber-100"
          >
            {t(lang, "in.setKey")}
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-800">
          <span>{t(lang, error.key)}</span>
          {error.needsKey && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-medium text-rose-800 transition hover:bg-rose-100"
            >
              {t(lang, "in.setKey")}
            </button>
          )}
        </div>
      )}

      {/* ------------------------------ 阶段 1：编辑 VOC ------------------------------ */}
      {phase === "edit" && (
        <section className="mt-6 space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <label htmlFor="voc-input" className="mb-2 block text-[13px] font-medium text-slate-700">
              VOC
            </label>
            <textarea
              id="voc-input"
              value={voc}
              onChange={(e) => setVoc(e.target.value)}
              rows={6}
              placeholder={t(lang, "in.placeholder")}
              className="w-full resize-y rounded-xl border border-slate-300 bg-white p-4 text-sm leading-7 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
            />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleClarify}
                disabled={busy !== null}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy === "clarify" ? t(lang, "in.clarifying") : t(lang, "in.clarify")}
              </button>
              <button
                type="button"
                onClick={handleSkipClarify}
                disabled={busy !== null}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t(lang, "in.skip")}
              </button>
            </div>
          </div>

          <div>
            <div className="mb-2 text-[13px] font-medium text-slate-700">{t(lang, "in.samples")}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {SAMPLE_VOCS.map((s) => {
                const covered = searchLocalCache(s).matched_topic !== null;
                return (
                  <button
                    key={s}
                    type="button"
                    title={s}
                    onClick={() => setVoc(s)}
                    className="group rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-teal-300 hover:bg-teal-50/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[13px] leading-6 text-slate-700 group-hover:text-slate-900">{short(s, 44)}</span>
                      {covered && (
                        <span className="shrink-0 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-medium text-teal-700">
                          {t(lang, "in.covered")}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ------------------------------ 阶段 2：澄清提问（Gate 2） ------------------------------ */}
      {phase === "clarify" && (
        <section className="mt-6 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">{t(lang, "in.clarifyTitle")}</h2>
            <p className="mt-1 text-[13px] leading-6 text-slate-600">{t(lang, "in.clarifyHint")}</p>
            {analysis && (
              <p className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-[13px] leading-6 text-slate-600">{analysis}</p>
            )}

            <div className="mt-5 space-y-5">
              {questions.map((q) => (
                <fieldset key={q.id} className="rounded-xl border border-slate-200 p-4">
                  <legend className="px-1 text-sm font-medium text-slate-800">{q.question}</legend>
                  <div className="mt-2 space-y-2">
                    {q.options.map((opt) => {
                      const picked = choice[q.id] === opt;
                      return (
                        <label
                          key={opt}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-[13px] leading-6 transition ${
                            picked
                              ? "border-teal-500 bg-teal-50/70 text-teal-900"
                              : "border-slate-200 bg-white text-slate-700 hover:border-teal-200"
                          }`}
                        >
                          <input
                            type="radio"
                            name={q.id}
                            checked={picked}
                            onChange={() => setChoice((prev) => ({ ...prev, [q.id]: opt }))}
                            className="mt-1 accent-teal-700"
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                    {q.allow_custom && (
                      <div
                        className={`rounded-lg border px-3 py-2 transition ${
                          choice[q.id] === "__custom__"
                            ? "border-teal-500 bg-teal-50/70"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-medium text-slate-700">
                          <input
                            type="radio"
                            name={q.id}
                            checked={choice[q.id] === "__custom__"}
                            onChange={() => setChoice((prev) => ({ ...prev, [q.id]: "__custom__" }))}
                            className="accent-teal-700"
                          />
                          {t(lang, "in.custom")}
                        </label>
                        <input
                          type="text"
                          value={custom[q.id] ?? ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            setCustom((prev) => ({ ...prev, [q.id]: v }));
                            setChoice((prev) => ({ ...prev, [q.id]: "__custom__" }));
                          }}
                          placeholder={t(lang, "in.customPlaceholder")}
                          className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                        />
                      </div>
                    )}
                  </div>
                </fieldset>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSubmitAnswers}
                disabled={busy !== null}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy === "compose" ? t(lang, "in.composing") : t(lang, "in.submitAnswers")}
              </button>
              <button
                type="button"
                onClick={handleSkipClarify}
                disabled={busy !== null}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t(lang, "in.skipAnswers")}
              </button>
              <button
                type="button"
                onClick={handleBackToEdit}
                disabled={busy !== null}
                className="ml-auto px-2 text-[13px] text-slate-500 transition hover:text-teal-800 disabled:opacity-50"
              >
                {t(lang, "in.edit")}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ------------------------------ 阶段 3：确认 CTQ 与角度 ------------------------------ */}
      {phase === "review" && (
        <section className="mt-6 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">{t(lang, "in.reviewTitle")}</h2>
            <p className="mt-1 text-[13px] leading-6 text-slate-600">{t(lang, "in.reviewHint")}</p>

            {degraded && (
              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900">
                {t(lang, "in.degraded")}
              </p>
            )}

            <div className="mt-4">
              <div className="text-[13px] font-medium text-slate-700">
                {ctq && ctq !== voc ? t(lang, "in.ctq") : t(lang, "in.vocOnly")}
              </div>
              <div className="mt-1.5 whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 text-[13px] leading-7 text-slate-800">
                {ctq || voc}
              </div>
              {changes.length > 0 && (
                <div className="mt-2.5">
                  <div className="text-xs font-medium text-slate-500">{t(lang, "in.changes")}</div>
                  <ul className="mt-1 list-inside list-disc space-y-0.5 text-[13px] leading-6 text-slate-600">
                    {changes.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="mt-5">
              <div className="text-[13px] font-medium text-slate-700">{t(lang, "in.strategies")}</div>
              {angleList.length === 0 ? (
                <p className="mt-1.5 text-[13px] text-slate-500">{t(lang, "in.noStrategies")}</p>
              ) : (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {angleList.map((s, i) => (
                    <div key={`${s.query}-${i}`} className="rounded-xl border border-slate-200 bg-white p-3">
                      <div className="text-[13px] font-medium text-slate-800">
                        {i + 1}. {s.angle}
                      </div>
                      <code className="mt-1 block break-words rounded-md bg-slate-50 px-2 py-1 font-mono text-[12px] text-teal-800">
                        {s.query}
                      </code>
                      {s.rationale && <div className="mt-1 text-xs leading-5 text-slate-500">{s.rationale}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => proceed(voc.trim(), ctq || voc.trim(), changes, angleList)}
                disabled={busy !== null}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t(lang, "in.search")}
              </button>
              <button
                type="button"
                onClick={handleBackToEdit}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800"
              >
                {t(lang, "in.edit")}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
