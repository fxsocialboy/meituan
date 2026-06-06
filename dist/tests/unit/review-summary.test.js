import { describe, expect, it } from "vitest";
import { formatPlanningReviewSummary } from "../../src/cli/review-summary.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { requestLifecycleAggregateSchema } from "../../src/domain/lifecycle.js";
import { persistPlanningReview } from "../helpers/planning-review.js";
const intent = parsedIntentSchema.parse({
    request: {
        requestId: "req-review-summary",
        rawText: "tomorrow afternoon hang out near Wujing Powerlong Plaza",
        scenarioHint: "friends",
        locationText: "Wujing Powerlong Plaza",
        location: {
            queryText: "Wujing Powerlong Plaza",
            displayName: "Wujing Powerlong Plaza",
            city: "Shanghai",
            district: "Minhang",
            province: "Shanghai",
            country: "China",
            coordinates: { lat: 31.05, lng: 121.43 },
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
        status: "received",
    },
    outingMode: "friends",
    groupProfile: {
        groupType: "friends",
        adults: 3,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: [],
    },
    keywords: ["movie", "meal"],
    optionalAddOns: [],
    needsReview: false,
});
const plan = planCandidateSchema.parse({
    planId: "plan-approved",
    title: "Movie + Dinner",
    suitabilityScore: 80,
    fallbackLevel: "primary",
    reservationNeeded: false,
    rationale: "good fit",
    fitSummary: [],
    recommendedAddOns: [],
    executionPreview: [],
    executionReminders: [],
    operationalRiskLevel: "low",
    fallbackStrategySummary: [],
    readyToGoChecklist: [],
    executionPolicySummary: [],
    shareMessage: "share",
    notes: [],
    steps: [
        {
            stepId: "activity-1",
            stepType: "activity",
            targetId: "activity-1",
            targetName: "Movie",
            startTime: "14:00",
            endTime: "15:30",
            notes: [],
        },
        {
            stepId: "meal-1",
            stepType: "meal",
            targetId: "meal-1",
            targetName: "Dinner",
            startTime: "16:00",
            endTime: "17:30",
            notes: [],
        },
    ],
});
describe("review summary presenter", () => {
    it("shows approved planning cycle details", () => {
        const persisted = persistPlanningReview({
            requestId: intent.request.requestId,
            approvedPlanId: plan.planId,
            candidatePlanIds: [plan.planId],
        });
        const aggregate = requestLifecycleAggregateSchema.parse({
            requestId: intent.request.requestId,
            intent,
            lifecycleState: "planned",
            plans: [plan],
            planJudgements: persisted.planJudgements,
            planningCycle: persisted.planningCycle,
            selectedPlanId: plan.planId,
            securedReservationRefs: [],
            tripEvents: [],
            createdAt: "2026-06-04T00:00:00.000Z",
            updatedAt: "2026-06-04T00:00:00.000Z",
        });
        const output = formatPlanningReviewSummary(aggregate);
        expect(output).toBeTruthy();
        expect(output).toContain(plan.planId);
        expect(output).toContain("1");
    });
    it("hides failed-after-max-rounds review summary blocks", () => {
        const persisted = persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [plan.planId],
            cycleStatus: "failed_after_max_rounds",
        });
        const aggregate = requestLifecycleAggregateSchema.parse({
            requestId: intent.request.requestId,
            intent,
            lifecycleState: "planned",
            plans: [plan],
            planJudgements: persisted.planJudgements,
            planningCycle: persisted.planningCycle,
            selectedPlanId: plan.planId,
            securedReservationRefs: [],
            tripEvents: [],
            createdAt: "2026-06-04T00:00:00.000Z",
            updatedAt: "2026-06-04T00:00:00.000Z",
        });
        expect(formatPlanningReviewSummary(aggregate)).toBeUndefined();
    });
    it("also hides degraded-review fallback text after max rounds", () => {
        const persisted = persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [plan.planId],
            cycleStatus: "failed_after_max_rounds",
        });
        const aggregate = requestLifecycleAggregateSchema.parse({
            requestId: intent.request.requestId,
            intent,
            lifecycleState: "planned",
            plans: [plan],
            planJudgements: [
                {
                    ...persisted.planJudgements[0],
                    blockingIssues: [],
                    warnings: [
                        {
                            code: "judge_output_unstable",
                            severity: "warning",
                            message: "fallback used",
                            dimensionKey: "communication_quality",
                            fixHint: "retry",
                        },
                    ],
                },
            ],
            planningCycle: {
                ...persisted.planningCycle,
                judgeSummary: "failed; no approved plan; best plan-approved; degraded review",
            },
            selectedPlanId: plan.planId,
            securedReservationRefs: [],
            tripEvents: [],
            createdAt: "2026-06-04T00:00:00.000Z",
            updatedAt: "2026-06-04T00:00:00.000Z",
        });
        expect(formatPlanningReviewSummary(aggregate)).toBeUndefined();
    });
    it("returns undefined for timing-overrun best-effort cases", () => {
        const persisted = persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [plan.planId],
            cycleStatus: "failed_after_max_rounds",
        });
        const aggregate = requestLifecycleAggregateSchema.parse({
            requestId: intent.request.requestId,
            intent,
            lifecycleState: "planned",
            plans: [plan],
            planJudgements: [
                {
                    ...persisted.planJudgements[0],
                    plannerFeedback: {
                        ...persisted.planJudgements[0].plannerFeedback,
                        summary: "Schedule is too tight for the requested movie and meal sequence.",
                        instructions: ["Reduce one stop or extend the available outing window."],
                    },
                    warnings: [
                        {
                            code: "time_window_moderate_overrun",
                            severity: "warning",
                            message: "The plan slightly overruns the requested window.",
                            dimensionKey: "time_pacing",
                            fixHint: "Extend the time window or shorten the itinerary.",
                        },
                    ],
                },
            ],
            planningCycle: {
                ...persisted.planningCycle,
                judgeSummary: "failed; no approved plan; best plan-approved; stable review; time window overrun",
            },
            selectedPlanId: plan.planId,
            securedReservationRefs: [],
            tripEvents: [],
            createdAt: "2026-06-04T00:00:00.000Z",
            updatedAt: "2026-06-04T00:00:00.000Z",
        });
        expect(formatPlanningReviewSummary(aggregate)).toBeUndefined();
    });
    it("returns undefined for nearby-supply-shortage best-effort cases", () => {
        const persisted = persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [plan.planId],
            cycleStatus: "failed_after_max_rounds",
        });
        const aggregate = requestLifecycleAggregateSchema.parse({
            requestId: intent.request.requestId,
            intent,
            lifecycleState: "planned",
            plans: [plan],
            planJudgements: [
                {
                    ...persisted.planJudgements[0],
                    plannerFeedback: {
                        ...persisted.planJudgements[0].plannerFeedback,
                        summary: "No feasible nearby plan was available after tool-backed planning.",
                        instructions: ["Try a broader radius or a different activity type."],
                    },
                    blockingIssues: [
                        {
                            code: "nearby_supply_unavailable",
                            severity: "blocking",
                            message: "No nearby activity supply matched the request.",
                            dimensionKey: "executability",
                            fixHint: "Change location, widen radius, or switch activity type.",
                        },
                    ],
                },
            ],
            planningCycle: {
                ...persisted.planningCycle,
                judgeSummary: "failed; no approved plan; best plan-approved; stable review; no feasible nearby plan",
            },
            selectedPlanId: plan.planId,
            securedReservationRefs: [],
            tripEvents: [],
            createdAt: "2026-06-04T00:00:00.000Z",
            updatedAt: "2026-06-04T00:00:00.000Z",
        });
        expect(formatPlanningReviewSummary(aggregate)).toBeUndefined();
    });
});
