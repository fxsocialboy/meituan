import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
import { callLlm } from "../../src/agent/llm-client.js";
import { generatePlans } from "../../src/agent/planner.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
const mockedCallLlm = vi.mocked(callLlm);
const baseIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-phase2-planner",
        rawText: "Tonight at 7pm for 2 hours, couple outing near Beijing Haidian, walk first then dinner",
        scenarioHint: "couple",
        locationText: "Beijing Haidian",
        location: {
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
        },
        preferredStartTime: "19:00",
        durationHours: 2,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "flexible",
        celebrationType: "none",
        mobilityNeeds: [],
        mealCategories: ["bbq"],
        activityCategories: ["walk"],
        planStructurePreference: "activity_then_meal",
        hardConstraints: [],
        softPreferences: [],
        status: "received",
    },
    outingMode: "couple",
    groupProfile: {
        groupType: "couple",
        adults: 2,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: [],
    },
    keywords: ["bbq", "walk"],
    optionalAddOns: [],
    needsReview: false,
});
describe("planner phase 2 guards", () => {
    it("drops plans that reference unknown core candidate ids instead of crashing", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "Broken plan",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "amap-activity-SJTU-MINHANG-CAMPUS-WALK",
                                startTime: "19:00",
                                endTime: "19:45",
                                notes: [],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_couple_bistro",
                                startTime: "20:00",
                                endTime: "21:00",
                                notes: [],
                            },
                        ],
                        notes: ["should be dropped"],
                    },
                    {
                        title: "Valid fallback",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_couple_art_cafe",
                                startTime: "19:00",
                                endTime: "20:15",
                                notes: [],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_couple_bistro",
                                startTime: "20:30",
                                endTime: "21:30",
                                notes: [],
                            },
                        ],
                        notes: ["should survive"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [
                {
                    type: "text",
                    text: JSON.stringify({
                        plans: [
                            {
                                title: "Broken plan",
                                steps: [
                                    { stepType: "activity", targetId: "amap-activity-SJTU-MINHANG-CAMPUS-WALK", startTime: "19:00", endTime: "19:45", notes: [] },
                                    { stepType: "meal", targetId: "restaurant_couple_bistro", startTime: "20:00", endTime: "21:00", notes: [] },
                                ],
                                notes: ["should be dropped"],
                            },
                            {
                                title: "Valid fallback",
                                steps: [
                                    { stepType: "activity", targetId: "activity_couple_art_cafe", startTime: "19:00", endTime: "20:15", notes: [] },
                                    { stepType: "meal", targetId: "restaurant_couple_bistro", startTime: "20:30", endTime: "21:30", notes: [] },
                                ],
                                notes: ["should survive"],
                            },
                        ],
                    }),
                    citations: null,
                },
            ],
        });
        const plans = await generatePlans(baseIntent);
        expect(plans).toHaveLength(1);
        expect(plans[0].title).toBe("Valid fallback");
        expect(plans[0].steps.some((step) => step.targetId === "amap-activity-SJTU-MINHANG-CAMPUS-WALK")).toBe(false);
    });
});
