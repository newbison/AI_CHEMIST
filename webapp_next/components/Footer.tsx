"use client";

import { useEffect, useState } from "react";
import { t, type Lang } from "@/lib/i18n";
import { formatBuildTime, getStatus, parseBuildInfo, type SystemStatus } from "@/lib/selfcheck";

const DOT = { ok: "bg-emerald-500", warn: "bg-amber-400", fail: "bg-rose-500" } as const;

/** 页脚：版本/构建时间（构建期注入）+ FR-11 自检状态点（真值库 / Key / 本地存储）。 */
export default function Footer({ lang }: { lang: Lang }) {
  const info = parseBuildInfo();
  const [status, setStatus] = useState<SystemStatus | null>(null);

  useEffect(() => {
    setStatus(getStatus());
  }, []);

  let keyText = "";
  let keyTone: keyof typeof DOT = "warn";
  if (status) {
    if (!status.llmConfigured) {
      keyTone = "warn";
      keyText = t(lang, "footer.keyOff");
    } else if (status.keyValid === true) {
      keyTone = "ok";
      keyText = t(lang, "footer.keyValid");
    } else if (status.keyValid === false) {
      keyTone = "fail";
      keyText = t(lang, "footer.keyInvalid");
    } else {
      keyTone = "ok";
      keyText = t(lang, "footer.keyOn");
    }
  }

  return (
    <footer className="border-t border-slate-200 bg-white/60">
      <div className="mx-auto max-w-6xl px-5 py-6 text-xs text-slate-500">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            AI Chemist <span className="font-mono">v{info.version}</span> · {t(lang, "footer.built")}{" "}
            <span className="font-mono">{formatBuildTime(info.buildTime)}</span>
            {info.commit ? <span className="font-mono"> · {info.commit}</span> : null}
          </div>

          {status && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              <span title={status.storeOk ? t(lang, "sc.storeOk") : t(lang, "sc.storeBad")}>
                <span
                  className={`mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${status.storeOk ? DOT.ok : DOT.fail}`}
                  aria-hidden
                />
                {t(lang, "footer.store")} {status.patents}
              </span>
              <span>
                <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${DOT[keyTone]}`} aria-hidden />
                {keyText}
              </span>
              <span title={status.storageOk ? undefined : t(lang, "sc.storageBad")}>
                <span
                  className={`mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${status.storageOk ? DOT.ok : DOT.fail}`}
                  aria-hidden
                />
                {status.storageOk ? t(lang, "footer.storage") : t(lang, "footer.storageOff")}
              </span>
            </div>
          )}
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400">{t(lang, "footer.static")}</div>
      </div>
    </footer>
  );
}
