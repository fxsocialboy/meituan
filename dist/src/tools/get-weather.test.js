import { describe, expect, it } from "vitest";
import { mapWeatherSignal, resolveEffectiveWeatherPreference } from "./get-weather.js";
describe("mapWeatherSignal", () => {
    it("maps rainy weather to indoor bias", () => {
        const signal = mapWeatherSignal({
            weatherText: "小雨",
            temperature: 22,
            windPower: 2,
        });
        expect(signal.weatherCondition).toBe("rainy");
        expect(signal.weatherPlanningBias).toBe("indoor");
        expect(signal.outdoorSuitability).toBe("bad");
    });
    it("maps sunny weather to outdoor bias", () => {
        const signal = mapWeatherSignal({
            weatherText: "晴",
            temperature: 25,
            windPower: 2,
        });
        expect(signal.weatherCondition).toBe("sunny");
        expect(signal.weatherPlanningBias).toBe("outdoor");
        expect(signal.outdoorSuitability).toBe("good");
    });
    it("maps hot weather to indoor bias even without rain", () => {
        const signal = mapWeatherSignal({
            weatherText: "多云",
            temperature: 35,
            windPower: 2,
        });
        expect(signal.weatherCondition).toBe("hot");
        expect(signal.weatherPlanningBias).toBe("indoor");
    });
});
describe("resolveEffectiveWeatherPreference", () => {
    const rainyContext = {
        weatherCondition: "rainy",
        outdoorSuitability: "bad",
        weatherPlanningBias: "indoor",
        source: "amap-live",
        degraded: false,
        summary: "rainy weather favors indoor planning",
    };
    it("keeps explicit indoor preference over auto weather bias", () => {
        expect(resolveEffectiveWeatherPreference("indoor", rainyContext)).toBe("indoor");
    });
    it("keeps explicit outdoor preference over auto weather bias", () => {
        expect(resolveEffectiveWeatherPreference("outdoor", rainyContext)).toBe("outdoor");
    });
    it("uses weather bias when the request is flexible", () => {
        expect(resolveEffectiveWeatherPreference("flexible", rainyContext)).toBe("indoor");
    });
});
