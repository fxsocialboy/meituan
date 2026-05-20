import { describe, expect, it } from "vitest";
import { buildDemoScenario } from "../../src/demo/scenarios.js";
describe("demo scenarios", () => {
    it("builds a family demo with a primary and fallback plan", () => {
        const scenario = buildDemoScenario("family");
        expect(scenario.intent.request.requestId).toContain("demo-family-");
        expect(scenario.intent.groupProfile.children).toBe(1);
        expect(scenario.plans).toHaveLength(2);
        expect(scenario.plans[0]?.fallbackLevel).toBe("primary");
        expect(scenario.plans[1]?.fallbackLevel).toBe("fallback");
        expect(scenario.selectedAddOns).toEqual(["cake"]);
    });
    it("builds a friends demo with queue-aware default add-ons", () => {
        const scenario = buildDemoScenario("friends");
        expect(scenario.intent.groupProfile.adults).toBe(4);
        expect(scenario.intent.request.queueTolerance).toBe("low");
        expect(scenario.plans[0]?.title).toContain("展览");
        expect(scenario.selectedAddOns).toEqual(["flowers"]);
    });
});
