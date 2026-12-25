"use client";

import pkg from "@/package.json";

export default function Footer() {
  const buildTime = process.env.NEXT_PUBLIC_BUILD_TIME ?? "";
  const shortTime = buildTime ? new Date(buildTime).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "—";

  return (
    <footer className="border-t border-slate-200 bg-white/60">
      <div className="mx-auto flex max-w-6xl flex-col gap-1.5 px-5 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
        <div>
          AI Chemist <span className="font-mono">v{pkg.version}</span> · Build {shortTime}
        </div>
        <div>纯静态 · 无后端 · 无数据库 · API Key 只存在你的浏览器里</div>
      </div>
    </footer>
  );
}
