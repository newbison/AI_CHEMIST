"use client";

import { useEffect, useState, type FormEvent } from "react";
import { t, type Lang } from "@/lib/i18n";
import { searchLocalCache } from "@/lib/patents";
import type { SearchResult } from "@/lib/types";

const CHIPS: readonly ("demo.chip1" | "demo.chip2" | "demo.chip3")[] = ["demo.chip1", "demo.chip2", "demo.chip3"];

export default function SearchDemo({ lang }: { lang: Lang }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);

  // 支持分享链接直接带查询：?q=可降解压敏胶带
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q && q.trim()) {
      setQuery(q);
      setResult(searchLocalCache(q));
    }
  }, []);

  function run(q: string) {
    setQuery(q);
    setResult(searchLocalCache(q));
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    run(query);
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">{t(lang, "demo.title")}</h2>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
          {t(lang, "demo.subtitle")}
        </span>
      </div>
      <p className="mt-1.5 max-w-3xl text-[13px] leading-6 text-slate-600">{t(lang, "demo.desc")}</p>

      <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(lang, "demo.placeholder")}
          aria-label={t(lang, "demo.placeholder")}
          className="h-11 flex-1 rounded-xl border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
        />
        <button
          type="submit"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 active:bg-teal-900"
        >
          <SearchIcon className="h-4 w-4" />
          {t(lang, "demo.btn")}
        </button>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>{t(lang, "demo.try")}</span>
        {CHIPS.map((key) => {
          const text = t(lang, key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => run(text)}
              className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
            >
              {text}
            </button>
          );
        })}
      </div>

      {result && <Results lang={lang} result={result} />}
    </div>
  );
}

function Results({ lang, result }: { lang: Lang; result: SearchResult }) {
  if (!result.matched_topic) {
    return (
      <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden />
          {t(lang, "demo.miss")}
          <span className="font-mono text-xs text-slate-400">{t(lang, "demo.noMatchTag")}</span>
        </div>
        <p className="mt-1.5 text-[13px] leading-6 text-slate-500">{t(lang, "demo.missHint")}</p>
      </div>
    );
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-teal-50/70 px-4 py-2.5">
        <div className="flex items-center gap-2 text-[13px] text-teal-900">
          <span className="h-1.5 w-1.5 rounded-full bg-teal-500" aria-hidden />
          <span className="font-medium">{t(lang, "demo.hit")}</span>
          <span className="text-teal-800">{result.matched_topic}</span>
        </div>
        <span className="text-xs text-teal-800">
          {result.total} {t(lang, "demo.count")}
        </span>
      </div>

      <ul className="mt-3 space-y-3">
        {result.patents.map((p) => (
          <li key={p.patent_number} className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-teal-200 hover:shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[13px] font-semibold text-teal-800">{p.patent_number}</span>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                ✓ {t(lang, "demo.verified")}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{p.country}</span>
              {p.publication_date && (
                <span className="text-[11px] text-slate-400">{p.publication_date}</span>
              )}
            </div>
            <div className="mt-1.5 text-[15px] font-medium leading-6 text-slate-900">{p.title}</div>
            <div className="mt-0.5 text-xs text-slate-500">{p.assignee || t(lang, "demo.noAssignee")}</div>
            {p.snippet && <p className="mt-2 text-[13px] leading-6 text-slate-600">{p.snippet}</p>}
            <div className="mt-2 flex items-center gap-3 text-xs">
              <a
                href={p.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-teal-700 underline-offset-2 hover:underline"
              >
                {t(lang, "demo.link")}
              </a>
              <span className="text-slate-400">
                {t(lang, "demo.retrieved")} {p.retrieved_date || "—"}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  );
}
