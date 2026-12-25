"use client";

import { useCallback, useEffect, useState } from "react";
import { t, type Lang } from "@/lib/i18n";
import { formatBuildTime, getStatus, probeKey, type KeyProbe, type SystemStatus } from "@/lib/selfcheck";

type Tone = "ok" | "warn" | "fail" | "muted";

const DOT: Record<Tone, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-400",
  fail: "bg-rose-500",
  muted: "bg-slate-300",
};

function InlineDot({ tone }: { tone: Tone }) {
  return <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${DOT[tone]}`} aria-hidden />;
}

/** 探测失败原因按错误码走 i18n（不直接展示 testConnection 的中文 message，保证英文界面一致）。 */
function probeDetail(lang: Lang, probe: KeyProbe): string {
  switch (probe.code) {
    case "INVALID_KEY":
      return t(lang, "sc.msgInvalidKey");
    case "NO_BALANCE":
      return t(lang, "sc.msgNoBalance");
    case "RATE_LIMITED":
      return t(lang, "sc.msgRateLimited");
    case "HTTP":
      return t(lang, "sc.msgHttp");
    case "NETWORK":
      return t(lang, "sc.msgNetwork");
    default:
      return probe.message ?? "";
  }
}

interface SelfCheckPanelProps {
  lang: Lang;
}

/**
 * FR-11 系统自检面板（放在设置弹窗里）。
 * 挂载即读取一次状态；配置了 Key 时自动探测（命中 12h 缓存不发请求），可点"重新检测"强制刷新。
 */
export default function SelfCheckPanel({ lang }: SelfCheckPanelProps) {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [probe, setProbe] = useState<KeyProbe | null>(null);
  const [probing, setProbing] = useState(false);

  useEffect(() => {
    let alive = true;
    const s = getStatus();
    setStatus(s);
    if (!s.llmConfigured) return () => { alive = false; };

    setProbing(true);
    void probeKey().then((r) => {
      if (!alive) return;
      setProbe(r);
      setProbing(false);
      setStatus(getStatus());
    });
    return () => {
      alive = false;
    };
  }, []);

  const recheck = useCallback(async () => {
    if (probing) return;
    setProbing(true);
    const r = await probeKey({ force: true });
    setProbe(r);
    setStatus(getStatus());
    setProbing(false);
  }, [probing]);

  if (!status) return null;

  let keyTone: Tone = "muted";
  let keyText = t(lang, "sc.keyConfigured");
  if (!status.llmConfigured) {
    keyTone = "warn";
    keyText = t(lang, "sc.keyMissing");
  } else if (probing) {
    keyText = t(lang, "sc.checking");
  } else if (probe?.state === "valid") {
    keyTone = "ok";
    keyText = `${t(lang, "sc.keyValid")} · ${t(lang, "sc.checkedAt")} ${formatBuildTime(probe.checkedAt ?? "", false)}`;
  } else if (probe?.state === "invalid") {
    keyTone = "fail";
    const detail = probeDetail(lang, probe);
    keyText = `${t(lang, "sc.keyInvalid")}${detail ? ` · ${detail}` : ""}`;
  } else if (probe?.state === "error") {
    keyTone = "warn";
    const detail = probeDetail(lang, probe);
    keyText = `${t(lang, "sc.keyUnreachable")}${detail ? ` · ${detail}` : ""}`;
  } else if (status.keyValid === true) {
    keyTone = "ok";
    keyText = `${t(lang, "sc.keyValid")} · ${t(lang, "sc.checkedAt")} ${formatBuildTime(status.keyCheckedAt ?? "", false)}`;
  } else if (status.keyValid === false) {
    keyTone = "fail";
    keyText = t(lang, "sc.keyInvalid");
  }

  const dt = "text-slate-500";
  const dd = "min-w-0 break-words text-slate-700";

  return (
    <section
      className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3"
      aria-label={t(lang, "sc.title")}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-teal-700" aria-hidden>
            <path d="M12 3 4.5 6v5.5c0 4.2 3.1 7.6 7.5 9.5 4.4-1.9 7.5-5.3 7.5-9.5V6L12 3Z" />
            <path d="m9 12 2.2 2.2L15.5 10" />
          </svg>
          {t(lang, "sc.title")}
        </h3>
        <button
          type="button"
          onClick={() => void recheck()}
          disabled={probing || !status.llmConfigured}
          title={!status.llmConfigured ? t(lang, "sc.keyMissing") : undefined}
          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-teal-300 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {probing ? t(lang, "sc.checking") : t(lang, "sc.recheck")}
        </button>
      </div>

      <dl className="mt-2.5 grid grid-cols-[5.25rem_1fr] gap-x-2 gap-y-1.5 text-[11px] leading-5">
        <dt className={dt}>{t(lang, "sc.build")}</dt>
        <dd className={`${dd} font-mono`}>
          v{status.version} · {formatBuildTime(status.buildTime)}
          {status.commit ? ` · ${status.commit}` : ""}
        </dd>

        <dt className={dt}>{t(lang, "sc.store")}</dt>
        <dd className={dd}>
          <InlineDot tone={status.storeOk ? "ok" : "fail"} />
          {status.patents} {t(lang, "sc.patentsUnit")} · {status.topics.length} {t(lang, "sc.topicsUnit")} ·{" "}
          {status.storeOk ? t(lang, "sc.storeOk") : t(lang, "sc.storeBad")}
        </dd>

        <dt className={dt}>{t(lang, "sc.key")}</dt>
        <dd className={dd}>
          <InlineDot tone={keyTone} />
          {keyText}
        </dd>

        <dt className={dt}>{t(lang, "sc.storage")}</dt>
        <dd className={dd}>
          <InlineDot tone={status.storageOk ? "ok" : "fail"} />
          {status.storageOk ? t(lang, "sc.storageOk") : t(lang, "sc.storageBad")} · {t(lang, "sc.history")}{" "}
          {status.historyCount} {t(lang, "sc.historyUnit")}
        </dd>

        <dt className={dt}>{t(lang, "sc.mode")}</dt>
        <dd className={dd}>{t(lang, "sc.modeValue")}</dd>
      </dl>

      {!status.storeOk && status.storeIssues.length > 0 && (
        <div className="mt-2 rounded-lg bg-rose-50 px-2 py-1.5 text-[11px] leading-4 text-rose-700">
          <div className="font-medium">{t(lang, "sc.storeIssues")}</div>
          <ul className="mt-0.5 list-disc space-y-0.5 pl-4 font-mono text-[10px]">
            {status.storeIssues.slice(0, 3).map((issue) => (
              <li key={issue} className="break-words">
                {issue}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
