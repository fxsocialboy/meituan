import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const envPath = "/Users/bytedance/MTHackson/.env";
async function loadEnvModule() {
    vi.resetModules();
    return import("../../src/config/env.js");
}
describe("env config", () => {
    beforeEach(() => {
        vi.resetModules();
    });
    afterEach(async () => {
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
        const { existsSync } = await import("node:fs");
        if (existsSync(envPath)) {
            const { unlinkSync } = await import("node:fs");
            unlinkSync(envPath);
        }
    });
    it("reads the API key from process env", async () => {
        process.env.ANTHROPIC_API_KEY = "test-key";
        const { getAnthropicConfig, hasAnthropicApiKey } = await loadEnvModule();
        expect(hasAnthropicApiKey()).toBe(true);
        expect(getAnthropicConfig()).toMatchObject({
            apiKey: "test-key",
            model: "claude-sonnet-4-6",
        });
    });
    it("reads config from the local .env file", async () => {
        const { writeFileSync } = await import("node:fs");
        writeFileSync(envPath, "ANTHROPIC_API_KEY=file-key\nANTHROPIC_MODEL=claude-opus-4-7\nANTHROPIC_BASE_URL=https://example.test\n");
        const { getAnthropicConfig } = await loadEnvModule();
        expect(getAnthropicConfig()).toEqual({
            apiKey: "file-key",
            model: "claude-opus-4-7",
            baseUrl: "https://example.test",
        });
    });
    it("throws when the API key is missing", async () => {
        const { getAnthropicConfig, hasAnthropicApiKey } = await loadEnvModule();
        expect(hasAnthropicApiKey()).toBe(false);
        expect(() => getAnthropicConfig()).toThrow("Missing ANTHROPIC_API_KEY");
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
