import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEEPSEEK_ENDPOINT, streamChat, testConnection } from "@/lib/llm";
import { __resetSettingsCacheForTest, saveSettings } from "@/lib/settings";

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

async function consume(gen: AsyncGenerator<string>): Promise<string> {
  let out = "";
  for await (const piece of gen) out += piece;
  return out;
}

describe("DeepSeek 客户端（lib/llm）", () => {
  beforeEach(() => {
    __resetSettingsCacheForTest();
    saveSettings({ apiKey: "sk-test-key", rememberKey: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    __resetSettingsCacheForTest();
  });

  it("解析 SSE 流并逐 chunk 产出内容；请求发往 DeepSeek 且带 Bearer Key", async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"从客户"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"一个VOC"}}]}\n\ndata: [DONE]\n\n',
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(consume(streamChat([{ role: "user", content: "hi" }]))).resolves.toBe("从客户一个VOC");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(DEEPSEEK_ENDPOINT);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-test-key");
    const body = JSON.parse(init.body as string);
    expect(body.stream).toBe(true);
    expect(body.model).toBe("deepseek-chat");
  });

  it("401 → BAD_API_KEY（不可重试）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":{"message":"bad key"}}', { status: 401 })));
    const task = consume(streamChat([{ role: "user", content: "hi" }]));
    await expect(task).rejects.toMatchObject({ code: "BAD_API_KEY", retryable: false });
  });

  it("429 → RATE_LIMITED（可重试）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 429 })));
    const task = consume(streamChat([{ role: "user", content: "hi" }]));
    await expect(task).rejects.toMatchObject({ code: "RATE_LIMITED", retryable: true });
  });

  it("无 Key → NO_API_KEY", async () => {
    __resetSettingsCacheForTest();
    saveSettings({ apiKey: "" });
    const task = consume(streamChat([{ role: "user", content: "hi" }]));
    await expect(task).rejects.toMatchObject({ code: "NO_API_KEY" });
  });

  it("网络异常 → NETWORK（可重试）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    const task = consume(streamChat([{ role: "user", content: "hi" }]));
    await expect(task).rejects.toMatchObject({ code: "NETWORK", retryable: true });
  });

  it("testConnection：200 → ok；401 → fail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await expect(testConnection("sk-any")).resolves.toMatchObject({ ok: true });

    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    const r = await testConnection("sk-bad");
    expect(r.ok).toBe(false);
    expect(r.message).toContain("401");

    await expect(testConnection("  ")).resolves.toMatchObject({ ok: false });
  });
});
