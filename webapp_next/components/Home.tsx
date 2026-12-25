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
  const summary = useMemo(() => getStoreSummary(), []);

  useEffect(() => {
    const s = loadSettings();
    setSettings(s);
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

  const handleLang = useCallback((next: Lang) => setSettings(saveSettings({ lang: next })), []);
  const handleSaveKey = useCallback(
    (apiKey: string, rememberKey: boolean) => setSettings(saveSettings({ apiKey, rememberKey })),
    [],
  );

  const handleDone = useCallback((outcome: SearchOutcome) => {
    setWorkflow(outcome);
    setScreen("patents");
  }, []);

  const handleSelectedChange = useCallback((ids: string[]) => {
    setWorkflow((w) => (w ? { ...w, selected: ids } : w));
  }, []);

  /** 屏 2 → 屏 3（内部资料，可选）；屏 3 → 屏 4（报告，无论是否添加了资料）。 */
  const handleNext = useCallback(() => setScreen("doc"), []);
  const handleDocNext = useCallback(() => setScreen("report"), []);
  const handleDocChange = useCallback((doc: DocRecord | null) => {
    setWorkflow((w) => (w ? { ...w, doc } : w));
  }, []);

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
              />
            )}
          </>
        )}
      </main>

      <Footer />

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
