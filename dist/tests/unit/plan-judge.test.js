import { existsSync, rmSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
import { judgePlans, judgeSinglePlan, __planJudgeInternals } from "../../src/agent/plan-judge.js";
import { callLlm } from "../../src/agent/llm-client.js";
import { getEventLogPath } from "../../src/agent/logger.js";
import { readLoggedEvents } from "../../src/agent/log-viewer.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { preJudgeEvidenceSchema } from "../../src/domain/plan-prejudge.js";
const mockedCallLlm = vi.mocked(callLlm);
const logPath = getEventLogPath();
const baseIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-judge-1",
        rawText: "今天下午想在徐汇附近安排亲子活动加晚饭，别太远，4小时左右。",
        scenarioHint: "family",
        locationText: "徐汇",
        location: {
            queryText: "徐汇",
            displayName: "Shanghai Xuhui",
            city: "Shanghai",
            district: "Xuhui",
            country: "China",
            provider: "mock",
            coordinates: {
                lat: 31.1909,
                lng: 121.4365,
            },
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
        mealCategories: ["chinese"],
        activityCategories: ["indoor_play"],
        planStructurePreference: "activity_then_meal",
        hardConstraints: [],
        softPreferences: [],
        arrivalBufferMinutes: 15,
        mealBufferMinutes: 20,
        queueTolerance: "medium",
        transitPreference: "walk",
        status: "received",
    },
    outingMode: "family",
    groupProfile: {
        groupType: "family",
        adults: 2,
        children: 1,
        childAges: [5],
        dietaryNotes: [],
        socialNotes: [],
    },
    keywords: ["亲子"],
    optionalAddOns: [],
    needsReview: false,
});
const basePlan = planCandidateSchema.parse({
    planId: "plan-a",
    title: "亲子乐园 + 家常晚饭",
    suitabilityScore: 88,
    fallbackLevel: "primary",
    reservationNeeded: false,
    shareMessage: "share",
    rationale: "good fit",
    fitSummary: ["close", "family-friendly"],
    recommendedAddOns: [],
    executionPreview: [],
    executionReminders: [],
    operationalRiskLevel: "low",
    fallbackStrategySummary: ["switch restaurant if needed"],
    readyToGoChecklist: [],
    executionPolicySummary: [],
    notes: [],
    steps: [
        {
            stepId: "step-activity",
            stepType: "activity",
            targetId: "activity-1",
            targetName: "Indoor Playground",
            startTime: "14:00",
            endTime: "15:30",
            notes: [],
        },
        {
            stepId: "step-transit",
            stepType: "transit",
            targetId: "transit-1",
            targetName: "Transit",
            startTime: "15:50",
            endTime: "16:05",
            notes: [],
        },
        {
            stepId: "step-meal",
            stepType: "meal",
            targetId: "restaurant-1",
            targetName: "Chinese Family Restaurant",
            startTime: "16:20",
            endTime: "17:30",
            notes: ["chinese dinner"],
        },
    ],
});
const fallbackPlan = planCandidateSchema.parse({
    ...basePlan,
    planId: "plan-b",
    title: "备选方案",
    fallbackLevel: "fallback",
    suitabilityScore: 75,
});
const baseEvidence = preJudgeEvidenceSchema.parse({
    planId: "plan-a",
    hardConstraintViolations: [],
    missingCoreSteps: false,
    activityAvailable: true,
    restaurantAvailable: true,
    queueRiskLevel: "low",
    transferRiskLevel: "low",
    durationFit: "good",
    distanceFit: "good",
    childFit: "good",
    dietaryFit: "unknown",
    socialFit: "good",
    fallbackCoverage: "good",
});
const fallbackEvidence = preJudgeEvidenceSchema.parse({
    ...baseEvidence,
    planId: "plan-b",
    queueRiskLevel: "medium",
    fallbackCoverage: "weak",
});
function makeJudgement(planId, totalScore, overrides) {
    return {
        planId,
        decision: "pass",
        totalScore,
        scoreBand: "good",
        confidence: 0.85,
        dimensionScores: [
            { key: "constraint_satisfaction", label: "Constraints", score: 85, weightedScore: 18.7, weight: 0.22, reasons: ["fit"], blocking: false },
            { key: "executability", label: "Executability", score: 84, weightedScore: 13.44, weight: 0.16, reasons: ["available"], blocking: false },
            { key: "personalization", label: "Personalization", score: 82, weightedScore: 14.76, weight: 0.18, reasons: ["matched"], blocking: false },
            { key: "time_pacing", label: "Time pacing", score: 80, weightedScore: 11.2, weight: 0.14, reasons: ["balanced"], blocking: false },
            { key: "distance_efficiency", label: "Distance", score: 83, weightedScore: 6.64, weight: 0.08, reasons: ["short"], blocking: false },
            { key: "plan_integrity", label: "Integrity", score: 86, weightedScore: 8.6, weight: 0.1, reasons: ["complete"], blocking: false },
            { key: "robustness", label: "Robustness", score: 78, weightedScore: 5.46, weight: 0.07, reasons: ["fallback"], blocking: false },
            { key: "communication_quality", label: "Communication", score: 81, weightedScore: 4.05, weight: 0.05, reasons: ["clear"], blocking: false },
        ],
        blockingIssues: [],
        warnings: [],
        strengths: ["clear structure"],
        plannerFeedback: {
            summary: "solid plan",
            instructions: ["keep transfer short"],
            keep: ["activity-meal structure"],
            change: [],
            avoid: [],
        },
        shouldRetryPlanning: false,
        ...overrides,
    };
}
describe("plan judge", () => {
    it("logs judge request, response, and policy events", async () => {
        mockedCallLlm.mockReset();
        if (existsSync(logPath)) {
            rmSync(logPath, { force: true });
        }
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 84)),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 84)), citations: null }],
        });
        await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
        });
        const events = readLoggedEvents().filter((event) => event.requestId === baseIntent.request.requestId);
        expect(events.some((event) => event.eventType === "judge.request" && event.planId === "plan-a")).toBe(true);
        expect(events.some((event) => event.eventType === "judge.response" && event.planId === "plan-a")).toBe(true);
        expect(events.some((event) => event.eventType === "judge.policy_applied" && event.planId === "plan-a")).toBe(true);
    });
    it("judges a single plan and normalizes the policy result", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 84)),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 84)), citations: null }],
        });
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
        });
        expect(result.planId).toBe("plan-a");
        expect(result.decision).toBe("pass");
        expect(result.scoreBand).toBe("good");
        expect(result.shouldRetryPlanning).toBe(false);
    });
    it("keeps pass externally but annotates summary when slight time-window drift is present", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 84)),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 84)), citations: null }],
        });
        const slightDriftPlan = planCandidateSchema.parse({
            ...basePlan,
            steps: [
                {
                    ...basePlan.steps[0],
                    startTime: "14:10",
                    endTime: "15:40",
                    durationMinutes: 90,
                },
                {
                    ...basePlan.steps[1],
                    startTime: "15:55",
                    endTime: "16:10",
                },
                {
                    ...basePlan.steps[2],
                    startTime: "16:25",
                    endTime: "18:10",
                    durationMinutes: 105,
                },
            ],
        });
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: slightDriftPlan,
            evidence: baseEvidence,
        });
        expect(result.decision).toBe("pass");
        expect(result.plannerFeedback.summary).toContain("Timing is acceptable but carries minor schedule drift.");
    });
    it("rejects when policy detects blocking issues even if llm says pass", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 92, {
                blockingIssues: [{ code: "availability_block", severity: "blocking", message: "venue unavailable" }],
            })),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 92, { blockingIssues: [{ code: "availability_block", severity: "blocking", message: "venue unavailable" }] })), citations: null }],
        });
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
        });
        expect(result.decision).toBe("reject");
        expect(result.shouldRetryPlanning).toBe(true);
    });
    it("downgrades to reject when calibration finds explicit indoor preference violated", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 92)),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 92)), citations: null }],
        });
        const outdoorPlan = planCandidateSchema.parse({
            ...basePlan,
            steps: [
                {
                    stepId: "step-activity",
                    stepType: "activity",
                    targetId: "park-1",
                    targetName: "Outdoor Park Walk",
                    startTime: "14:00",
                    endTime: "15:30",
                    notes: ["outdoor walk"],
                },
                ...basePlan.steps.slice(1),
            ],
        });
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: outdoorPlan,
            evidence: baseEvidence,
            externalContext: {
                weather: {
                    weatherCondition: "rainy",
                    effectiveWeatherPreference: "indoor",
                },
            },
        });
        expect(result.decision).toBe("reject");
        expect(result.blockingIssues.some((item) => item.code === "indoor_requirement_violated")).toBe(true);
    });
    it("aggregates multiple plans and selects the approved plan", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm
            .mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 84)),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 84)), citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-b", 78)),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-b", 78)), citations: null }],
        });
        const result = await judgePlans({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plans: [basePlan, fallbackPlan],
            planningEvidence: [baseEvidence, fallbackEvidence],
            currentRound: 1,
            maxRounds: 2,
        });
        expect(result.finalDecision).toBe("approved");
        expect(result.approvedPlanId).toBe("plan-a");
        expect(result.bestPlanId).toBe("plan-a");
        expect(result.feedbackForPlanner).toBeUndefined();
    });
    it("returns replan when nothing passes but retry is still allowed", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm
            .mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 56, {
                decision: "revise",
                scoreBand: "weak",
                dimensionScores: [
                    { key: "constraint_satisfaction", label: "Constraints", score: 63, weightedScore: 13.86, weight: 0.22, reasons: ["fit"], blocking: false },
                    { key: "executability", label: "Executability", score: 58, weightedScore: 9.28, weight: 0.16, reasons: ["available"], blocking: false },
                    { key: "personalization", label: "Personalization", score: 44, weightedScore: 7.92, weight: 0.18, reasons: ["partial"], blocking: false },
                    { key: "time_pacing", label: "Time pacing", score: 43, weightedScore: 6.02, weight: 0.14, reasons: ["tight"], blocking: false },
                    { key: "distance_efficiency", label: "Distance", score: 74, weightedScore: 5.92, weight: 0.08, reasons: ["short"], blocking: false },
                    { key: "plan_integrity", label: "Integrity", score: 62, weightedScore: 6.2, weight: 0.1, reasons: ["complete"], blocking: false },
                    { key: "robustness", label: "Robustness", score: 58, weightedScore: 4.06, weight: 0.07, reasons: ["fallback"], blocking: false },
                    { key: "communication_quality", label: "Communication", score: 62, weightedScore: 3.1, weight: 0.05, reasons: ["clear"], blocking: false },
                ],
                shouldRetryPlanning: true,
            })),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 56, {
                        decision: "revise",
                        scoreBand: "weak",
                        dimensionScores: [
                            { key: "constraint_satisfaction", label: "Constraints", score: 63, weightedScore: 13.86, weight: 0.22, reasons: ["fit"], blocking: false },
                            { key: "executability", label: "Executability", score: 58, weightedScore: 9.28, weight: 0.16, reasons: ["available"], blocking: false },
                            { key: "personalization", label: "Personalization", score: 44, weightedScore: 7.92, weight: 0.18, reasons: ["partial"], blocking: false },
                            { key: "time_pacing", label: "Time pacing", score: 43, weightedScore: 6.02, weight: 0.14, reasons: ["tight"], blocking: false },
                            { key: "distance_efficiency", label: "Distance", score: 74, weightedScore: 5.92, weight: 0.08, reasons: ["short"], blocking: false },
                            { key: "plan_integrity", label: "Integrity", score: 62, weightedScore: 6.2, weight: 0.1, reasons: ["complete"], blocking: false },
                            { key: "robustness", label: "Robustness", score: 58, weightedScore: 4.06, weight: 0.07, reasons: ["fallback"], blocking: false },
                            { key: "communication_quality", label: "Communication", score: 62, weightedScore: 3.1, weight: 0.05, reasons: ["clear"], blocking: false },
                        ],
                        shouldRetryPlanning: true,
                    })), citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-b", 58, {
                decision: "reject",
                scoreBand: "weak",
                dimensionScores: [
                    { key: "constraint_satisfaction", label: "Constraints", score: 61, weightedScore: 13.42, weight: 0.22, reasons: ["weak"], blocking: false },
                    { key: "executability", label: "Executability", score: 57, weightedScore: 9.12, weight: 0.16, reasons: ["queue risk"], blocking: false },
                    { key: "personalization", label: "Personalization", score: 43, weightedScore: 7.74, weight: 0.18, reasons: ["weak"], blocking: false },
                    { key: "time_pacing", label: "Time pacing", score: 42, weightedScore: 5.88, weight: 0.14, reasons: ["thin"], blocking: false },
                    { key: "distance_efficiency", label: "Distance", score: 75, weightedScore: 6, weight: 0.08, reasons: ["short"], blocking: false },
                    { key: "plan_integrity", label: "Integrity", score: 62, weightedScore: 6.2, weight: 0.1, reasons: ["complete"], blocking: false },
                    { key: "robustness", label: "Robustness", score: 55, weightedScore: 3.85, weight: 0.07, reasons: ["fragile"], blocking: false },
                    { key: "communication_quality", label: "Communication", score: 60, weightedScore: 3, weight: 0.05, reasons: ["clear"], blocking: false },
                ],
                shouldRetryPlanning: true,
            })),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-b", 58, {
                        decision: "reject",
                        scoreBand: "weak",
                        dimensionScores: [
                            { key: "constraint_satisfaction", label: "Constraints", score: 61, weightedScore: 13.42, weight: 0.22, reasons: ["weak"], blocking: false },
                            { key: "executability", label: "Executability", score: 57, weightedScore: 9.12, weight: 0.16, reasons: ["queue risk"], blocking: false },
                            { key: "personalization", label: "Personalization", score: 43, weightedScore: 7.74, weight: 0.18, reasons: ["weak"], blocking: false },
                            { key: "time_pacing", label: "Time pacing", score: 42, weightedScore: 5.88, weight: 0.14, reasons: ["thin"], blocking: false },
                            { key: "distance_efficiency", label: "Distance", score: 75, weightedScore: 6, weight: 0.08, reasons: ["short"], blocking: false },
                            { key: "plan_integrity", label: "Integrity", score: 62, weightedScore: 6.2, weight: 0.1, reasons: ["complete"], blocking: false },
                            { key: "robustness", label: "Robustness", score: 55, weightedScore: 3.85, weight: 0.07, reasons: ["fragile"], blocking: false },
                            { key: "communication_quality", label: "Communication", score: 60, weightedScore: 3, weight: 0.05, reasons: ["clear"], blocking: false },
                        ],
                        shouldRetryPlanning: true,
                    })), citations: null }],
        });
        const result = await judgePlans({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plans: [basePlan, fallbackPlan],
            planningEvidence: [baseEvidence, fallbackEvidence],
            currentRound: 1,
            maxRounds: 3,
        });
        expect(result.finalDecision).toBe("replan");
        expect(result.approvedPlanId).toBeUndefined();
        expect(result.bestPlanId).toBe("plan-a");
        expect(result.feedbackForPlanner?.summary).toBe("solid plan");
    });
    it("returns failed when retry budget is exhausted", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 55, {
                decision: "reject",
                scoreBand: "weak",
                dimensionScores: [
                    { key: "constraint_satisfaction", label: "Constraints", score: 60, weightedScore: 13.2, weight: 0.22, reasons: ["fit"], blocking: false },
                    { key: "executability", label: "Executability", score: 58, weightedScore: 9.28, weight: 0.16, reasons: ["available"], blocking: false },
                    { key: "personalization", label: "Personalization", score: 42, weightedScore: 7.56, weight: 0.18, reasons: ["weak"], blocking: false },
                    { key: "time_pacing", label: "Time pacing", score: 41, weightedScore: 5.74, weight: 0.14, reasons: ["thin"], blocking: false },
                    { key: "distance_efficiency", label: "Distance", score: 75, weightedScore: 6, weight: 0.08, reasons: ["short"], blocking: false },
                    { key: "plan_integrity", label: "Integrity", score: 62, weightedScore: 6.2, weight: 0.1, reasons: ["complete"], blocking: false },
                    { key: "robustness", label: "Robustness", score: 55, weightedScore: 3.85, weight: 0.07, reasons: ["fragile"], blocking: false },
                    { key: "communication_quality", label: "Communication", score: 60, weightedScore: 3, weight: 0.05, reasons: ["clear"], blocking: false },
                ],
                shouldRetryPlanning: true,
            })),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 55, {
                        decision: "reject",
                        scoreBand: "weak",
                        dimensionScores: [
                            { key: "constraint_satisfaction", label: "Constraints", score: 60, weightedScore: 13.2, weight: 0.22, reasons: ["fit"], blocking: false },
                            { key: "executability", label: "Executability", score: 58, weightedScore: 9.28, weight: 0.16, reasons: ["available"], blocking: false },
                            { key: "personalization", label: "Personalization", score: 42, weightedScore: 7.56, weight: 0.18, reasons: ["weak"], blocking: false },
                            { key: "time_pacing", label: "Time pacing", score: 41, weightedScore: 5.74, weight: 0.14, reasons: ["thin"], blocking: false },
                            { key: "distance_efficiency", label: "Distance", score: 75, weightedScore: 6, weight: 0.08, reasons: ["short"], blocking: false },
                            { key: "plan_integrity", label: "Integrity", score: 62, weightedScore: 6.2, weight: 0.1, reasons: ["complete"], blocking: false },
                            { key: "robustness", label: "Robustness", score: 55, weightedScore: 3.85, weight: 0.07, reasons: ["fragile"], blocking: false },
                            { key: "communication_quality", label: "Communication", score: 60, weightedScore: 3, weight: 0.05, reasons: ["clear"], blocking: false },
                        ],
                        shouldRetryPlanning: true,
                    })), citations: null }],
        });
        const result = await judgePlans({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plans: [basePlan],
            planningEvidence: [baseEvidence],
            currentRound: 2,
            maxRounds: 2,
        });
        expect(result.finalDecision).toBe("failed");
        expect(result.bestPlanId).toBe("plan-a");
    });
    it("throws on invalid structured output", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm
            .mockResolvedValueOnce({
            text: JSON.stringify({ planId: "plan-a", decision: "pass" }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ planId: "plan-a", decision: "pass" }), citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify({ planId: "plan-a", decision: "pass" }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ planId: "plan-a", decision: "pass" }), citations: null }],
        });
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
        });
        expect(result.decision).toBe("revise");
        expect(result.warnings.some((item) => item.code === "judge_output_unstable")).toBe(true);
        expect(result.plannerFeedback.summary).toContain("best-effort");
    });
    it("repairs invalid judge json and returns a parsed judgement", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm
            .mockResolvedValueOnce({
            text: "{\"planId\":\"plan-a\",\"decision\":\"pass\",\"totalScore\":84",
            stopReason: "end_turn",
            content: [{ type: "text", text: "{\"planId\":\"plan-a\",\"decision\":\"pass\",\"totalScore\":84", citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 84)),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 84)), citations: null }],
        });
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
        });
        expect(result.planId).toBe("plan-a");
        expect(result.decision).toBe("pass");
        expect(mockedCallLlm).toHaveBeenCalledTimes(2);
    });
    it("repairs schema-mismatched judge output and returns a parsed judgement", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm
            .mockResolvedValueOnce({
            text: JSON.stringify({
                ...makeJudgement("plan-a", 84),
                steps: undefined,
                decision: "approved",
                scoreBand: "great",
                dimensionScores: [
                    { key: "constraint_satisfaction", label: "Constraints", score: 85, weightedScore: 21.25, weight: 0.25, reasons: ["fit"], blocking: false },
                ],
            }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({
                        ...makeJudgement("plan-a", 84),
                        steps: undefined,
                        decision: "approved",
                        scoreBand: "great",
                        dimensionScores: [
                            { key: "constraint_satisfaction", label: "Constraints", score: 85, weightedScore: 21.25, weight: 0.25, reasons: ["fit"], blocking: false },
                        ],
                    }), citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("plan-a", 84)),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("plan-a", 84)), citations: null }],
        });
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
        });
        expect(result.scoreBand).toBe("good");
        expect(result.decision).toBe("pass");
    });
    it("checks evidence alignment before judging", () => {
        expect(() => __planJudgeInternals.ensurePlanEvidenceAlignment([basePlan, fallbackPlan], [baseEvidence])).toThrow("Judge input mismatch");
    });
    it("marks final decision stability as degraded when a fallback judgement was used", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm
            .mockResolvedValueOnce({
            text: JSON.stringify({ planId: "plan-a", decision: "pass" }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ planId: "plan-a", decision: "pass" }), citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify({ planId: "plan-a", decision: "pass" }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ planId: "plan-a", decision: "pass" }), citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify({ planId: "plan-b", decision: "pass" }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ planId: "plan-b", decision: "pass" }), citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify({ planId: "plan-b", decision: "pass" }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ planId: "plan-b", decision: "pass" }), citations: null }],
        });
        const result = await judgePlans({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plans: [basePlan, fallbackPlan],
            planningEvidence: [baseEvidence, fallbackEvidence],
            currentRound: 1,
            maxRounds: 2,
        });
        expect(result.reviewStability).toBe("degraded");
        expect(result.planJudgements.every((item) => item.warnings.some((warning) => warning.code === "judge_output_unstable"))).toBe(true);
    });
    it("degrades locally when the judge llm call fails before returning structured output", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockRejectedValueOnce(new Error("LLM upstream temporarily unavailable (upstream_service)"));
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
        });
        expect(result.planId).toBe("plan-a");
        expect(result.decision).toBe("revise");
        expect(result.warnings.some((item) => item.code === "judge_output_unstable")).toBe(true);
        expect(result.warnings.some((item) => item.code === "judge_llm_failed")).toBe(true);
        expect(result.plannerFeedback.summary).toContain("best-effort");
        expect(result.plannerFeedback.instructions.some((item) => item.includes("judge_llm_failed"))).toBe(true);
    });
    it("degrades when judge output planId does not match the requested plan", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify(makeJudgement("unexpected-plan", 84)),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(makeJudgement("unexpected-plan", 84)), citations: null }],
        });
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
        });
        expect(result.planId).toBe("plan-a");
        expect(result.decision).toBe("revise");
        expect(result.warnings.some((item) => item.code === "judge_output_unstable")).toBe(true);
        expect(result.warnings.some((item) => item.code === "judge_output_plan_id_mismatch")).toBe(true);
        expect(result.plannerFeedback.instructions.some((item) => item.includes("judge_output_plan_id_mismatch"))).toBe(true);
    });
    it("marks degraded repair failures with an explicit warning code", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm
            .mockResolvedValueOnce({
            text: "{\"planId\":\"plan-a\",\"decision\":\"pass\",\"totalScore\":84",
            stopReason: "end_turn",
            content: [{ type: "text", text: "{\"planId\":\"plan-a\",\"decision\":\"pass\",\"totalScore\":84", citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify({ planId: "plan-a", decision: "pass" }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ planId: "plan-a", decision: "pass" }), citations: null }],
        });
        const result = await judgeSinglePlan({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
            plan: basePlan,
            evidence: baseEvidence,
        });
        expect(result.decision).toBe("revise");
        expect(result.warnings.some((item) => item.code === "judge_repair_failed")).toBe(true);
        expect(result.plannerFeedback.instructions.some((item) => item.includes("judge_output_repair_failed"))).toBe(true);
    });
});
