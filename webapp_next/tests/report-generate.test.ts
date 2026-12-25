import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateReport, clipPrior, MAX_PRIOR_CHARS, type ReportInput } from "@/lib/report/generate";
import { REPORT_SECTIONS, getGroup } from "@/lib/report/sections";
import { __resetSettingsCacheForTest, saveSettings } from "@/lib/settings";
import type { Patent } from "@/lib/types";

const PATENTS: Patent[] = [
  {
    patent_number: "CN113698874A",
    title: "一种可降解压敏胶及一种可降解压敏胶带",
    assignee: "公司 A",
    snippet: "180 天降解率 ≥ 90%",
    publication_date: "2022-11-25",
    country: "CN",
    source: "local_cache",
    source_url: "https://patents.google.com/patent/CN113698874A/zh",
    retrieved_date: "2026-07-07",
    verified: true,
  },
];

const INPUT: ReportInput = { voc: "可降解压敏胶带", patents: PATENTS, lang: "zh" };

/** 某段的"完整"输出（包含该段应有的全部章节标题）。 */
function groupMarkdown(groupIndex: number): string {
  const g = getGroup(groupIndex);
  return g.sections
    .map((n) => {
      const s = REPORT_SECTIONS.find((x) => x.n === n);
      return `## ${n}. ${s?.title}\n\n第 ${n} 节正文，引用 ${PATENTS[0].patent_number}。`;
    })
    .join("\n\n");
}

function sseFor(text: string, chunkSize = 120): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < text.length; i += chunkSize) {
        const content = text.slice(i, i + chunkSize);
        c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`));
      }
      c.enqueue(enc.encode("data: [DONE]\n\n"));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function bodyOf(init: RequestInit): { messages: { role: string; content: string }[]; max_tokens: number } {
  return JSON.parse(init.body as string);
}

describe("4 段流式报告生成（lib/report/generate）", () => {
  beforeEach(() => {
    __resetSettingsCacheForTest();
    saveSettings({ apiKey: "sk-test-key", rememberKey: true });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    __resetSettingsCacheForTest();
  });

  it("顺序调用 4 次 LLM，每段只要求对应章节，拼出完整 18 节报告", async () => {
    const requests: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = bodyOf(init);
      const lastUser = [...body.messages].reverse().find((m) => m.role === "user")!;
      requests.push(lastUser.content);
      return sseFor(groupMarkdown(requests.length));
    });
    vi.stubGlobal("fetch", fetchMock);

    const events: string[] = [];
    const result = await generateReport(INPUT, {
      onGroupStart: (i) => events.push(`start:${i}`),
      onGroupEnd: (i, _t, complete) => events.push(`end:${i}:${complete}`),
    });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(events).toEqual([
      "start:1",
      "end:1:true",
      "start:2",
      "end:2:true",
      "start:3",
      "end:3:true",
      "start:4",
      "end:4:true",
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.groups).toHaveLength(4);
    expect(result.incomplete).toEqual([]);
    for (const s of REPORT_SECTIONS) {
      expect(result.markdown).toContain(`## ${s.n}. ${s.title}`);
    }
    // 每段指令不同：只输出该段章节
    expect(requests[0]).toContain("第 1–5 节");
    expect(requests[1]).toContain("第 6–8 节");
    expect(requests[2]).toContain("第 9–12 节");
    expect(requests[3]).toContain("第 13–18 节");
    // 第 2 段起带上已生成前文
    expect(requests[1]).toContain("## 已生成的前文");
    expect(requests[3]).toContain("第 5 节正文");
    // 每段 max_tokens = 2400
    expect(bodyOf(fetchMock.mock.calls[0][1] as RequestInit).max_tokens).toBe(2400);
  });

  it("段内缺少章节标题时自动续写一次（不重跑整段）", async () => {
    let call = 0;
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      call += 1;
      if (call === 1) {
        // 第 1 段只输出前两节 → 触发续写
        return sseFor("## 1. Executive Summary\n\n内容\n\n## 2. Project and Portfolio Intake\n\n内容");
      }
      if (call === 2) {
        // 续写返回剩余 3 节
        const body = bodyOf(init);
        expect(body.messages[body.messages.length - 1].content).toContain("## 3. VOC Translation");
        expect(body.messages[body.messages.length - 1].content).toContain("## 5. Evidence Mining Plan and Findings");
        return sseFor("## 3. VOC Translation\n\n内容\n\n## 4. CTQ Matrix\n\n内容\n\n## 5. Evidence Mining Plan and Findings\n\n内容");
      }
      return sseFor(groupMarkdown(call - 1)); // call 3 → 第2段, 4 → 第3段, 5 → 第4段
    });
    vi.stubGlobal("fetch", fetchMock);

    const retries: { index: number; attempt: number }[] = [];
    const result = await generateReport(INPUT, {
      onRetry: (info) => retries.push(info),
    });

    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(retries).toHaveLength(1);
    expect(retries[0].index).toBe(1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.incomplete).toEqual([]);
    expect(result.markdown).toContain("## 1. Executive Summary");
    expect(result.markdown).toContain("## 5. Evidence Mining Plan and Findings");
  });

  it("续写一次后仍不完整：保留文本并标记 incomplete（不抛错）", async () => {
    let call = 0;
    const fetchMock = vi.fn(async () => {
      call += 1;
      if (call <= 2) return sseFor("## 1. Executive Summary\n\n只有第一节");
      return sseFor(groupMarkdown(call - 1));
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateReport(INPUT, { startGroup: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.incomplete).toEqual([{ index: 1, missing: [2, 3, 4, 5] }]);
  });

  it("某段失败：返回 ok=false、failedGroup，已生成的前段保留", async () => {
    let call = 0;
    const fetchMock = vi.fn(async () => {
      call += 1;
      if (call === 1) return sseFor(groupMarkdown(1));
      if (call === 2) return new Response("upstream boom", { status: 500 });
      return sseFor(groupMarkdown(call));
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateReport(INPUT, {});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failedGroup).toBe(2);
    expect(result.error.code).toBe("LLM_HTTP");
    expect(result.groups[0]).toContain("## 5. Evidence Mining Plan and Findings");
    expect(result.groups[1]).toBe("");
    expect(fetchMock).toHaveBeenCalledTimes(2); // 第 3、4 段不再调用
  });

  it("重试单段：startGroup=2 + priorGroups 只调用第 2–4 段，前文保留", async () => {
    const prior = [groupMarkdown(1)];
    const seen: string[] = [];
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      seen.push(bodyOf(init).messages.find((m) => m.role === "user")!.content);
      return sseFor(groupMarkdown(seen.length + 1));
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateReport(INPUT, { startGroup: 2, priorGroups: prior });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(seen[0]).toContain("第 6–8 节");
    expect(seen[0]).toContain("## 已生成的前文");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.groups[0]).toBe(prior[0]);
    expect(result.markdown).toContain("## 1. Executive Summary");
    expect(result.markdown).toContain("## 18. Review Gates");
  });

  it("无 Key 时返回 ok=false 且错误码为 NO_API_KEY", async () => {
    __resetSettingsCacheForTest();
    saveSettings({ apiKey: "", rememberKey: true });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateReport(INPUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NO_API_KEY");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("已取消的 signal：直接返回 ABORTED，不发起请求", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateReport(INPUT, { signal: controller.signal });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("ABORTED");
      expect(result.failedGroup).toBe(1);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("clipPrior 超预算时保留最近部分", () => {
    const short = clipPrior(["a", "b"]);
    expect(short).toBe("a\n\nb");
    const long = clipPrior(["x".repeat(MAX_PRIOR_CHARS), "尾部内容"], 100);
    expect(long).toContain("前文过长");
    expect(long.endsWith("尾部内容")).toBe(true);
    expect(long.length).toBeLessThan(200);
  });
});
