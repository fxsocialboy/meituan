import { logEvent } from "../agent/logger.js";
import { hasAmapApiKey, getVenueProviderConfig } from "../config/env.js";
import { fetchJson } from "../lib/http.js";
function parseTemp(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}
function parseWindPower(value) {
    if (!value) {
        return undefined;
    }
    const matched = value.match(/\d+/u);
    return matched ? Number(matched[0]) : undefined;
}
function toLowerText(...parts) {
    return parts.filter(Boolean).join(" ").toLowerCase();
}
export function mapWeatherSignal(input) {
    const text = toLowerText(input.weatherText);
    const temperature = input.temperature;
    const windPower = input.windPower;
    if (/雷|暴雨|storm|thunder/u.test(text)) {
        return {
            weatherCondition: "storm",
            outdoorSuitability: "bad",
            weatherPlanningBias: "indoor",
            summary: "stormy weather favors indoor planning",
        };
    }
    if (/雨|shower|rain/u.test(text)) {
        return {
            weatherCondition: "rainy",
            outdoorSuitability: "bad",
            weatherPlanningBias: "indoor",
            summary: "rainy weather favors indoor planning",
        };
    }
    if (temperature !== undefined && temperature >= 33) {
        return {
            weatherCondition: "hot",
            outdoorSuitability: "bad",
            weatherPlanningBias: "indoor",
            summary: "hot weather favors indoor planning",
        };
    }
    if (temperature !== undefined && temperature <= 5) {
        return {
            weatherCondition: "cold",
            outdoorSuitability: "bad",
            weatherPlanningBias: "indoor",
            summary: "cold weather favors indoor planning",
        };
    }
    if (windPower !== undefined && windPower >= 6) {
        return {
            weatherCondition: "windy",
            outdoorSuitability: "bad",
            weatherPlanningBias: "indoor",
            summary: "windy weather favors indoor planning",
        };
    }
    if (/晴|sunny/u.test(text)) {
        return {
            weatherCondition: "sunny",
            outdoorSuitability: "good",
            weatherPlanningBias: "outdoor",
            summary: "pleasant sunny weather supports outdoor planning",
        };
    }
    if (/多云|阴|cloud/u.test(text)) {
        return {
            weatherCondition: "cloudy",
            outdoorSuitability: "neutral",
            weatherPlanningBias: "flexible",
            summary: "cloudy weather keeps indoor and outdoor options flexible",
        };
    }
    return {
        weatherCondition: "unknown",
        outdoorSuitability: "neutral",
        weatherPlanningBias: "flexible",
        summary: "weather signal is unclear, keep planning flexible",
    };
}
function buildDegradedContext(reason) {
    return {
        weatherCondition: "unknown",
        outdoorSuitability: "neutral",
        weatherPlanningBias: "flexible",
        source: "degraded",
        degraded: true,
        summary: reason,
    };
}
function buildWeatherCity(intent) {
    return intent.request.location?.district ?? intent.request.location?.city ?? intent.request.locationText;
}
export function resolveEffectiveWeatherPreference(explicitPreference, weatherContext) {
    if (explicitPreference === "indoor" || explicitPreference === "outdoor") {
        return explicitPreference;
    }
    if (!weatherContext) {
        return explicitPreference;
    }
    return weatherContext.weatherPlanningBias;
}
export async function getWeatherPlanningContext(intent, queryWindow) {
    if (!hasAmapApiKey()) {
        return buildDegradedContext("weather lookup unavailable without AMAP_API_KEY");
    }
    const city = buildWeatherCity(intent);
    if (!city) {
        return buildDegradedContext("weather lookup skipped because location is unresolved");
    }
    const config = getVenueProviderConfig();
    try {
        if (queryWindow.dayOffset === 0) {
            const response = await fetchJson("https://restapi.amap.com/v3/weather/weatherInfo", {
                query: {
                    key: config.amapApiKey,
                    city,
                    extensions: "base",
                    output: "JSON",
                },
                headers: {
                    Accept: "application/json",
                },
                timeoutMs: 5000,
            });
            const live = response.lives?.[0];
            const signal = mapWeatherSignal({
                weatherText: live?.weather,
                temperature: parseTemp(live?.temperature),
                windPower: parseWindPower(live?.windpower),
            });
            logEvent({
                component: "weather-service",
                eventType: "provider.result",
                requestId: intent.request.requestId,
                payload: {
                    mode: "live",
                    city,
                    queryWindow,
                    live,
                    signal,
                },
            });
            return {
                ...signal,
                source: "amap-live",
                degraded: false,
            };
        }
        const response = await fetchJson("https://restapi.amap.com/v3/weather/weatherInfo", {
            query: {
                key: config.amapApiKey,
                city,
                extensions: "all",
                output: "JSON",
            },
            headers: {
                Accept: "application/json",
            },
            timeoutMs: 5000,
        });
        const cast = response.forecasts?.[0]?.casts?.[1] ?? response.forecasts?.[0]?.casts?.[0];
        const signal = mapWeatherSignal({
            weatherText: `${cast?.dayweather ?? ""} ${cast?.nightweather ?? ""}`,
            temperature: parseTemp(cast?.daytemp),
            windPower: parseWindPower(cast?.daypower),
        });
        logEvent({
            component: "weather-service",
            eventType: "provider.result",
            requestId: intent.request.requestId,
            payload: {
                mode: "forecast",
                city,
                queryWindow,
                cast,
                signal,
            },
        });
        return {
            ...signal,
            source: "amap-forecast",
            degraded: false,
        };
    }
    catch (error) {
        logEvent({
            component: "weather-service",
            eventType: "provider.error",
            requestId: intent.request.requestId,
            payload: {
                city,
                queryWindow,
                error,
            },
        });
        return buildDegradedContext("weather lookup failed, falling back to user weather preference");
    }
}
