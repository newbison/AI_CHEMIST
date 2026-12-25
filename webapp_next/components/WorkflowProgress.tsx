"use client";

import { t, type I18nKey, type Lang } from "@/lib/i18n";

interface WorkflowProgressProps {
  lang: Lang;
  current: 1 | 2 | 3 | 4;
  /** 被跳过的可选步骤（例如报告屏跳过"内部资料"）：显示为虚线 + "可选" 而不是完成 */
  skipped?: readonly number[];
  onHome: () => void;
}

const STEPS: readonly { n: 1 | 2 | 3 | 4; label: I18nKey; later?: boolean }[] = [
  { n: 1, label: "wf.progress1" },
  { n: 2, label: "wf.progress2" },
  { n: 3, label: "wf.progress3", later: true },
  { n: 4, label: "wf.progress4" },
];

/** 4 屏主流程的顶部进度条（屏 3 内部资料为 Phase 3 可选步骤；屏 4 报告已可用）。 */
export default function WorkflowProgress({ lang, current, skipped, onHome }: WorkflowProgressProps) {
  const skippedSet = new Set(skipped ?? []);
  return (
    <div className="flex flex-col gap-3 pb-6 pt-8 sm:flex-row sm:items-center sm:justify-between">
      <button
        type="button"
        onClick={onHome}
        className="self-start rounded-lg px-1 py-1 text-[13px] font-medium text-slate-500 transition hover:text-teal-800"
      >
        {t(lang, "wf.home")}
      </button>

      <nav aria-label="workflow progress" className="flex flex-wrap items-center gap-1.5 text-xs">
        {STEPS.map((s, i) => {
          const active = s.n === current;
          const isSkipped = skippedSet.has(s.n) && !active;
          const done = s.n < current && !isSkipped;
          return (
            <span key={s.n} className="inline-flex items-center gap-1.5">
              {i > 0 && <span className="text-slate-300" aria-hidden>›</span>}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
                  active
                    ? "border-teal-600 bg-teal-700 text-white"
                    : isSkipped
                      ? "border-dashed border-slate-300 bg-white text-slate-400"
                      : done
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-white text-slate-400"
                }`}
                aria-current={active ? "step" : undefined}
              >
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold ${
                    active
                      ? "bg-white/20 text-white"
                      : isSkipped
                        ? "bg-slate-100 text-slate-400"
                        : done
                          ? "bg-emerald-500 text-white"
                          : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {isSkipped ? "–" : done ? "✓" : s.n}
                </span>
                {t(lang, s.label)}
                {isSkipped ? (
                  <span className="hidden rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-400 sm:inline">
                    {t(lang, "wf.skipped")}
                  </span>
                ) : (
                  s.later && (
                    <span className="hidden rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-400 sm:inline">
                      {t(lang, "wf.later")}
                    </span>
                  )
                )}
              </span>
            </span>
          );
        })}
      </nav>
    </div>
  );
}
