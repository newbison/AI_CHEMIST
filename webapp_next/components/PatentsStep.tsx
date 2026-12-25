"use client";

import { useMemo, useState } from "react";
import { t, type Lang } from "@/lib/i18n";
import { getStoreSummary } from "@/lib/patents";
import type { ScoredPatent, SearchOutcome } from "@/lib/types";

interface PatentsStepProps {
  lang: Lang;
  outcome: SearchOutcome;
  onSelectedChange: (ids: string[]) => void;
  onPickTopic: (topic: string) => void;
  onBack: () => void;
  onNext: () => void;
}

/**
 * 屏 2：确认真实专利证据（Gate 4a）。
 * 只展示本地真值库返回的专利（来源徽标 + 可点外链 + 相关度），支持勾选 / 排序。
 */
export default function PatentsStep({ lang, outcome, onSelectedChange, onPickTopic, onBack, onNext }: PatentsStepProps) {
  const { voc, ctq, strategies, result, ranked, selected } = outcome;
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const [showAngles, setShowAngles] = useState(false);
  const summary = useMemo(() => getStoreSummary(), []);

  const top8 = ranked.slice(0, 8).map((p) => p.patent_number);
  const isTop8Selected = top8.length > 0 && selected.length === top8.length && top8.every((n) => selectedSet.has(n));
  const isAllSelected = ranked.length > 0 && selected.length === ranked.length;

  function toggle(num: string) {
    if (selectedSet.has(num)) onSelectedChange(selected.filter((n) => n !== num));
    else onSelectedChange([...selected, num]);
  }

  const summaryText = ctq && ctq !== voc ? ctq : voc;

  return (
    <div className="mx-auto max-w-4xl">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">{t(lang, "pt.title")}</h1>
        <p className="mt-2 text-sm leading-7 text-slate-600">{t(lang, "pt.subtitle")}</p>
      </header>

      <div className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-[13px] leading-6 text-slate-600">
        <span className="mr-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
          {t(lang, "pt.voc")}
        </span>
        <span className="whitespace-pre-wrap">{summaryText.length > 220 ? `${summaryText.slice(0, 220)}…` : summaryText}</span>
      </div>

      {/* 空态：真值库未覆盖该主题（不编造、不凑数） */}
      {ranked.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-6">
          <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden />
            {t(lang, "pt.emptyTitle")}
          </div>
          <p className="mt-2 text-[13px] leading-7 text-slate-600">{t(lang, "pt.emptyDesc")}</p>

          <div className="mt-4 text-xs font-medium text-slate-500">{t(lang, "pt.covered")}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {summary.topics.map((tp) => (
              <button
                key={tp.topic}
                type="button"
                onClick={() => onPickTopic(tp.topic)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[13px] text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
              >
                {tp.topic} · {tp.count} {t(lang, "pt.entries")}
              </button>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onNext}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800"
            >
              {t(lang, "pt.docOnly")}
            </button>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800"
            >
              {t(lang, "pt.back")}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <span className="text-slate-500">
              {t(lang, "pt.topic")}: <span className="font-medium text-teal-800">{result.matched_topic}</span>
            </span>
            <span className="text-slate-500">
              {ranked.length} {t(lang, "pt.entries")}
            </span>
          </div>

          {strategies.length > 0 && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => setShowAngles((v) => !v)}
                aria-expanded={showAngles}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-[13px] font-medium text-slate-700 transition hover:text-teal-800"
              >
                <span>{t(lang, "pt.strategies")}</span>
                <span className="text-slate-400">{showAngles ? "−" : "+"}</span>
              </button>
              {showAngles && (
                <div className="grid gap-2 border-t border-slate-100 p-3 sm:grid-cols-2">
                  {strategies.map((s, i) => (
                    <div key={`${s.query}-${i}`} className="rounded-lg bg-slate-50 px-3 py-2">
                      <div className="text-[12px] font-medium text-slate-700">
                        {i + 1}. {s.angle}
                      </div>
                      <code className="mt-0.5 block break-words font-mono text-[11px] text-teal-800">{s.query}</code>
                      {s.rationale && <div className="mt-0.5 text-[11px] leading-5 text-slate-500">{s.rationale}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 工具栏 */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectedChange(top8)}
              disabled={isTop8Selected}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t(lang, "pt.top8")}
            </button>
            <button
              type="button"
              onClick={() => onSelectedChange(ranked.map((p) => p.patent_number))}
              disabled={isAllSelected}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t(lang, "pt.all")}
            </button>
            <button
              type="button"
              onClick={() => onSelectedChange([])}
              disabled={selected.length === 0}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-rose-300 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t(lang, "pt.clear")}
            </button>
            <span className="ml-auto text-[13px] text-slate-600">
              {t(lang, "pt.selected")} <strong className="text-slate-900">{selected.length}</strong> / {ranked.length}{" "}
              {t(lang, "pt.entries")}
            </span>
          </div>

          {/* 专利卡片列表 */}
          <ul className="mt-3 space-y-3">
            {ranked.map((p) => (
              <PatentCard
                key={p.patent_number}
                lang={lang}
                p={p}
                checked={selectedSet.has(p.patent_number)}
                onToggle={() => toggle(p.patent_number)}
              />
            ))}
          </ul>

          {/* 底部动作 */}
          <div className="mt-6 flex flex-col gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800"
            >
              {t(lang, "pt.back")}
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={selected.length === 0}
              title={selected.length === 0 ? t(lang, "pt.nextNeed") : undefined}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none sm:ml-auto"
            >
              {t(lang, "pt.next")}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-right text-xs text-slate-400">
            <span>{selected.length === 0 ? t(lang, "pt.nextNeed") : t(lang, "pt.nextHint")}</span>
            {selected.length === 0 && (
              <button
                type="button"
                onClick={onNext}
                className="font-medium text-teal-700 underline-offset-2 hover:underline"
              >
                {t(lang, "pt.docOnly")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function PatentCard({
  lang,
  p,
  checked,
  onToggle,
}: {
  lang: Lang;
  p: ScoredPatent;
  checked: boolean;
  onToggle: () => void;
}) {
  const hot = p.score >= 35;
  const breakdown = Object.entries(p.breakdown)
    .map(([k, v]) => `${k}: ${v}`)
    .join(" · ");

  return (
    <li
      className={`rounded-2xl border bg-white p-4 shadow-sm transition ${
        checked ? "border-teal-400 ring-1 ring-teal-500/20" : "border-slate-200 hover:border-teal-200"
      }`}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          aria-label={p.patent_number}
          className="mt-1 h-4 w-4 shrink-0 accent-teal-700"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onToggle} className="font-mono text-[13px] font-semibold text-teal-800 hover:underline">
              {p.patent_number}
            </button>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              ✓ {t(lang, "pt.verified")}
            </span>
            <span
              title={breakdown}
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                hot ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-600"
              }`}
            >
              {t(lang, "pt.score")} {p.score}/50
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{p.country}</span>
            {p.publication_date && <span className="text-[11px] text-slate-400">{p.publication_date}</span>}
          </div>

          <div className="mt-1.5 text-[15px] font-medium leading-6 text-slate-900">{p.title}</div>
          <div className="mt-0.5 text-xs text-slate-500">{p.assignee || t(lang, "pt.noAssignee")}</div>
          {p.snippet && <p className="mt-2 text-[13px] leading-6 text-slate-600">{p.snippet}</p>}

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <a
              href={p.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-teal-700 underline-offset-2 hover:underline"
            >
              {t(lang, "pt.link")}
            </a>
            <span className="text-slate-400">
              {t(lang, "pt.retrieved")} {p.retrieved_date || "—"}
            </span>
            {p.verify_note && <span className="text-slate-400">{p.verify_note}</span>}
          </div>
        </div>
      </div>
    </li>
  );
}
