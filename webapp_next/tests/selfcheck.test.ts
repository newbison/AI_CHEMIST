import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addHistoryEntry } from "@/lib/history";
import {
  KEY_PROBE_TTL_MS,
  SELFCHECK_STORAGE_KEY,
  formatBuildTime,
  getStatus,
  keyFingerprint,
  parseBuildInfo,
  probeKey,
  validatePatentStore,
} from "@/lib/selfcheck";
import { __resetSettingsCacheForTest, saveSettings } from "@/lib/settings";

class FakeStorage {
  map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

let local: FakeStorage;
let session: FakeStorage;

function installWindow(): void {
  vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
}

function jsonResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function useKey(key: string): void {
  __resetSettingsCacheForTest();
  saveSettings({ apiKey: key, rememberKey: true });
}

const VALID_STORE = {
  version: 2,
  topics: [
    {
      topic: "可降解压敏胶带",
      strong_keywords: ["可降解压敏胶带", "degradable tape"],
      patents: [
        {
          patent_number: "CN113698874A",
          title: "一种可降解压敏胶带",
          source: "local_cache",
          source_url: "https://patents.google.com/patent/CN113698874A",
          retrieved_date: "2026-06-20",
          verified: true,
        },
      ],
    },
  ],
};

beforeEach(() => {
  local = new FakeStorage();
  session = new FakeStorage();
  installWindow();
  __resetSettingsCacheForTest();
});

afterEach(() => {
  vi.unstubAllGlobals();
  __resetSettingsCacheForTest();
});

describe("FR-11 系统自检（lib/selfcheck）", () => {
  describe("parseBuildInfo / formatBuildTime", () => {
    it("解析构建时注入的 NEXT_PUBLIC_BUILD_INFO", () => {
      const info = parseBuildInfo(
        JSON.stringify({ version: "2.1.0", buildTime: "2026-12-25T13:44:00.000Z", commit: "abc1234" }),
      );
      expect(info).toEqual({ version: "2.1.0", buildTime: "2026-12-25T13:44:00.000Z", commit: "abc1234" });
    });

    it("缺失 / 损坏 / 部分字段时安全回退", () => {
      const fromMissing = parseBuildInfo(undefined);
      expect(fromMissing.version).toMatch(/^\d+\.\d+\.\d+/);
      expect(fromMissing.commit).toBe("");

      const fromBroken = parseBuildInfo("{not json");
      expect(fromBroken.version).toBe(fromMissing.version);
      expect(fromBroken.buildTime).toBe(fromMissing.buildTime);

      const partial = parseBuildInfo(JSON.stringify({ version: "", commit: 7 }));
      expect(partial.version).toBe(fromMissing.version);
      expect(partial.commit).toBe("");
    });

    it("formatBuildTime：UTC / 本地 / 空 / 非法值", () => {
      expect(formatBuildTime("")).toBe("—");
      expect(formatBuildTime("not-a-date")).toBe("—");
      expect(formatBuildTime("2026-12-25T13:44:59.000Z")).toBe("2026-12-25 13:44 UTC");
      expect(formatBuildTime("2026-12-25T13:44:59.000Z", false)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    });
  });

  describe("validatePatentStore（真值库浏览器端校验）", () => {
    it("合法 store → ok + 数量统计", () => {
      const v = validatePatentStore(VALID_STORE);
      expect(v).toEqual({ ok: true, issues: [], patents: 1, topics: 1 });
    });

    it("非对象 / 空 topics", () => {
      expect(validatePatentStore(null).ok).toBe(false);
      expect(validatePatentStore({ version: 2, topics: [] }).ok).toBe(false);
    });

    it("字段缺失 / 非法 source / 非 http 链接 / verified 非布尔", () => {
      const store = structuredClone(VALID_STORE);
      const p = store.topics[0].patents[0] as Record<string, unknown>;
      delete p.title;
      p.source = "llm";
      p.source_url = "ftp://example.com/x";
      p.verified = "yes";
      const v = validatePatentStore(store);
      expect(v.ok).toBe(false);
      expect(v.issues.some((i) => i.includes("missing title"))).toBe(true);
      expect(v.issues.some((i) => i.includes('invalid source "llm"'))).toBe(true);
      expect(v.issues.some((i) => i.includes("source_url must be http(s)"))).toBe(true);
      expect(v.issues.some((i) => i.includes("verified must be boolean"))).toBe(true);
    });

    it("专利号重复与关键词跨主题串味", () => {
      const store = structuredClone(VALID_STORE);
      const dup = structuredClone(store.topics[0].patents[0]);
      store.topics[0].patents.push(dup);
      store.topics.push({
        topic: "另一个主题",
        strong_keywords: ["degradable tape"],
        patents: [
          {
            ...structuredClone(store.topics[0].patents[0]),
            patent_number: "CN999999999A",
          },
        ],
      });
      const v = validatePatentStore(store);
      expect(v.ok).toBe(false);
      expect(v.issues.some((i) => i.includes("duplicate patent number"))).toBe(true);
      expect(v.issues.some((i) => i.includes('keyword "degradable tape"'))).toBe(true);
    });

    it("issues 数量有上限（不无限增长）", () => {
      const store = structuredClone(VALID_STORE);
      for (let i = 0; i < 40; i++) {
        store.topics[0].patents.push({
          ...structuredClone(VALID_STORE.topics[0].patents[0]),
          patent_number: `CN${100000000 + i}A`,
          source_url: "",
        });
      }
      const v = validatePatentStore(store);
      expect(v.ok).toBe(false);
      expect(v.issues.length).toBeLessThanOrEqual(20);
    });

    it("真实 data/patents.json 校验通过", () => {
      const s = getStatus();
      expect(s.storeOk).toBe(true);
      expect(s.storeIssues).toEqual([]);
      expect(s.patents).toBeGreaterThan(0);
      expect(s.topics.length).toBe(3);
    });
  });

  describe("keyFingerprint", () => {
    it("稳定、区分不同 Key、不包含原始 Key", () => {
      const fp1 = keyFingerprint("sk-abcdef123456");
      expect(fp1).toBe(keyFingerprint("sk-abcdef123456"));
      expect(fp1).not.toBe(keyFingerprint("sk-abcdef123457"));
      expect(fp1).not.toContain("abcdef");
      expect(fp1).not.toContain("sk-");
    });
  });

  describe("getStatus（同步快照）", () => {
    it("无 window（SSR）不崩溃，storageOk=false", () => {
      vi.unstubAllGlobals();
      const s = getStatus();
      expect(s.storageOk).toBe(false);
      expect(s.historyCount).toBe(0);
      expect(s.version).toMatch(/^\d+\.\d+\.\d+/);
      expect(s.lastBuild).toBe(s.buildTime);
    });

    it("未配置 Key：llmConfigured=false，keyValid 未定义", () => {
      const s = getStatus();
      expect(s.llmConfigured).toBe(false);
      expect(s.keyValid).toBeUndefined();
      expect(s.storageOk).toBe(true);
    });

    it("已配置 Key 但未探测：llmConfigured=true，keyValid 未定义", () => {
      useKey("sk-test-key-0001");
      const s = getStatus();
      expect(s.llmConfigured).toBe(true);
      expect(s.keyValid).toBeUndefined();
      expect(s.keyCheckedAt).toBeUndefined();
    });

    it("读取 12h 内同指纹缓存 → keyValid 与 keyCheckedAt", () => {
      useKey("sk-test-key-0002");
      const checkedAt = new Date().toISOString();
      local.setItem(
        SELFCHECK_STORAGE_KEY,
        JSON.stringify({ fp: keyFingerprint("sk-test-key-0002"), state: "valid", checkedAt, message: "ok" }),
      );
      const s = getStatus();
      expect(s.keyValid).toBe(true);
      expect(s.keyCheckedAt).toBe(checkedAt);
    });

    it("缓存指纹不匹配 / 已过期 → 不采用", () => {
      useKey("sk-test-key-0003");
      local.setItem(
        SELFCHECK_STORAGE_KEY,
        JSON.stringify({
          fp: keyFingerprint("sk-other-key"),
          state: "valid",
          checkedAt: new Date().toISOString(),
        }),
      );
      expect(getStatus().keyValid).toBeUndefined();

      local.setItem(
        SELFCHECK_STORAGE_KEY,
        JSON.stringify({
          fp: keyFingerprint("sk-test-key-0003"),
          state: "valid",
          checkedAt: new Date(Date.now() - KEY_PROBE_TTL_MS - 60_000).toISOString(),
        }),
      );
      expect(getStatus().keyValid).toBeUndefined();
    });

    it("损坏的探测缓存被忽略", () => {
      useKey("sk-test-key-0004");
      local.setItem(SELFCHECK_STORAGE_KEY, "{broken");
      expect(getStatus().keyValid).toBeUndefined();
    });

    it("historyCount 反映本地历史条数", () => {
      addHistoryEntry({ voc: "可降解压敏胶带", ctq: "ctq", selected: ["CN113698874A"], report: "# r" });
      addHistoryEntry({ voc: "锂电池终止胶带", ctq: "ctq", selected: [], report: "# r2" });
      expect(getStatus().historyCount).toBe(2);
    });
  });

  describe("probeKey（异步验证 Key）", () => {
    it("未配置 Key → missing，不发请求", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
      await expect(probeKey()).resolves.toEqual({ state: "missing" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("200 → valid，写入缓存；再次调用命中缓存不重复请求", async () => {
      useKey("sk-test-key-0005");
      const fetchMock = vi.fn(async () => jsonResponse(200, { choices: [] }));
      vi.stubGlobal("fetch", fetchMock);
      vi.stubGlobal("window", { localStorage: local, sessionStorage: session });

      const first = await probeKey();
      expect(first.state).toBe("valid");
      expect(first.checkedAt).toBeTruthy();
      expect(first.cached).toBeUndefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const second = await probeKey();
      expect(second.state).toBe("valid");
      expect(second.cached).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // 缓存里不出现原始 Key
      const rawCache = local.getItem(SELFCHECK_STORAGE_KEY) ?? "";
      expect(rawCache).not.toContain("sk-test-key-0005");
      expect(rawCache).toContain(keyFingerprint("sk-test-key-0005"));

      expect(getStatus().keyValid).toBe(true);
    });

    it("force=true 绕过缓存重新请求", async () => {
      useKey("sk-test-key-0006");
      const fetchMock = vi.fn(async () => jsonResponse(200, { choices: [] }));
      vi.stubGlobal("fetch", fetchMock);
      vi.stubGlobal("window", { localStorage: local, sessionStorage: session });

      await probeKey();
      await probeKey();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const forced = await probeKey({ force: true });
      expect(forced.state).toBe("valid");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("401 → invalid（INVALID_KEY）；402 → invalid（NO_BALANCE）", async () => {
      useKey("sk-test-key-0007");
      vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
      vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(401)));
      const bad = await probeKey({ force: true });
      expect(bad.state).toBe("invalid");
      expect(bad.code).toBe("INVALID_KEY");
      expect(getStatus().keyValid).toBe(false);

      vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(402)));
      const poor = await probeKey({ force: true });
      expect(poor.state).toBe("invalid");
      expect(poor.code).toBe("NO_BALANCE");
    });

    it("429 / 网络异常 → error（无法确认，不等于 Key 无效）", async () => {
      useKey("sk-test-key-0008");
      vi.stubGlobal("window", { localStorage: local, sessionStorage: session });
      vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(429)));
      const limited = await probeKey({ force: true });
      expect(limited.state).toBe("error");
      expect(limited.code).toBe("RATE_LIMITED");

      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          throw new TypeError("Failed to fetch");
        }),
      );
      const offline = await probeKey({ force: true });
      expect(offline.state).toBe("error");
      expect(offline.code).toBe("NETWORK");
    });

    it("换了 Key 后旧缓存失效（按指纹重新探测）", async () => {
      useKey("sk-test-key-0009");
      const fetchMock = vi.fn(async () => jsonResponse(200, { choices: [] }));
      vi.stubGlobal("fetch", fetchMock);
      vi.stubGlobal("window", { localStorage: local, sessionStorage: session });

      await probeKey();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      useKey("sk-test-key-0010");
      const r = await probeKey();
      expect(r.state).toBe("valid");
      expect(r.cached).toBeUndefined();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
