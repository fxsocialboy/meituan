import { describe, expect, it } from "vitest";
import { applyPreferenceDefaults, buildPreferencePromptBlock, buildPreferenceSummary } from "../../src/agent/preference-engine.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { requestLifecycleAggregateSchema } from "../../src/domain/lifecycle.js";
const intent = parsedIntentSchema.parse({
    request: {
        requestId: "req-pref",
        rawText: "今天下午和对象出去玩",
        scenarioHint: "couple",
        preferredStartTime: "14:00",
        durationHours: 5,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "flexible",
        celebrationType: "none",
        mobilityNeeds: [],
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
    keywords: ["约会"],
    optionalAddOns: [],
    needsReview: false,
});
describe("preference engine", () => {
    it("derives reusable preferences and applies only missing defaults", () => {
        const history = [
            requestLifecycleAggregateSchema.parse({
                requestId: "req-old",
                intent,
                lifecycleState: "evaluated",
                plans: [
                    {
                        planId: "couple_activity_couple_art_cafe_restaurant_couple_bistro_primary",
                        title: "陶艺 + 晚餐",
                        steps: [
                            {
                                stepId: "step-activity",
                                stepType: "activity",
                                targetId: "activity_couple_art_cafe",
                                targetName: "Moonlight Pottery Studio",
                                startTime: "15:00",
                                endTime: "16:30",
                                notes: [],
                            },
                            {
                                stepId: "step-meal",
                                stepType: "meal",
                                targetId: "restaurant_couple_bistro",
                                targetName: "Olive Terrace Wine-Free Kitchen",
                                startTime: "17:00",
                                endTime: "18:30",
                                notes: [],
                            },
                        ],
                        suitabilityScore: 92,
                        fallbackLevel: "primary",
                        reservationNeeded: false,
                        shareMessage: "share",
                        rationale: "fit",
                        fitSummary: [],
                        recommendedAddOns: ["gift"],
                        executionPreview: [],
                        executionReminders: [],
                        notes: [],
                    },
                ],
                feedback: {
                    requestId: "req-old",
                    planId: "couple_activity_couple_art_cafe_restaurant_couple_bistro_primary",
                    overallRating: 5,
                    wouldReuse: true,
                    liked: ["quiet_dinner"],
                    disliked: [],
                    stepFeedback: [],
                    budgetFit: "good",
                    pacingFit: "good",
                    weatherFit: "good",
                    mobilityFit: "good",
                    addOnFeedback: [{ addon: "gift", rating: 5, note: "great" }],
                    normalizedSignals: ["prefer_quiet_dinner"],
                    freeformNotes: "great",
                    createdAt: new Date().toISOString(),
                },
                preferenceSnapshot: undefined,
                tripEvents: [],
                executionSummary: undefined,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            }),
        ];
        const summary = buildPreferenceSummary(history);
        const effectiveIntent = applyPreferenceDefaults(intent, summary);
        const promptBlock = buildPreferencePromptBlock(summary);
        expect(summary.preferredAddOns).toContain("gift");
        expect(summary.preferredCuisines).toContain("Olive Terrace Wine-Free Kitchen");
        expect(summary.preferredActivityTypes).toContain("Moonlight Pottery Studio");
        expect(effectiveIntent.optionalAddOns).toContain("gift");
        expect(effectiveIntent.request.weatherPreference).toBe("flexible");
        expect(promptBlock).toContain("preferred add-ons: gift");
        expect(promptBlock).toContain("positive signals: quiet_dinner, prefer_quiet_dinner");
    });
    it("does not inject stroller-friendly from history unless the new request explicitly asks for it", () => {
        const summary = {
            preferredActivityTypes: [],
            preferredCuisines: [],
            avoidedActivityTypes: [],
            avoidedCuisines: [],
            preferredAddOns: [],
            dislikedAddOns: [],
            preferredBudgetLevel: undefined,
            preferredWeatherPreference: undefined,
            mobilityDefaults: ["stroller-friendly"],
            queueTolerance: "medium",
            positiveSignals: [],
            negativeSignals: [],
        };
        const effectiveIntent = applyPreferenceDefaults(intent, summary);
        expect(effectiveIntent.request.mobilityNeeds).toEqual([]);
    });
});
