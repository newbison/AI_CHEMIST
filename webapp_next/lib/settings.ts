import { detectLang, normalizeLang, type Lang } from "./i18n";

/** 运行时设置：Key 只保存在当前浏览器；rememberKey 决定写 localStorage 还是仅当前标签页会话。 */
export interface Settings {
  apiKey: string;
  rememberKey: boolean;
  lang: Lang;
}

export const SETTINGS_STORAGE_KEY = "aichemist.settings.v1";
export const SESSION_KEY_STORAGE_KEY = "aichemist.session-key.v1";

const DEFAULTS: Settings = { apiKey: "", rememberKey: true, lang: "zh" };

let cache: Settings | null = null;

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

export function loadSettings(): Settings {
  if (cache) return cache;
  let s: Settings = { ...DEFAULTS };
  let storedLang: string | null = null;
  let queryLang: string | null = null;
  let browserLang: string | null = null;
  if (hasWindow()) {
    try {
      const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Settings>;
        storedLang = normalizeLang(parsed.lang);
        s = {
          apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
          rememberKey: parsed.rememberKey !== false,
          lang: normalizeLang(parsed.lang) ?? DEFAULTS.lang,
        };
      }
      if (!s.apiKey) {
        const sess = window.sessionStorage.getItem(SESSION_KEY_STORAGE_KEY);
        if (sess) s.apiKey = sess;
      }
    } catch {
      /* 损坏的存储按默认值处理 */
    }
    try {
      queryLang = new URLSearchParams(window.location.search).get("lang");
    } catch {
      queryLang = null;
    }
    browserLang = typeof navigator !== "undefined" ? navigator.language : null;
  }
  /* 语言：URL ?lang= → 已保存 → 浏览器语言 → 中文。英文分享链接可强制覆盖本地偏好。 */
  s.lang = detectLang({ query: queryLang, stored: storedLang, browser: browserLang });
  cache = s;
  return s;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next: Settings = { ...loadSettings(), ...patch };
  cache = next;
  if (hasWindow()) {
    try {
      const persisted: Record<string, unknown> = { rememberKey: next.rememberKey, lang: next.lang };
      if (next.rememberKey && next.apiKey) persisted.apiKey = next.apiKey;
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(persisted));
      if (!next.rememberKey && next.apiKey) {
        window.sessionStorage.setItem(SESSION_KEY_STORAGE_KEY, next.apiKey);
      } else {
        window.sessionStorage.removeItem(SESSION_KEY_STORAGE_KEY);
      }
    } catch {
      /* 隐私模式等场景忽略持久化失败 */
    }
  }
  return next;
}

export function getApiKey(): string {
  return loadSettings().apiKey.trim();
}

/** 仅测试用：清空模块内缓存。 */
export function __resetSettingsCacheForTest(): void {
  cache = null;
}
