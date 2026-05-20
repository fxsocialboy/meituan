import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/config/env.js", () => ({
    getIpGeolocationConfig: vi.fn(() => ({
        enabled: true,
        provider: "ipapi",
        apiUrl: "https://geo.example.test",
        apiKey: "geo-token",
        timeoutMs: 2500,
        defaultRadiusKm: 9,
        minConfidence: 0.6,
    })),
}));
vi.mock("../../src/lib/http.js", () => ({
    fetchJson: vi.fn(),
}));
import { fetchJson } from "../../src/lib/http.js";
import { getAuthorizedCoarseLocation } from "../../src/agent/ip-geolocation-service.js";
const mockedFetchJson = vi.mocked(fetchJson);
describe("ip geolocation service", () => {
    it("maps a successful response to device location", async () => {
        mockedFetchJson.mockReset();
        mockedFetchJson.mockResolvedValueOnce({
            city: "北京",
            district: "海淀区",
            region: "北京",
            country: "中国",
            lat: 39.98,
            lon: 116.31,
        });
        const result = await getAuthorizedCoarseLocation();
        expect(result).toMatchObject({
            displayName: "北京 海淀区",
            provider: "ipapi",
            confidence: 0.6,
            searchRadiusKm: 9,
            source: "device",
        });
        expect(result?.coordinates).toEqual({ lat: 39.98, lng: 116.31 });
    });
    it("returns undefined when the response is incomplete", async () => {
        mockedFetchJson.mockReset();
        mockedFetchJson.mockResolvedValueOnce({ city: "北京" });
        await expect(getAuthorizedCoarseLocation()).resolves.toBeUndefined();
    });
});
