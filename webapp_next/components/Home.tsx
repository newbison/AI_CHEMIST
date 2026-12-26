"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import DocumentStep from "./DocumentStep";
import Footer from "./Footer";
import Header from "./Header";
import InputStep from "./InputStep";
import PatentsStep from "./PatentsStep";
import ReportStep from "./ReportStep";
import SearchDemo from "./SearchDemo";
import SettingsDialog from "./SettingsDialog";
import WorkflowProgress from "./WorkflowProgress";
import { t, type I18nKey, type Lang } from "@/lib/i18n";
import {
  clearHistory,
  formatHistoryTime,
  loadHistory,
  removeHistoryEntry,
  restoreOutcome,
  type HistoryEntry,
} from "@/lib/history";
import { getStoreSummary } from "@/lib/patents";
import { searchWorkflow } from "@/lib/search";
import { loadSettings, saveSettings, type Settings } from "@/lib/settings";
import type { DocRecord, SearchOutcome } from "@/lib/types";

type Screen = "home" | "input" | "patents" | "doc" | "report";

interface StepDef {
  n: string;
  title: I18nKey;
  desc: I18nKey;
  status: I18nKey;
  ready?: boolean;
}

const STEPS: readonly StepDef[] = [
  { n: "01", title: "steps.1.title", desc: "steps.1.desc", status: "steps.1.status", ready: true },
  { n: "02", title: "steps.2.title", desc: "steps.2.desc", status: "steps.2.status", ready: true },
  { n: "03", title: "steps.3.title", desc: "steps.3.desc", status: "steps.3.status", ready: true },
  { n: "04", title: "steps.4.title", desc: "steps.4.desc", status: "steps.4.status", ready: true },
];

export default function Home() {
  const [settings, setSettings] = useState<Settings>({ apiKey: "", rememberKey: true, lang: "zh" });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [screen, setScreen] = useState<Screen>("home");
  const [workflow, setWorkflow] = useState<SearchOutcome | null>(null);
  const [prefillVoc, setPrefillVoc] = useState("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const summary = useMemo(() => getStoreSummary(), []);

  useEffect(() => {
    const s = loadSettings();
    setSettings(s);
    setHistory(loadHistory());
    const params = new URLSearchParams(window.location.search);
    // 首次进入且未配置 Key 时自动弹出设置框（?skipSettings=1 可跳过，便于预览/截图）
    if (!s.apiKey.trim() && !params.has("skipSettings")) setDialogOpen(true);

    // 支持直达屏 1 / 屏 2：?screen=input&voc=... / ?screen=patents&voc=...
    const v = params.get("voc");
    if (v) setPrefillVoc(v);
    const sc = params.get("screen");
    if (sc === "input") setScreen("input");
    if (sc === "patents" || sc === "doc" || sc === "report") {
      const topic = v || "可降解压敏胶带";
      setWorkflow({ voc: topic, ctq: topic, changes: [], strategies: [], ...searchWorkflow(topic, topic, []) });
      setScreen(sc);
    }
  }, []);

  const lang: Lang = settings.lang;
  const llmConfigured = settings.apiKey.trim().length > 0;

  /** 同步 <html lang> 与页面标题 / 描述（单页应用内切换语言时让浏览器与 SEO 元信息跟随）。 */
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = t(lang, "meta.title");
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", t(lang, "meta.desc"));
  }, [lang]);

  const handleLang = useCallback((next: Lang) => {
    setSettings(saveSettings({ lang: next }));
    // 手动切换后清掉分享链接里的 ?lang=，否则刷新会被链接参数重新覆盖
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("lang")) {
        url.searchParams.delete("lang");
        window.history.replaceState(null, "", url.toString());
      }
    } catch {
      /* 忽略 history 异常 */
    }
  }, []);
  const handleSaveKey = useCallback(
    (apiKey: string, rememberKey: boolean) => setSettings(saveSettings({ apiKey, rememberKey })),
    [],
  );

  const handleDone = useCallback((outcome: SearchOutcome) => {
    setWorkflow(outcome);
    setScreen("patents");
  }, []);

  const refreshHistory = useCallback(() => setHistory(loadHistory()), []);

  const handleSelectedChange = useCallback((ids: string[]) => {
    // 改变了证据范围：不再展示历史报告，后续进入屏 4 重新生成
    setWorkflow((w) => (w ? { ...w, selected: ids, restoredReport: null } : w));
  }, []);

  /** 屏 2 → 屏 3（内部资料，可选）；屏 3 → 屏 4（报告，无论是否添加了资料）。 */
  const handleNext = useCallback(() => setScreen("doc"), []);
  const handleDocNext = useCallback(() => setScreen("report"), []);
  const handleDocChange = useCallback((doc: DocRecord | null) => {
    setWorkflow((w) => (w ? { ...w, doc, restoredReport: null } : w));
  }, []);

  /** 屏 4 内容变化时同步 restoredReport，保证返回再进入看到的是最新内容。 */
  const handleReportChange = useCallback((restored: { id: string; markdown: string } | null) => {
    setWorkflow((w) => (w ? { ...w, restoredReport: restored } : w));
  }, []);

  /** FR-08：从历史记录恢复整条工作流并直接打开报告。 */
  const handleResume = useCallback((entry: HistoryEntry) => {
    setWorkflow(restoreOutcome(entry));
    setScreen("report");
  }, []);

  const handleDeleteHistory = useCallback((id: string) => {
    setHistory(removeHistoryEntry(id));
    setConfirmClear(false);
  }, []);

  const handleClearHistory = useCallback(() => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    clearHistory();
    setHistory([]);
    setConfirmClear(false);
    setHistoryOpen(false);
  }, [confirmClear]);

  /** 屏 2 空态：点已核实主题 → 立即用该主题重新检索（主题名本身含强关键词）。 */
  const handlePickTopic = useCallback((topic: string) => {
    const bundle = searchWorkflow(topic, topic, []);
    setWorkflow({ voc: topic, ctq: topic, changes: [], strategies: [], ...bundle });
  }, []);

  const stats = [
    { value: String(summary.total), label: t(lang, "stats.patents"), hint: t(lang, "stats.patentsHint") },
    { value: String(summary.topics.length), label: t(lang, "stats.topics"), hint: t(lang, "stats.topicsHint") },
    { value: "OK", label: t(lang, "stats.verified"), hint: t(lang, "stats.verifiedHint") },
    {
      value: llmConfigured ? t(lang, "stats.llmOn") : t(lang, "stats.llmOff"),
      label: t(lang, "stats.llm"),
      hint: t(lang, "stats.llmHint"),
      small: true,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <Header lang={lang} onLangChange={handleLang} onOpenSettings={() => setDialogOpen(true)} llmConfigured={llmConfigured} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-16">
        {screen === "home" && (
          <>
            <section className="pb-10 pt-12 sm:pt-16">
              <span className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-800">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-500" aria-hidden />
                {t(lang, "hero.badge")}
              </span>
              <h1 className="mt-5 max-w-3xl text-3xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-[42px] sm:leading-[1.2]">
                {t(lang, "hero.title")}
              </h1>
              <p className="mt-4 max-w-2xl text-[15px] leading-7 text-slate-600">{t(lang, "hero.subtitle")}</p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setScreen("input")}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800 active:bg-teal-900"
                >
                  {t(lang, "wf.cta")}
                  <span aria-hidden>→</span>
                </button>
                <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-800">
                  {t(lang, "wf.phase")}
                </span>
              </div>
            </section>

            {history.length > 0 && (
              <section className="mb-10 rounded-2xl border border-teal-200 bg-teal-50/70 p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-teal-800">
                      <span className="rounded-full bg-white px-2 py-0.5 ring-1 ring-teal-200">{t(lang, "hist.continue")}</span>
                      <span className="font-normal text-slate-500">{t(lang, "hist.hint")}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResume(history[0])}
                      title={history[0].voc}
                      className="mt-2 block max-w-2xl truncate text-left text-base font-semibold tracking-tight text-slate-900 hover:text-teal-800"
                    >
                      {history[0].voc}
                    </button>
                    <p className="mt-1 truncate text-xs text-slate-500">
                      {formatHistoryTime(history[0].savedAt)} · {history[0].selected.length} {t(lang, "hist.patents")}
                      {history[0].doc ? ` · 📄 ${history[0].doc.name}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleResume(history[0])}
                      className="inline-flex h-10 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-teal-800"
                    >
                      {t(lang, "hist.resume")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClear(false);
                        setHistoryOpen((o) => !o);
                      }}
                      className="inline-flex h-10 items-center justify-center rounded-xl border border-teal-300 bg-white px-4 text-sm font-medium text-teal-900 transition hover:bg-teal-50"
                    >
                      {historyOpen ? t(lang, "hist.hideAll") : `${t(lang, "hist.all")} (${history.length})`}
                    </button>
                  </div>
                </div>

                {historyOpen && (
                  <div className="mt-4 border-t border-teal-200 pt-3">
                    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-teal-100 bg-white">
                      {history.map((h) => (
                        <li key={h.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium text-slate-800" title={h.voc}>
                              {h.voc}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-slate-400">
                              {formatHistoryTime(h.savedAt)} · {h.selected.length} {t(lang, "hist.patents")}
                              {h.doc ? ` · 📄 ${h.doc.name}` : ""}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleResume(h)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:text-teal-800"
                          >
                            {t(lang, "hist.open")}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteHistory(h.id)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:border-rose-300 hover:text-rose-700"
                          >
                            {t(lang, "hist.delete")}
                          </button>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={handleClearHistory}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                          confirmClear
                            ? "bg-rose-600 text-white hover:bg-rose-700"
                            : "text-slate-500 hover:text-rose-700"
                        }`}
                      >
                        {confirmClear ? t(lang, "hist.clearConfirm") : t(lang, "hist.clear")}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {stats.map((s) => (
                <div key={s.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className={`font-semibold tracking-tight text-slate-900 ${s.small ? "text-lg" : "text-2xl"}`}>
                    {s.value}
                  </div>
                  <div className="mt-1 text-[13px] font-medium text-slate-700">{s.label}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{s.hint}</div>
                </div>
              ))}
            </section>

            <section className="mt-12">
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">{t(lang, "steps.title")}</h2>
              <p className="mt-1 text-sm text-slate-500">{t(lang, "steps.subtitle")}</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {STEPS.map((s) => (
                  <div key={s.n} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-slate-400">{s.n}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          s.ready ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {t(lang, s.status)}
                      </span>
                    </div>
                    <h3 className="mt-3 text-[15px] font-semibold text-slate-900">{t(lang, s.title)}</h3>
                    <p className="mt-1.5 text-[13px] leading-6 text-slate-600">{t(lang, s.desc)}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="mt-12">
              <SearchDemo lang={lang} />
            </section>
          </>
        )}

        {screen !== "home" && (
          <>
            <WorkflowProgress
              lang={lang}
              current={screen === "input" ? 1 : screen === "patents" ? 2 : screen === "doc" ? 3 : 4}
              skipped={screen === "report" && !workflow?.doc ? [3] : undefined}
              onHome={() => setScreen("home")}
            />

            {screen === "input" && (
              <InputStep
                lang={lang}
                initialVoc={workflow?.voc ?? prefillVoc}
                apiKeyConfigured={llmConfigured}
                onOpenSettings={() => setDialogOpen(true)}
                onDone={handleDone}
              />
            )}

            {screen === "patents" && workflow && (
              <PatentsStep
                lang={lang}
                outcome={workflow}
                onSelectedChange={handleSelectedChange}
                onPickTopic={handlePickTopic}
                onBack={() => setScreen("input")}
                onNext={handleNext}
              />
            )}

            {screen === "doc" && workflow && (
              <DocumentStep
                lang={lang}
                voc={workflow.ctq || workflow.voc}
                savedDoc={workflow.doc ?? null}
                apiKeyConfigured={llmConfigured}
                onOpenSettings={() => setDialogOpen(true)}
                onSaveDoc={handleDocChange}
                onNext={handleDocNext}
                onBack={() => setScreen("patents")}
              />
            )}

            {screen === "report" && workflow && (
              <ReportStep
                lang={lang}
                outcome={workflow}
                apiKeyConfigured={llmConfigured}
                onOpenSettings={() => setDialogOpen(true)}
                onBack={() => setScreen("patents")}
                onReportChange={handleReportChange}
                onHistoryChange={refreshHistory}
              />
            )}
          </>
        )}
      </main>

      <Footer lang={lang} />

      <SettingsDialog
        open={dialogOpen}
        lang={lang}
        apiKey={settings.apiKey}
        rememberKey={settings.rememberKey}
        onClose={() => setDialogOpen(false)}
        onSave={handleSaveKey}
      />
    </div>
  );
}
