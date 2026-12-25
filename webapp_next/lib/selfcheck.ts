import rawStore from "@/data/patents.json";
import pkg from "@/package.json";
import { loadHistory } from "./history";
import { testConnection, type TestFailCode } from "./llm";
import { getStoreSummary } from "./patents";
import { getApiKey } from "./settings";

/**
 * FR-11 系统自检（纯静态站没有 /api/health，所有检查都在浏览器内完成）。
 * - 同步：构建信息、真值库校验、本地存储/历史、Key 是否已配置（以及缓存的探测结果）
 * - 异步：probeKey() 发一条 max_tokens=1 的最小请求验证 Key，结果缓存 12h（按 Key 指纹失效）
 */

export const SELFCHECK_STORAGE_KEY = "aichemist.selfcheck.v1";
/** Key 探测结果缓存时长：12 小时（避免每次打开设置弹窗都发请求）。 */
export const KEY_PROBE_TTL_MS = 12 * 60 * 60 * 1000;

export interface BuildInfo {
  version: string;
  buildTime: string;
  commit: string;
}

export type KeyProbeState = "missing" | "valid" | "invalid" | "error";

export interface KeyProbe {
  state: KeyProbeState;
  checkedAt?: string;
  code?: TestFailCode;
  message?: string;
  /** 命中本地缓存、未发网络请求。 */
  cached?: boolean;
}

export interface SystemStatus {
  version: string;
  buildTime: string;
  /** PRD 字段名（= buildTime）。 */
  lastBuild: string;
  commit: string;
  llmConfigured: boolean;
  keyValid?: boolean;
  keyCheckedAt?: string;
  topics: { topic: string; count: number }[];
  patents: number;
  storeOk: boolean;
  storeIssues: string[];
  historyCount: number;
  storageOk: boolean;
}

export interface StoreValidation {
  ok: boolean;
  issues: string[];
  patents: number;
  topics: number;
}

const ALLOWED_SOURCES = ["local_cache", "user_document"] as const;
const MAX_ISSUES = 20;

/* -------------------------------- 构建信息 -------------------------------- */

/** 解析构建时注入的 NEXT_PUBLIC_BUILD_INFO；缺失/损坏时回退到 package.json + NEXT_PUBLIC_BUILD_TIME。 */
export function parseBuildInfo(raw: string | undefined = process.env.NEXT_PUBLIC_BUILD_INFO): BuildInfo {
  const fallback: BuildInfo = {
    version: typeof pkg.version === "string" ? pkg.version : "0.0.0",
    buildTime: process.env.NEXT_PUBLIC_BUILD_TIME ?? "",
    commit: "",
  };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<BuildInfo>;
    return {
      version: typeof parsed.version === "string" && parsed.version ? parsed.version : fallback.version,
      buildTime: typeof parsed.buildTime === "string" && parsed.buildTime ? parsed.buildTime : fallback.buildTime,
      commit: typeof parsed.commit === "string" ? parsed.commit : "",
    };
  } catch {
    return fallback;
  }
}

/** 格式化构建时间（默认 UTC，如 2026-12-25 13:44 UTC；utc=false 用本地时区）。 */
export function formatBuildTime(iso: string, utc = true): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  if (utc) return `${d.toISOString().replace("T", " ").slice(0, 16)} UTC`;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* -------------------------------- 真值库校验 -------------------------------- */

/**
 * 浏览器端轻量校验 data/patents.json（与 scripts/validate-patents.mjs 的核心规则一致）。
 * CI 会阻断构建；这里用于自检面板展示"专利库是否可信"。
 */
export function validatePatentStore(store: unknown): StoreValidation {
  const issues: string[] = [];
  const push = (msg: string) => {
    if (issues.length < MAX_ISSUES) issues.push(msg);
  };

  const s = store as { version?: unknown; topics?: unknown } | null;
  if (!s || typeof s !== "object") {
    return { ok: false, issues: ["store is not an object"], patents: 0, topics: 0 };
  }
  if (s.version !== 2) push(`store version must be 2 (got ${JSON.stringify(s.version)})`);
  if (!Array.isArray(s.topics) || s.topics.length === 0) {
    push("topics must be a non-empty array");
    return { ok: false, issues, patents: 0, topics: 0 };
  }

  const seenNumbers = new Set<string>();
  const keywordOwner = new Map<string, string>();
  let patentCount = 0;

  for (const [ti, rawTopic] of s.topics.entries()) {
    const topic = rawTopic as {
      topic?: unknown;
      strong_keywords?: unknown;
      patents?: unknown;
    } | null;
    const label = `topics[${ti}] ${JSON.stringify(topic?.topic ?? null)}`;
    if (!topic || typeof topic !== "object") {
      push(`${label}: not an object`);
      continue;
    }
    if (typeof topic.topic !== "string" || !topic.topic.trim()) push(`${label}: missing topic name`);
    const topicName = typeof topic.topic === "string" ? topic.topic : "";
    if (!Array.isArray(topic.strong_keywords) || topic.strong_keywords.length === 0) {
      push(`${label}: strong_keywords must be non-empty`);
    }
    if (!Array.isArray(topic.patents) || topic.patents.length === 0) {
      push(`${label}: patents must be non-empty`);
    }

    for (const kw of (Array.isArray(topic.strong_keywords) ? topic.strong_keywords : []) as unknown[]) {
      const k = String(kw).trim().toLowerCase();
      if (!k) {
        push(`${label}: empty keyword`);
        continue;
      }
      const owner = keywordOwner.get(k);
      if (owner !== undefined && owner !== topicName) {
        push(`${label}: keyword "${kw}" also used by topic "${owner}"`);
      } else {
        keywordOwner.set(k, topicName);
      }
    }

    for (const [pi, rawPatent] of (Array.isArray(topic.patents) ? topic.patents : []).entries()) {
      const p = rawPatent as Record<string, unknown> | null;
      const pl = `${label} patents[${pi}] ${typeof p?.patent_number === "string" ? p.patent_number : "(no number)"}`;
      if (!p || typeof p !== "object") {
        push(`${pl}: not an object`);
        continue;
      }
      patentCount++;
      for (const field of ["patent_number", "title", "source_url", "retrieved_date"]) {
        if (typeof p[field] !== "string" || !(p[field] as string).trim()) {
          push(`${pl}: missing ${field}`);
        }
      }
      if (!ALLOWED_SOURCES.includes(p.source as (typeof ALLOWED_SOURCES)[number])) {
        push(`${pl}: invalid source "${String(p.source)}"`);
      }
      if (typeof p.source_url === "string" && p.source_url && !/^https?:\/\//.test(p.source_url)) {
        push(`${pl}: source_url must be http(s)`);
      }
      if (typeof p.verified !== "boolean") push(`${pl}: verified must be boolean`);
      if (typeof p.patent_number === "string" && p.patent_number) {
        if (seenNumbers.has(p.patent_number)) push(`${pl}: duplicate patent number`);
        else seenNumbers.add(p.patent_number);
      }
    }
  }

  return { ok: issues.length === 0, issues, patents: patentCount, topics: s.topics.length };
}

/* -------------------------------- Key 探测 -------------------------------- */

/** Key 指纹（djb2 32-bit + 长度）：只用于判断缓存是否属于当前 Key，不存 Key 本身。 */
export function keyFingerprint(key: string): string {
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = (Math.imul(h, 33) + key.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${key.length}`;
}

interface ProbeCache {
  fp: string;
  state: Exclude<KeyProbeState, "missing">;
  checkedAt: string;
  code?: TestFailCode;
  message?: string;
}

function readProbeCache(): ProbeCache | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SELFCHECK_STORAGE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<ProbeCache>;
    if (typeof c.fp !== "string" || typeof c.checkedAt !== "string") return null;
    if (c.state !== "valid" && c.state !== "invalid" && c.state !== "error") return null;
    if (Number.isNaN(Date.parse(c.checkedAt))) return null;
    return {
      fp: c.fp,
      state: c.state,
      checkedAt: c.checkedAt,
      code: c.code,
      message: typeof c.message === "string" ? c.message : undefined,
    };
  } catch {
    return null;
  }
}

function writeProbeCache(cache: ProbeCache): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SELFCHECK_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    /* 隐私模式 / 配额满：忽略，自检仍可用 */
  }
}

function freshProbeFor(key: string): ProbeCache | null {
  const cache = readProbeCache();
  if (!cache) return null;
  if (cache.fp !== keyFingerprint(key)) return null;
  if (Date.now() - Date.parse(cache.checkedAt) > KEY_PROBE_TTL_MS) return null;
  return cache;
}

/**
 * 验证当前（或指定）Key 是否可用：发一条 max_tokens=1 的最小请求。
 * 默认命中 12h 缓存；force=true 强制重新请求。永不抛异常（网络错误 → state:"error"）。
 */
export async function probeKey(
  opts: { force?: boolean; apiKey?: string; signal?: AbortSignal } = {},
): Promise<KeyProbe> {
  const key = (opts.apiKey ?? getApiKey()).trim();
  if (!key) return { state: "missing" };

  if (!opts.force) {
    const cache = freshProbeFor(key);
    if (cache) {
      return {
        state: cache.state,
        checkedAt: cache.checkedAt,
        code: cache.code,
        message: cache.message,
        cached: true,
      };
    }
  }

  const r = await testConnection(key, opts.signal);
  const checkedAt = new Date().toISOString();
  let state: ProbeCache["state"];
  if (r.ok) state = "valid";
  else if (r.code === "INVALID_KEY" || r.code === "NO_BALANCE") state = "invalid";
  else state = "error";

  const probe: KeyProbe = { state, checkedAt, code: r.code, message: r.message };
  if (r.code !== "NO_KEY") {
    writeProbeCache({ fp: keyFingerprint(key), state, checkedAt, code: r.code, message: r.message });
  }
  return probe;
}

/* -------------------------------- 系统状态 -------------------------------- */

function storageAvailable(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const probe = "__aichemist_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

function safeHistoryCount(): number {
  try {
    return loadHistory().length;
  } catch {
    return 0;
  }
}

/** FR-11 状态快照（同步、不联网；keyValid 来自 12h 缓存或 probeKey() 的结果）。 */
export function getStatus(): SystemStatus {
  const info = parseBuildInfo();
  const summary = getStoreSummary();
  const validation = validatePatentStore(rawStore);
  const key = getApiKey();
  const llmConfigured = key.length > 0;
  const cached = llmConfigured ? freshProbeFor(key) : null;

  return {
    version: info.version,
    buildTime: info.buildTime,
    lastBuild: info.buildTime,
    commit: info.commit,
    llmConfigured,
    keyValid: cached ? cached.state === "valid" : undefined,
    keyCheckedAt: cached?.checkedAt,
    topics: summary.topics,
    patents: summary.total,
    storeOk: validation.ok,
    storeIssues: validation.issues,
    historyCount: safeHistoryCount(),
    storageOk: storageAvailable(),
  };
}

/** 兼容别名（早期命名）。 */
export const getSystemStatus = getStatus;
