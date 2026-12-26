"use client";

import type { Lang } from "@/lib/i18n";
import { t } from "@/lib/i18n";

interface HeaderProps {
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  onOpenSettings: () => void;
  llmConfigured: boolean;
}

export default function Header({ lang, onLangChange, onOpenSettings, llmConfigured }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-700 to-emerald-500 text-white shadow-sm">
            <FlaskIcon className="h-5 w-5" />
          </div>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-tight text-slate-900">AI Chemist</div>
            <div className="text-[11px] text-slate-500">{t(lang, "brand.tagline")}</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="flex items-center rounded-full border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium"
            role="group"
            aria-label={t(lang, "nav.language")}
          >
            {(["zh", "en"] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => onLangChange(l)}
                aria-pressed={lang === l}
                className={`rounded-full px-2.5 py-1 transition ${
                  lang === l ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {l === "zh" ? "中文" : "EN"}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition hover:border-teal-300 hover:text-teal-800"
          >
            <KeyIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t(lang, "nav.apiKey")}</span>
            <span
              className={`h-2 w-2 rounded-full ${llmConfigured ? "bg-emerald-500" : "bg-amber-400"}`}
              aria-hidden
            />
          </button>
        </div>
      </div>
    </header>
  );
}

export function FlaskIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M9 3h6" />
      <path d="M10 3v5.2L4.8 17.6A3 3 0 0 0 7.4 22h9.2a3 3 0 0 0 2.6-4.4L14 8.2V3" />
      <path d="M7.5 15h9" />
    </svg>
  );
}

export function KeyIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="M10.8 12.2 21 2" />
      <path d="m16.5 6.5 3 3" />
      <path d="m14 9 2 2" />
    </svg>
  );
}
