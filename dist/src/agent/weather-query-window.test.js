import { describe, expect, it } from "vitest";
import { buildWeatherQueryWindow } from "./weather-query-window.js";
function buildIntent(rawText, preferredStartTime, durationHours) {
    return {
        request: {
            requestId: "req-weather",
            rawText,
            status: "received",
            scenarioHint: "friends",
            locationText: "上海市闵行区吴泾宝龙广场",
            location: {
                queryText: "上海市闵行区吴泾宝龙广场",
                displayName: "吴泾宝龙广场",
                city: "上海市",
                district: "闵行区",
                province: "上海市",
                country: "中国",
                coordinates: { lat: 31.038053, lng: 121.45113 },
                provider: "amap",
                confidence: 0.9,
                searchRadiusKm: 5,
                source: "geocoded",
            },
            preferredStartTime,
            durationHours,
            durationConstraintMode: "strict",
            durationToleranceHours: 0,
            maxDistanceKm: 5,
            budgetLevel: "medium",
            weatherPreference: "flexible",
            celebrationType: "none",
            mobilityNeeds: [],
            mealCategories: ["unspecified"],
            activityCategories: ["unspecified"],
            planStructurePreference: "either",
            hardConstraints: [],
            softPreferences: [],
            arrivalBufferMinutes: 15,
            mealBufferMinutes: 20,
            queueTolerance: "medium",
            transitPreference: "flexible",
        },
        outingMode: "friends",
        groupProfile: {
            groupType: "friends",
            adults: 2,
            children: 0,
            childAges: [],
            dietaryNotes: [],
            socialNotes: [],
        },
        keywords: [],
        optionalAddOns: [],
        needsReview: false,
    };
}
describe("buildWeatherQueryWindow", () => {
    it("uses explicit start time and duration for today", () => {
        const window = buildWeatherQueryWindow(buildIntent("今天下午两点到六点出去玩", "14:00", 4));
        expect(window.dayOffset).toBe(0);
        expect(window.startTime).toBe("14:00");
        expect(window.endTime).toBe("18:00");
    });
    it("recognizes tomorrow requests", () => {
        const window = buildWeatherQueryWindow(buildIntent("明天下午去附近玩", "14:00", 4));
        expect(window.dayOffset).toBe(1);
        expect(window.label).toContain("tomorrow");
    });
    it("falls back to coarse afternoon time when exact start is absent", () => {
        const window = buildWeatherQueryWindow(buildIntent("今天下午去附近玩"));
        expect(window.dayOffset).toBe(0);
        expect(window.startTime).toBe("14:00");
    });
});
