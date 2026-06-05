import { describe, expect, it } from "vitest";
import { calibratePlanJudgement } from "../../src/agent/plan-judgement-calibration.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { preJudgeEvidenceSchema } from "../../src/domain/plan-prejudge.js";
const baseIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-calibration",
        rawText: "今天下午两点到六点我和女朋友去吴泾宝龙广场看电影吃火锅",
        scenarioHint: "couple",
        locationText: "吴泾宝龙广场",
        location: {
            queryText: "吴泾宝龙广场",
            displayName: "吴泾宝龙广场",
            city: "上海",
            district: "闵行",
            province: "上海",
            country: "中国",
            coordinates: { lat: 31.0, lng: 121.0 },
            provider: "mock",
            confidence: 0.9,
            searchRadiusKm: 5,
            source: "geocoded",
        },
        preferredStartTime: "14:00",
        durationHours: 4,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "indoor",
        celebrationType: "none",
        mobilityNeeds: [],
        mealCategories: ["hotpot"],
        activityCategories: ["movie"],
        planStructurePreference: "activity_then_meal",
        hardConstraints: [],
        softPreferences: [],
        arrivalBufferMinutes: 15,
        mealBufferMinutes: 20,
        queueTolerance: "medium",
        transitPreference: "walk",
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
    keywords: ["电影", "火锅"],
    optionalAddOns: [],
    needsReview: false,
});
const basePlan = planCandidateSchema.parse({
    planId: "plan-cali",
    title: "Mall walk + fast meal",
    suitabilityScore: 70,
    fallbackLevel: "primary",
    reservationNeeded: false,
    shareMessage: "share",
    rationale: "rationale",
    fitSummary: [],
    recommendedAddOns: [],
    executionPreview: [],
    executionReminders: [],
    operationalRiskLevel: "low",
    fallbackStrategySummary: [],
    readyToGoChecklist: [],
    executionPolicySummary: [],
    notes: [],
    steps: [
        {
            stepId: "a1",
            stepType: "activity",
            targetId: "activity_walk",
            targetName: "Outdoor Park Walk",
            startTime: "14:00",
            endTime: "15:00",
            durationMinutes: 60,
            notes: ["outdoor walk"],
        },
        {
            stepId: "m1",
            stepType: "meal",
            targetId: "restaurant_snack",
            targetName: "Coffee Snack Bar",
            startTime: "15:20",
            endTime: "16:50",
            durationMinutes: 90,
            notes: ["snack coffee"],
        },
    ],
});
const baseEvidence = preJudgeEvidenceSchema.parse({
    planId: "plan-cali",
    hardConstraintViolations: [],
    missingCoreSteps: false,
    activityAvailable: true,
    restaurantAvailable: true,
    queueRiskLevel: "low",
    transferRiskLevel: "low",
    durationFit: "good",
    distanceFit: "good",
    childFit: "unknown",
    dietaryFit: "unknown",
    socialFit: "good",
    fallbackCoverage: "none",
});
function makeJudgement() {
    return {
        planId: "plan-cali",
        decision: "pass",
        totalScore: 82,
        scoreBand: "good",
        confidence: 0.85,
        dimensionScores: [
            { key: "constraint_satisfaction", label: "Constraints", score: 85, weightedScore: 18.7, weight: 0.22, reasons: [], blocking: false },
            { key: "executability", label: "Executability", score: 80, weightedScore: 12.8, weight: 0.16, reasons: [], blocking: false },
            { key: "personalization", label: "Personalization", score: 82, weightedScore: 14.76, weight: 0.18, reasons: [], blocking: false },
            { key: "time_pacing", label: "Time pacing", score: 78, weightedScore: 10.92, weight: 0.14, reasons: [], blocking: false },
            { key: "distance_efficiency", label: "Distance", score: 80, weightedScore: 6.4, weight: 0.08, reasons: [], blocking: false },
            { key: "plan_integrity", label: "Integrity", score: 82, weightedScore: 8.2, weight: 0.1, reasons: [], blocking: false },
            { key: "robustness", label: "Robustness", score: 75, weightedScore: 5.25, weight: 0.07, reasons: [], blocking: false },
            { key: "communication_quality", label: "Communication", score: 80, weightedScore: 4, weight: 0.05, reasons: [], blocking: false },
        ],
        blockingIssues: [],
        warnings: [],
        strengths: [],
        plannerFeedback: {
            summary: "summary",
            instructions: [],
            keep: [],
            change: [],
            avoid: [],
        },
        shouldRetryPlanning: false,
    };
}
describe("plan judgement calibration", () => {
    it("downgrades a plan that misses explicit activity and meal preferences", () => {
        const result = calibratePlanJudgement({
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
            judgement: makeJudgement(),
            externalContext: {
                weather: {
                    weatherCondition: "cloudy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        const constraint = result.dimensionScores.find((item) => item.key === "constraint_satisfaction");
        const personalization = result.dimensionScores.find((item) => item.key === "personalization");
        expect(constraint?.score).toBeLessThan(85);
        expect(personalization?.score).toBeLessThan(82);
        expect(result.warnings.some((item) => item.code === "explicit_activity_preference_missed")).toBe(true);
        expect(result.warnings.some((item) => item.code === "explicit_meal_preference_missed")).toBe(true);
    });
    it("adds blocking issues when explicit indoor preference is violated", () => {
        const result = calibratePlanJudgement({
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
            judgement: makeJudgement(),
            externalContext: {
                weather: {
                    weatherCondition: "rainy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        expect(result.blockingIssues.some((item) => item.code === "indoor_requirement_violated")).toBe(true);
        expect(result.dimensionScores.find((item) => item.key === "constraint_satisfaction")?.blocking).toBe(true);
    });
});
