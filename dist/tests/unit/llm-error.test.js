import { describe, expect, it } from "vitest";
import { normalizeLlmError } from "../../src/agent/llm-error.js";
describe("normalizeLlmError", () => {
    it("classifies fetch failed as retryable transient network", () => {
        const result = normalizeLlmError(new Error("fetch failed"));
        expect(result.category).toBe("transient_network");
        expect(result.retryable).toBe(true);
    });
    it("classifies upstream_error as retryable upstream service failure", () => {
        const result = normalizeLlmError(new Error("OpenAI-compatible LLM request failed: 550 upstream_error"));
        expect(result.category).toBe("upstream_service");
        expect(result.retryable).toBe(true);
    });
    it("classifies quota issues as non-retryable auth or quota", () => {
        const result = normalizeLlmError(new Error("401 quota exceeded"));
        expect(result.category).toBe("auth_or_quota");
        expect(result.retryable).toBe(false);
    });
});
