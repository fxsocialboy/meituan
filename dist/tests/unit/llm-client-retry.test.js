import { beforeEach, describe, expect, it, vi } from "vitest";
const logEventMock = vi.fn();
const fetchMock = vi.fn();
vi.mock("../../src/config/env.js", () => ({
    getLlmConfig: () => ({
        provider: "openai",
        apiKey: "test-key",
        model: "gpt-test",
        baseUrl: "https://example.com",
    }),
}));
vi.mock("../../src/agent/logger.js", () => ({
    logEvent: (...args) => logEventMock(...args),
}));
describe("callLlm retry behavior", () => {
    beforeEach(() => {
        vi.resetModules();
        vi.clearAllMocks();
        vi.useFakeTimers();
        fetchMock.mockReset();
        vi.stubGlobal("fetch", fetchMock);
    });
    it("retries retryable failures and eventually succeeds", async () => {
        fetchMock
            .mockRejectedValueOnce(new Error("fetch failed"))
            .mockRejectedValueOnce(new Error("fetch failed"))
            .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                choices: [{ finish_reason: "stop", message: { content: "hello" } }],
            }),
        });
        const { callLlm } = await import("../../src/agent/llm-client.js");
        const promise = callLlm({
            system: "test",
            messages: [{ role: "user", content: "hi" }],
        });
        await vi.runAllTimersAsync();
        const result = await promise;
        expect(result.text).toBe("hello");
        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(logEventMock).toHaveBeenCalledWith(expect.objectContaining({
            eventType: "llm.retry",
        }));
    });
    it("does not retry non-retryable failures", async () => {
        fetchMock.mockResolvedValueOnce({
            ok: false,
            text: async () => "quota exceeded",
            status: 401,
        });
        const { callLlm } = await import("../../src/agent/llm-client.js");
        const promise = callLlm({
            system: "test",
            messages: [{ role: "user", content: "hi" }],
        });
        const assertion = expect(promise).rejects.toThrow("LLM service authentication or quota issue (auth_or_quota)");
        await vi.runAllTimersAsync();
        await assertion;
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it("aborts stalled requests and retries them as transient failures", async () => {
        fetchMock
            .mockImplementationOnce(async (_url, init) => new Promise((_, reject) => {
            init?.signal?.addEventListener("abort", () => {
                reject(init.signal?.reason ?? new Error("AbortError"));
            });
        }))
            .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                choices: [{ finish_reason: "stop", message: { content: "after-timeout" } }],
            }),
        });
        process.env.LLM_TIMEOUT_MS = "10";
        const { callLlm } = await import("../../src/agent/llm-client.js");
        const promise = callLlm({
            system: "test",
            messages: [{ role: "user", content: "hi" }],
        });
        await vi.runAllTimersAsync();
        const result = await promise;
        expect(result.text).toBe("after-timeout");
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(logEventMock).toHaveBeenCalledWith(expect.objectContaining({
            eventType: "llm.retry",
        }));
        delete process.env.LLM_TIMEOUT_MS;
    });
});
