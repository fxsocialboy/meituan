import { describe, expect, it } from "vitest";
import { selectPlanStructure } from "../../src/agent/plan-structure.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { mockActivities } from "../../src/providers/mock-data.js";
const baseLocation = {
    queryText: "Beijing Haidian",
    displayName: "Beijing Haidian",
    city: "Beijing",
    district: "Haidian",
    province: "Beijing",
    country: "China",
    coordinates: { lat: 39.9854, lng: 116.3055 },
    provider: "mock",
    confidence: 0.95,
    searchRadiusKm: 5,
    source: "geocoded",
};
function buildIntent(input) {
    return parsedIntentSchema.parse({
        request: {
            requestId: "req-structure",
            rawText: "今天下午去附近玩",
            scenarioHint: "friends",
            locationText: "Beijing Haidian",
            location: baseLocation,
            preferredStartTime: "14:00",
            durationHours: 4,
            maxDistanceKm: 5,
            budgetLevel: "medium",
            weatherPreference: "flexible",
            celebrationType: "none",
            mobilityNeeds: [],
            mealCategories: [],
            activityCategories: [],
            planStructurePreference: "either",
            hardConstraints: [],
            softPreferences: [],
            status: "received",
            ...(input?.request ?? {}),
        },
        outingMode: input?.outingMode ?? "friends",
        groupProfile: {
            groupType: input?.outingMode ?? "friends",
            adults: 2,
            children: 0,
            childAges: [],
            dietaryNotes: [],
            socialNotes: [],
            ...(input?.groupProfile ?? {}),
        },
        keywords: input?.keywords ?? [],
        optionalAddOns: [],
        needsReview: false,
    });
}
describe("selectPlanStructure", () => {
    it("keeps a compact single-activity structure for short windows", () => {
        const intent = buildIntent({
            request: {
                durationHours: 3,
            },
        });
        const decision = selectPlanStructure(intent, [mockActivities.find((item) => item.activityId === "activity_friends_citywalk")]);
        expect(decision.template).toBe("single_activity_then_meal");
    });
    it("prefers a long-activity structure for elastic core activities in medium-long windows", () => {
        const intent = buildIntent({
            request: {
                durationHours: 5,
                activityCategories: ["exhibition"],
            },
        });
        const decision = selectPlanStructure(intent, [mockActivities.find((item) => item.activityId === "activity_friends_gallery")]);
        expect(decision.template).toBe("long_activity_then_meal");
        expect(decision.primaryActivityStrategy).toBe("stretch");
    });
    it("keeps a rigid movie on a stable single-mainline structure in longer windows", () => {
        const intent = buildIntent({
            outingMode: "couple",
            groupProfile: {
                groupType: "couple",
            },
            request: {
                scenarioHint: "couple",
                durationHours: 6,
                activityCategories: ["movie"],
            },
        });
        const decision = selectPlanStructure(intent, [mockActivities.find((item) => item.activityId === "activity_couple_movie_cinema")]);
        expect(decision.template).toBe("single_activity_then_meal");
        expect(decision.primaryActivityStrategy).toBe("fixed");
    });
    it("keeps a medium outing window on a base mainline even when the user asks for richer planning", () => {
        const intent = buildIntent({
            request: {
                durationHours: 5,
                rawText: "今天下午去附近玩，多安排几个活动，丰富一点",
            },
            keywords: ["多安排几个活动"],
        });
        const decision = selectPlanStructure(intent, [mockActivities.find((item) => item.activityId === "activity_friends_citywalk")]);
        expect(decision.wantsMultipleActivities).toBe(true);
        expect(["single_activity_then_meal", "long_activity_then_meal"]).toContain(decision.template);
    });
    it("does not force a post-meal activity template for a medium window follow-up request", () => {
        const intent = buildIntent({
            request: {
                durationHours: 5,
                rawText: "今天下午去附近玩，吃完饭后再逛一下",
            },
            keywords: ["饭后再逛"],
        });
        const decision = selectPlanStructure(intent, [mockActivities.find((item) => item.activityId === "activity_friends_citywalk")]);
        expect(["single_activity_then_meal", "long_activity_then_meal"]).toContain(decision.template);
    });
});
