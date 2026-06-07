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
        durationConstraintMode: "strict",
        durationToleranceHours: 0,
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
const friendIntent = parsedIntentSchema.parse({
    ...baseIntent,
    request: {
        ...baseIntent.request,
        requestId: "req-friends",
        rawText: "今天下午两点到八点我和三个朋友去吴泾宝龙广场唱歌吃火锅",
        durationHours: 6,
        weatherPreference: "flexible",
        activityCategories: ["ktv"],
        mealCategories: ["hotpot"],
    },
    outingMode: "friends",
    groupProfile: {
        groupType: "friends",
        adults: 4,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: [],
    },
    keywords: ["ktv", "火锅"],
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
function makeJudgement(planId = "plan-cali") {
    return {
        planId,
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
        const plan = planCandidateSchema.parse({
            planId: "plan-cali",
            title: "Mall walk + snack",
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
        const result = calibratePlanJudgement({
            intent: baseIntent,
            plan,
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
        expect(constraint?.score).toBe(43);
        expect(personalization?.score).toBe(46);
        expect(result.warnings.some((item) => item.code === "explicit_activity_preference_missed")).toBe(true);
        expect(result.warnings.some((item) => item.code === "explicit_meal_preference_missed")).toBe(true);
    });
    it("adds blocking issues when explicit indoor preference is violated", () => {
        const plan = planCandidateSchema.parse({
            planId: "plan-cali",
            title: "Outdoor walk + hotpot",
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
                    targetId: "park_1",
                    targetName: "Outdoor Park Walk",
                    startTime: "14:00",
                    endTime: "15:30",
                    durationMinutes: 90,
                    notes: ["outdoor walk"],
                },
                {
                    stepId: "m1",
                    stepType: "meal",
                    targetId: "hotpot_1",
                    targetName: "Hotpot Restaurant",
                    startTime: "16:00",
                    endTime: "17:30",
                    durationMinutes: 90,
                    notes: ["hotpot"],
                },
            ],
        });
        const result = calibratePlanJudgement({
            intent: baseIntent,
            plan,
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
    it("does not penalize a long-window plan when explicit preference is satisfied by a second main activity", () => {
        const plan = planCandidateSchema.parse({
            planId: "plan-cali",
            title: "Shopping + KTV + hotpot",
            suitabilityScore: 82,
            fallbackLevel: "primary",
            reservationNeeded: true,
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
                    targetId: "mall_1",
                    targetName: "Shopping Mall",
                    startTime: "14:00",
                    endTime: "15:30",
                    durationMinutes: 90,
                    notes: ["shopping"],
                },
                {
                    stepId: "a2",
                    stepType: "activity",
                    targetId: "ktv_1",
                    targetName: "Party KTV",
                    startTime: "15:45",
                    endTime: "18:30",
                    durationMinutes: 165,
                    notes: ["ktv karaoke"],
                },
                {
                    stepId: "m1",
                    stepType: "meal",
                    targetId: "hotpot_1",
                    targetName: "Hotpot Restaurant",
                    startTime: "18:40",
                    endTime: "20:00",
                    durationMinutes: 80,
                    notes: ["hotpot"],
                },
            ],
        });
        const result = calibratePlanJudgement({
            intent: friendIntent,
            plan,
            evidence: { ...baseEvidence, planId: "plan-cali" },
            judgement: makeJudgement(),
            externalContext: {
                weather: {
                    weatherCondition: "cloudy",
                    effectiveWeatherPreference: "flexible",
                },
            },
        });
        expect(result.warnings.some((item) => item.code === "explicit_activity_preference_missed")).toBe(false);
        expect(result.plannerFeedback.keep).toContain("Keep the main activity aligned with the user's explicit requested activity.");
        expect(result.dimensionScores.find((item) => item.key === "personalization")?.score).toBeGreaterThan(82);
    });
    it("rewards optional follow-up steps instead of treating them like mainline failures", () => {
        const plan = planCandidateSchema.parse({
            planId: "plan-cali",
            title: "Movie + dinner + tea",
            suitabilityScore: 84,
            fallbackLevel: "primary",
            reservationNeeded: true,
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
                    targetId: "movie_1",
                    targetName: "Cinema Movie",
                    startTime: "13:00",
                    endTime: "15:10",
                    durationMinutes: 130,
                    notes: ["movie cinema"],
                },
                {
                    stepId: "m1",
                    stepType: "meal",
                    targetId: "hotpot_1",
                    targetName: "Hotpot Restaurant",
                    startTime: "15:30",
                    endTime: "17:00",
                    durationMinutes: 90,
                    notes: ["hotpot"],
                },
                {
                    stepId: "o1",
                    stepType: "add_on",
                    targetId: "tea_1",
                    targetName: "Tea House",
                    startTime: "17:20",
                    endTime: "18:00",
                    durationMinutes: 40,
                    executionPolicy: "optional",
                    notes: ["optional follow-up", "tea"],
                },
            ],
        });
        const result = calibratePlanJudgement({
            intent: {
                ...baseIntent,
                request: {
                    ...baseIntent.request,
                    durationHours: 5,
                },
            },
            plan,
            evidence: { ...baseEvidence, planId: "plan-cali" },
            judgement: makeJudgement(),
            externalContext: {
                weather: {
                    weatherCondition: "cloudy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        expect(result.dimensionScores.find((item) => item.key === "plan_integrity")?.score).toBeGreaterThan(82);
        expect(result.plannerFeedback.instructions).toContain("Keep optional or add-on steps clearly detachable from the main line.");
        expect(result.plannerFeedback.keep).toContain("Keep optional follow-up steps clearly separated from the main line for longer outings.");
    });
    it("does not misclassify indoor mall cinema venues as outdoor just because the name contains plaza wording", () => {
        const plan = planCandidateSchema.parse({
            planId: "plan-cali",
            title: "Cinema + hotpot",
            suitabilityScore: 84,
            fallbackLevel: "primary",
            reservationNeeded: true,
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
                    targetId: "movie_1",
                    targetName: "中影映画影院(闵行宝龙广场店)",
                    startTime: "14:00",
                    endTime: "16:00",
                    durationMinutes: 120,
                    notes: ["电影院", "室内"],
                },
                {
                    stepId: "m1",
                    stepType: "meal",
                    targetId: "hotpot_1",
                    targetName: "潮日鲜潮汕牛肉火锅(宝龙店)",
                    startTime: "16:20",
                    endTime: "17:50",
                    durationMinutes: 90,
                    notes: ["火锅"],
                },
            ],
        });
        const result = calibratePlanJudgement({
            intent: baseIntent,
            plan,
            evidence: baseEvidence,
            judgement: makeJudgement(),
            externalContext: {
                weather: {
                    weatherCondition: "cloudy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        expect(result.blockingIssues.some((item) => item.code === "indoor_requirement_violated")).toBe(false);
        expect(result.plannerFeedback.change).not.toContain("Replace the main activity with an indoor option.");
    });
    it("adds only a warning for slight time-window drift", () => {
        const plan = planCandidateSchema.parse({
            planId: "plan-cali",
            title: "Movie + hotpot slight drift",
            suitabilityScore: 84,
            fallbackLevel: "primary",
            reservationNeeded: true,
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
                    targetId: "movie_1",
                    targetName: "Cinema Movie",
                    startTime: "14:10",
                    endTime: "16:10",
                    durationMinutes: 120,
                    notes: ["movie cinema"],
                },
                {
                    stepId: "m1",
                    stepType: "meal",
                    targetId: "hotpot_1",
                    targetName: "Hotpot Restaurant",
                    startTime: "16:25",
                    endTime: "18:10",
                    durationMinutes: 105,
                    notes: ["hotpot"],
                },
            ],
        });
        const result = calibratePlanJudgement({
            intent: baseIntent,
            plan,
            evidence: baseEvidence,
            judgement: makeJudgement(),
            externalContext: {
                weather: {
                    weatherCondition: "cloudy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        expect(result.warnings.some((item) => item.code === "time_window_slight_overrun")).toBe(true);
        expect(result.blockingIssues.some((item) => item.code === "time_window_severe_overrun")).toBe(false);
    });
    it("adds a replanning warning for moderate time-window drift", () => {
        const plan = planCandidateSchema.parse({
            planId: "plan-cali",
            title: "Movie + hotpot moderate drift",
            suitabilityScore: 84,
            fallbackLevel: "primary",
            reservationNeeded: true,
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
                    targetId: "movie_1",
                    targetName: "Cinema Movie",
                    startTime: "14:20",
                    endTime: "16:20",
                    durationMinutes: 120,
                    notes: ["movie cinema"],
                },
                {
                    stepId: "m1",
                    stepType: "meal",
                    targetId: "hotpot_1",
                    targetName: "Hotpot Restaurant",
                    startTime: "16:35",
                    endTime: "18:25",
                    durationMinutes: 110,
                    notes: ["hotpot"],
                },
            ],
        });
        const result = calibratePlanJudgement({
            intent: baseIntent,
            plan,
            evidence: baseEvidence,
            judgement: makeJudgement(),
            externalContext: {
                weather: {
                    weatherCondition: "cloudy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        expect(result.warnings.some((item) => item.code === "time_window_moderate_overrun")).toBe(true);
        expect(result.dimensionScores.find((item) => item.key === "time_pacing")?.score).toBe(70);
    });
    it("adds a blocking issue for severe time-window drift", () => {
        const plan = planCandidateSchema.parse({
            planId: "plan-cali",
            title: "Movie + hotpot severe drift",
            suitabilityScore: 84,
            fallbackLevel: "primary",
            reservationNeeded: true,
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
                    targetId: "movie_1",
                    targetName: "Cinema Movie",
                    startTime: "14:30",
                    endTime: "16:30",
                    durationMinutes: 120,
                    notes: ["movie cinema"],
                },
                {
                    stepId: "m1",
                    stepType: "meal",
                    targetId: "hotpot_1",
                    targetName: "Hotpot Restaurant",
                    startTime: "16:50",
                    endTime: "18:50",
                    durationMinutes: 120,
                    notes: ["hotpot"],
                },
            ],
        });
        const result = calibratePlanJudgement({
            intent: baseIntent,
            plan,
            evidence: baseEvidence,
            judgement: makeJudgement(),
            externalContext: {
                weather: {
                    weatherCondition: "cloudy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        expect(result.blockingIssues.some((item) => item.code === "time_window_severe_overrun")).toBe(true);
        expect(result.dimensionScores.find((item) => item.key === "constraint_satisfaction")?.blocking).toBe(true);
    });
    it("does not block a reasonable plan within an approximate four-hour budget", () => {
        const approximateIntent = parsedIntentSchema.parse({
            ...baseIntent,
            request: {
                ...baseIntent.request,
                rawText: "今天下午两点我和女朋友去人民广场看电影和吃饭，大约四小时",
                durationConstraintMode: "approximate",
                durationToleranceHours: 1,
            },
        });
        const plan = planCandidateSchema.parse({
            planId: "plan-approx",
            title: "Movie + dinner within approximate budget",
            suitabilityScore: 84,
            fallbackLevel: "primary",
            reservationNeeded: true,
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
                    targetId: "movie_1",
                    targetName: "Cinema Movie",
                    startTime: "14:00",
                    endTime: "16:00",
                    durationMinutes: 120,
                    notes: ["movie cinema"],
                },
                {
                    stepId: "m1",
                    stepType: "meal",
                    targetId: "hotpot_1",
                    targetName: "Hotpot Restaurant",
                    startTime: "16:20",
                    endTime: "18:40",
                    durationMinutes: 140,
                    notes: ["hotpot"],
                },
            ],
        });
        const result = calibratePlanJudgement({
            intent: approximateIntent,
            plan,
            evidence: { ...baseEvidence, planId: "plan-approx" },
            judgement: makeJudgement("plan-approx"),
            externalContext: {
                weather: {
                    weatherCondition: "cloudy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        expect(result.blockingIssues.some((item) => item.code === "time_window_severe_overrun")).toBe(false);
    });
    it("keeps duration-fit penalties non-blocking after score relaxation", () => {
        const plan = planCandidateSchema.parse({
            planId: "plan-duration-warning",
            title: "Movie + meal",
            suitabilityScore: 80,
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
                    targetId: "movie_1",
                    targetName: "Cinema Movie",
                    startTime: "14:00",
                    endTime: "16:00",
                    durationMinutes: 120,
                    notes: ["movie cinema"],
                },
                {
                    stepId: "m1",
                    stepType: "meal",
                    targetId: "meal_1",
                    targetName: "Hotpot Restaurant",
                    startTime: "16:20",
                    endTime: "17:30",
                    durationMinutes: 70,
                    notes: ["hotpot"],
                },
            ],
        });
        const result = calibratePlanJudgement({
            intent: baseIntent,
            plan,
            evidence: { ...baseEvidence, planId: "plan-duration-warning", durationFit: "long" },
            judgement: makeJudgement("plan-duration-warning"),
            externalContext: {
                weather: {
                    weatherCondition: "cloudy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        expect(result.dimensionScores.find((item) => item.key === "time_pacing")?.score).toBe(72);
        expect(result.dimensionScores.find((item) => item.key === "time_pacing")?.blocking).toBe(false);
    });
});
