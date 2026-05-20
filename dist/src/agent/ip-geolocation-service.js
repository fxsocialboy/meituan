import { z } from "zod";
import { getIpGeolocationConfig } from "../config/env.js";
import { fetchJson } from "../lib/http.js";
const ipGeolocationResponseSchema = z.object({
    city: z.string().optional(),
    region: z.string().optional(),
    district: z.string().optional(),
    country: z.string().optional(),
    lat: z.number(),
    lon: z.number(),
});
function buildDisplayName(payload) {
    const parts = [payload.city, payload.district ?? payload.region].filter(Boolean);
    return parts.length ? parts.join(" ") : undefined;
}
export async function getAuthorizedCoarseLocation() {
    const config = getIpGeolocationConfig();
    if (!config.enabled || !config.apiUrl) {
        return undefined;
    }
    try {
        const response = await fetchJson(config.apiUrl, {
            method: "GET",
            headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
            timeoutMs: config.timeoutMs,
        });
        const parsed = ipGeolocationResponseSchema.safeParse(response);
        if (!parsed.success) {
            return undefined;
        }
        const payload = parsed.data;
        const displayName = buildDisplayName(payload);
        if (!displayName) {
            return undefined;
        }
        return {
            queryText: displayName,
            displayName,
            city: payload.city,
            district: payload.district,
            province: payload.region,
            country: payload.country,
            coordinates: {
                lat: payload.lat,
                lng: payload.lon,
            },
            provider: config.provider,
            confidence: config.minConfidence,
            searchRadiusKm: config.defaultRadiusKm,
            source: "device",
        };
    }
    catch {
        return undefined;
    }
}
