import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
async function loadEnvModule(fileEnvContent) {
    vi.resetModules();
    vi.doMock("node:fs", async () => {
        const actual = await vi.importActual("node:fs");
        return {
            ...actual,
            existsSync: () => Boolean(fileEnvContent),
            readFileSync: () => fileEnvContent ?? "",
        };
    });
    return import("../../src/config/env.js");
}
describe("env config", () => {
    beforeEach(() => {
        vi.resetModules();
    });
    afterEach(() => {
        delete process.env.LLM_PROVIDER;
        delete process.env.LLM_API_KEY;
        delete process.env.LLM_MODEL;
        delete process.env.LLM_BASE_URL;
        delete process.env.OPENAI_API_KEY;
        delete process.env.OPENAI_MODEL;
        delete process.env.OPENAI_BASE_URL;
        delete process.env.ANTHROPIC_API_KEY;
        delete process.env.ANTHROPIC_MODEL;
        delete process.env.ANTHROPIC_BASE_URL;
        delete process.env.AGENDA_PROVIDER;
        delete process.env.AGENDA_API_URL;
        delete process.env.AGENDA_API_TOKEN;
        delete process.env.AGENDA_API_TIMEOUT_MS;
        delete process.env.IP_GEOLOCATION_ENABLED;
        delete process.env.IP_GEOLOCATION_PROVIDER;
        delete process.env.IP_GEOLOCATION_API_URL;
        delete process.env.IP_GEOLOCATION_API_KEY;
        delete process.env.IP_GEOLOCATION_TIMEOUT_MS;
        delete process.env.IP_GEOLOCATION_DEFAULT_RADIUS_KM;
        delete process.env.IP_GEOLOCATION_MIN_CONFIDENCE;
        vi.doUnmock("node:fs");
    });
    it("reads the API key from process env", async () => {
        process.env.ANTHROPIC_API_KEY = "test-key";
        process.env.ANTHROPIC_MODEL = "claude-sonnet-4-6";
        const { getAnthropicConfig, getLlmConfig, hasAnthropicApiKey, hasLlmApiKey } = await loadEnvModule();
        expect(hasAnthropicApiKey()).toBe(true);
        expect(hasLlmApiKey()).toBe(true);
        expect(getAnthropicConfig()).toMatchObject({
            apiKey: "test-key",
            model: "claude-sonnet-4-6",
        });
        expect(getLlmConfig()).toMatchObject({
            provider: "anthropic",
            apiKey: "test-key",
            model: "claude-sonnet-4-6",
        });
    });
    it("reads config from the local .env file", async () => {
        const { getAnthropicConfig } = await loadEnvModule("ANTHROPIC_API_KEY=file-key\nANTHROPIC_MODEL=claude-opus-4-7\nANTHROPIC_BASE_URL=https://example.test\n");
        expect(getAnthropicConfig()).toEqual({
            apiKey: "file-key",
            model: "claude-opus-4-7",
            baseUrl: "https://example.test",
        });
    });
    it("supports an OpenAI-compatible provider config", async () => {
        process.env.LLM_PROVIDER = "openai";
        process.env.LLM_API_KEY = "openai-key";
        process.env.LLM_MODEL = "gpt-5.4";
        process.env.LLM_BASE_URL = "https://api.gateway.test";
        const { getLlmConfig, hasLlmApiKey } = await loadEnvModule();
        expect(hasLlmApiKey()).toBe(true);
        expect(getLlmConfig()).toEqual({
            provider: "openai",
            apiKey: "openai-key",
            model: "gpt-5.4",
            baseUrl: "https://api.gateway.test",
        });
    });
    it("throws when the API key is missing", async () => {
        const { getAnthropicConfig, getLlmConfig, hasAnthropicApiKey, hasLlmApiKey } = await loadEnvModule();
        expect(hasAnthropicApiKey()).toBe(false);
        expect(hasLlmApiKey()).toBe(false);
        expect(() => getAnthropicConfig()).toThrow("Missing ANTHROPIC_API_KEY");
        expect(() => getLlmConfig()).toThrow("Missing OPENAI_API_KEY or LLM_API_KEY");
    });
    it("reads agenda provider config from env", async () => {
        process.env.AGENDA_PROVIDER = "external-api";
        process.env.AGENDA_API_URL = "https://agenda.example.test";
        process.env.AGENDA_API_TOKEN = "agenda-token";
        process.env.AGENDA_API_TIMEOUT_MS = "7000";
        const { getAgendaProviderConfig } = await loadEnvModule();
        expect(getAgendaProviderConfig()).toEqual({
            mode: "external-api",
            apiUrl: "https://agenda.example.test",
            apiToken: "agenda-token",
            timeoutMs: 7000,
        });
    });
    it("reads ip geolocation config from env", async () => {
        process.env.IP_GEOLOCATION_ENABLED = "true";
        process.env.IP_GEOLOCATION_PROVIDER = "ipapi";
        process.env.IP_GEOLOCATION_API_URL = "https://geo.example.test";
        process.env.IP_GEOLOCATION_API_KEY = "geo-token";
        process.env.IP_GEOLOCATION_TIMEOUT_MS = "2500";
        process.env.IP_GEOLOCATION_DEFAULT_RADIUS_KM = "9";
        process.env.IP_GEOLOCATION_MIN_CONFIDENCE = "0.6";
        const { getIpGeolocationConfig } = await loadEnvModule();
        expect(getIpGeolocationConfig()).toEqual({
            enabled: true,
            provider: "ipapi",
            apiUrl: "https://geo.example.test",
            apiKey: "geo-token",
            timeoutMs: 2500,
            defaultRadiusKm: 9,
            minConfidence: 0.6,
        });
    });
});
