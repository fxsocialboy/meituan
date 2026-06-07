import { describe, expect, it } from "vitest";
import { __planPrejudgeInternals, buildPreJudgeEvidence } from "../../src/agent/plan-prejudge.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
const familyIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-family",
        rawText: "今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁",
        scenarioHint: "family",
        locationText: "北京海淀",
        location: {
            queryText: "北京海淀",
            displayName: "北京市海淀区",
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
        preferredStartTime: "14:00",
        durationHours: 5,
        durationConstraintMode: "strict",
        durationToleranceHours: 0,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "indoor",
        celebrationType: "none",
        mobilityNeeds: [],
        mealCategories: [],
        activityCategories: [],
        planStructurePreference: "activity_then_meal",
        hardConstraints: [],
        softPreferences: [],
        arrivalBufferMinutes: 15,
        mealBufferMinutes: 20,
        queueTolerance: "medium",
        transitPreference: "flexible",
        status: "received",
    },
    outingMode: "family",
    groupProfile: {
        groupType: "family",
        adults: 2,
        children: 1,
        childAges: [5],
        dietaryNotes: ["dieting-friendly"],
        socialNotes: [],
    },
    keywords: ["亲子"],
    optionalAddOns: [],
    needsReview: false,
});
const validPlan = planCandidateSchema.parse({
    planId: "plan-ok",
    title: "亲子室内玩乐 + 轻食",
    suitabilityScore: 88,
    fallbackLevel: "primary",
    reservationNeeded: false,
    shareMessage: "ok",
    rationale: "ok",
    fitSummary: [],
    recommendedAddOns: [],
    executionPreview: [],
    executionReminders: [],
    operationalRiskLevel: "low",
    fallbackStrategySummary: ["backup restaurant available"],
    readyToGoChecklist: [],
    executionPolicySummary: [],
    notes: [],
    steps: [
        {
            stepId: "step-activity",
            stepType: "activity",
            targetId: "activity_family_playground",
            targetName: "Sunshine Indoor Playground",
            startTime: "14:00",
            endTime: "15:30",
            durationMinutes: 90,
            bufferBeforeMinutes: 0,
            bufferAfterMinutes: 20,
            executionPolicy: "recommended",
            failureImpact: "degrade",
            notes: [],
        },
        {
            stepId: "step-transit",
            stepType: "transit",
            targetId: "transit_1",
            targetName: "Transit",
            startTime: "15:50",
            endTime: "16:00",
            durationMinutes: 10,
            travelMinutesFromPrevious: 10,
            dependencyStepId: "step-activity",
            executionPolicy: "recommended",
            failureImpact: "degrade",
            notes: [],
        },
        {
            stepId: "step-meal",
            stepType: "meal",
            targetId: "restaurant_family_lightmeal",
            targetName: "Green Bowl Light Kitchen",
            startTime: "16:15",
            endTime: "17:30",
            durationMinutes: 75,
            bufferBeforeMinutes: 15,
            dependencyStepId: "step-transit",
            executionPolicy: "required",
            failureImpact: "blocker",
            notes: [],
        },
    ],
});
describe("buildPreJudgeEvidence", () => {
    it("builds structured evidence for a valid family plan", async () => {
        const evidence = await buildPreJudgeEvidence(familyIntent, validPlan);
        expect(evidence.planId).toBe("plan-ok");
        expect(evidence.missingCoreSteps).toBe(false);
        expect(evidence.activityAvailable).toBe(true);
        expect(evidence.restaurantAvailable).toBe(true);
        expect(evidence.childFit).toBe("good");
        expect(evidence.dietaryFit).toBe("good");
        expect(evidence.distanceFit).toBe("good");
        expect(evidence.fallbackCoverage).toBe("good");
    });
    it("detects missing core steps", async () => {
        const brokenPlan = planCandidateSchema.parse({
            ...validPlan,
            planId: "plan-broken",
            steps: validPlan.steps.filter((step) => step.stepType !== "meal"),
        });
        const evidence = await buildPreJudgeEvidence(familyIntent, brokenPlan);
        expect(evidence.missingCoreSteps).toBe(true);
        expect(evidence.hardConstraintViolations).toContain("missing_core_steps");
    });
    it("marks dietary mismatch as a hard constraint violation", async () => {
        const mismatchPlan = planCandidateSchema.parse({
            ...validPlan,
            planId: "plan-mismatch",
            steps: validPlan.steps.map((step) => step.stepType === "meal"
                ? { ...step, targetId: "restaurant_family_hotpot", targetName: "Mushroom Soup Hotpot House" }
                : step),
        });
        const evidence = await buildPreJudgeEvidence(familyIntent, mismatchPlan);
        expect(evidence.dietaryFit).toBe("bad");
        expect(evidence.hardConstraintViolations).toContain("dietary_fit_failed");
    });
    it("marks plans without fallback signals as having no fallback coverage", () => {
        const fallbackCoverage = __planPrejudgeInternals.resolveFallbackCoverage({
            ...validPlan,
            fallbackStrategySummary: [],
        }, {
            activityId: "synthetic-activity",
            name: "Synthetic Activity",
            type: "museum",
            suitableFor: ["family"],
            durationMinutes: 60,
            distanceKm: 1,
            coordinates: { lat: 0, lng: 0 },
            bookingRequired: false,
            ambienceTags: [],
            ageSuitabilityTags: [],
            backupTargetIds: [],
        }, {
            restaurantId: "synthetic-restaurant",
            name: "Synthetic Restaurant",
            cuisine: "light_meal",
            dietaryTags: ["family-friendly"],
            capacityState: "available",
            queueMinutes: 0,
            distanceKm: 1,
            coordinates: { lat: 0, lng: 0 },
            ambienceTags: [],
            backupTargetIds: [],
        });
        expect(fallbackCoverage).toBe("none");
    });
    it("keeps pre-judge evidence working for plans with two activity steps", async () => {
        const multiActivityPlan = planCandidateSchema.parse({
            ...validPlan,
            planId: "plan-multi-activity",
            steps: [
                validPlan.steps[0],
                {
                    stepId: "step-transit-a",
                    stepType: "transit",
                    targetId: "transit_a",
                    targetName: "Transit",
                    startTime: "15:40",
                    endTime: "15:50",
                    durationMinutes: 10,
                    travelMinutesFromPrevious: 10,
                    notes: [],
                },
                {
                    stepId: "step-activity-2",
                    stepType: "activity",
                    targetId: "activity_mixed_group_museum",
                    targetName: "City Memory Museum",
                    startTime: "15:50",
                    endTime: "17:10",
                    durationMinutes: 80,
                    notes: [],
                },
                {
                    stepId: "step-transit-b",
                    stepType: "transit",
                    targetId: "transit_b",
                    targetName: "Transit",
                    startTime: "17:30",
                    endTime: "17:40",
                    durationMinutes: 10,
                    travelMinutesFromPrevious: 10,
                    notes: [],
                },
                {
                    ...validPlan.steps[2],
                    startTime: "17:55",
                    endTime: "19:10",
                },
            ],
        });
        const evidence = await buildPreJudgeEvidence(familyIntent, multiActivityPlan);
        expect(evidence.missingCoreSteps).toBe(false);
        expect(["good", "long", "short"]).toContain(evidence.durationFit);
    });
    it("treats plans inside an approximate duration band as a good duration fit", async () => {
        const approximateIntent = parsedIntentSchema.parse({
            ...familyIntent,
            request: {
                ...familyIntent.request,
                durationHours: 4,
                durationConstraintMode: "approximate",
                durationToleranceHours: 1,
            },
        });
        const approximatePlan = planCandidateSchema.parse({
            ...validPlan,
            planId: "plan-approx-duration",
            steps: [
                {
                    ...validPlan.steps[0],
                    startTime: "14:00",
                    endTime: "16:00",
                    durationMinutes: 120,
                },
                {
                    ...validPlan.steps[1],
                    startTime: "16:20",
                    endTime: "16:30",
                },
                {
                    ...validPlan.steps[2],
                    startTime: "16:45",
                    endTime: "18:40",
                    durationMinutes: 115,
                },
            ],
        });
        const evidence = await buildPreJudgeEvidence(approximateIntent, approximatePlan);
        expect(evidence.durationFit).toBe("good");
    });
});
