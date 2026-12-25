"use client";

import { useEffect, useState } from "react";
import { probeFailText } from "@/lib/errors";
import { t, type Lang } from "@/lib/i18n";
import { testConnection } from "@/lib/llm";
import SelfCheckPanel from "./SelfCheckPanel";

interface SettingsDialogProps {
  open: boolean;
  lang: Lang;
  apiKey: string;
  rememberKey: boolean;
  onClose: () => void;
  onSave: (apiKey: string, rememberKey: boolean) => void;
}

type TestState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "ok"; message: string }
  | { status: "fail"; message: string };

export default function SettingsDialog({ open, lang, apiKey, rememberKey, onClose, onSave }: SettingsDialogProps) {
  const [draftKey, setDraftKey] = useState(apiKey);
  const [draftRemember, setDraftRemember] = useState(rememberKey);
  const [showKey, setShowKey] = useState(false);
  const [test, setTest] = useState<TestState>({ status: "idle" });

  useEffect(() => {
    if (!open) return;
    setDraftKey(apiKey);
    setDraftRemember(rememberKey);
    setShowKey(false);
    setTest({ status: "idle" });
  }, [open, apiKey, rememberKey]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleTest() {
    const key = draftKey.trim();
    if (!key) {
      setTest({ status: "fail", message: t(lang, "settings.needKey") });
      return;
    }
    setTest({ status: "testing" });
    const r = await testConnection(key);
    setTest({
      status: r.ok ? "ok" : "fail",
      message: r.ok
        ? t(lang, "settings.testOk")
        : `${t(lang, "settings.testFail")}${lang === "zh" ? "：" : ": "}${probeFailText(lang, r.code, r.message)}`,
    });
  }

  function handleSave() {
    onSave(draftKey.trim(), draftRemember);
    onClose();
  }

  function handleClear() {
    setDraftKey("");
    setTest({ status: "idle" });
    onSave("", draftRemember);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="settings-title" className="text-[17px] font-semibold tracking-tight text-slate-900">
              {t(lang, "settings.title")}
            </h2>
            <p className="mt-1.5 text-[13px] leading-6 text-slate-500">{t(lang, "settings.desc")}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1 -mt-1 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between">
            <label htmlFor="api-key" className="text-[13px] font-medium text-slate-700">
              {t(lang, "settings.keyLabel")}
            </label>
            <a
              href="https://platform.deepseek.com/api_keys"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-teal-700 underline-offset-2 hover:underline"
            >
              {t(lang, "settings.getKey")}
            </a>
          </div>
          <div className="relative mt-1.5">
            <input
              id="api-key"
              type={showKey ? "text" : "password"}
              value={draftKey}
              onChange={(e) => {
                setDraftKey(e.target.value);
                if (test.status !== "idle") setTest({ status: "idle" });
              }}
              placeholder={t(lang, "settings.keyPlaceholder")}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 pr-16 font-mono text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="absolute inset-y-0 right-2 my-auto h-7 rounded-lg px-2 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              {showKey ? t(lang, "settings.hide") : t(lang, "settings.show")}
            </button>
          </div>
        </div>

        <label className="mt-4 flex items-start gap-2.5 text-[13px] text-slate-700">
          <input
            type="checkbox"
            checked={draftRemember}
            onChange={(e) => setDraftRemember(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-teal-700"
          />
          <span>
            {t(lang, "settings.remember")}
            <span className="block text-xs text-slate-400">{t(lang, "settings.rememberHint")}</span>
          </span>
        </label>

        <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-500">
          {t(lang, "settings.security")}
        </p>

        <SelfCheckPanel lang={lang} />

        {test.status !== "idle" && (
          <div
            className={`mt-3 rounded-xl px-3 py-2 text-xs font-medium ${
              test.status === "ok"
                ? "bg-emerald-50 text-emerald-700"
                : test.status === "fail"
                  ? "bg-rose-50 text-rose-700"
                  : "bg-slate-100 text-slate-600"
            }`}
            role="status"
          >
            {test.status === "testing" ? t(lang, "settings.testing") : test.message}
          </div>
        )}

        <div className="mt-5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleClear}
            className="rounded-xl px-2 py-2 text-xs font-medium text-slate-500 transition hover:text-rose-600"
          >
            {t(lang, "settings.clear")}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-medium text-slate-700 transition hover:bg-slate-50"
            >
              {t(lang, "settings.cancel")}
            </button>
            <button
              type="button"
              onClick={handleTest}
              disabled={test.status === "testing"}
              className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-[13px] font-medium text-teal-800 transition hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {test.status === "testing" ? t(lang, "settings.testing") : t(lang, "settings.test")}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-xl bg-teal-700 px-4 py-2 text-[13px] font-medium text-white shadow-sm transition hover:bg-teal-800"
            >
              {t(lang, "settings.save")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
