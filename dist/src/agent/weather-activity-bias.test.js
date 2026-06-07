import { describe, expect, it } from "vitest";
import { resolveActivityPlanningBias } from "./weather-activity-bias.js";
describe("resolveActivityPlanningBias", () => {
    const rainyContext = {
        weatherCondition: "rainy",
        outdoorSuitability: "bad",
        weatherPlanningBias: "indoor",
        source: "amap-live",
        degraded: false,
        summary: "rainy weather favors indoor planning",
    };
    const sunnyContext = {
        weatherCondition: "sunny",
        outdoorSuitability: "good",
        weatherPlanningBias: "outdoor",
        source: "amap-live",
        degraded: false,
        summary: "pleasant sunny weather supports outdoor planning",
    };
    it("keeps explicit indoor preference over sunny weather", () => {
        const bias = resolveActivityPlanningBias("indoor", sunnyContext);
        expect(bias.mode).toBe("favor_indoor");
        expect(bias.explicitPreferenceApplied).toBe(true);
    });
    it("keeps explicit outdoor preference over rainy weather", () => {
        const bias = resolveActivityPlanningBias("outdoor", rainyContext);
        expect(bias.mode).toBe("favor_outdoor");
        expect(bias.explicitPreferenceApplied).toBe(true);
    });
    it("uses weather-driven indoor bias for flexible requests in bad weather", () => {
        const bias = resolveActivityPlanningBias("flexible", rainyContext);
        expect(bias.mode).toBe("favor_indoor");
        expect(bias.penalizeOutdoor).toBe(true);
    });
    it("uses weather-driven outdoor bias for flexible requests in good weather", () => {
        const bias = resolveActivityPlanningBias("flexible", sunnyContext);
        expect(bias.mode).toBe("favor_outdoor");
        expect(bias.promoteOutdoor).toBe(true);
    });
});
