import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ExecutionGateError, ensurePlanApprovedForExecution } from "../../src/agent/execution-gate.js";
import { getLifecycleAggregateByPlanId, savePlanningReview, savePlans } from "../../src/agent/plan-store.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { makePassJudgement, makeReviseJudgement, persistPlanningReview } from "../helpers/planning-review.js";
const storeSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const storePath = resolve(process.cwd(), ".claude", "tmp", `outing-plan-store${storeSuffix}.json`);
const intent = parsedIntentSchema.parse({
    request: {
        requestId: "req-gate",
        rawText: "今天下午和朋友在吴泾宝龙广场附近玩",
        scenarioHint: "friends",
        locationText: "吴泾宝龙广场",
        location: {
            queryText: "吴泾宝龙广场",
            displayName: "吴泾宝龙广场",
            city: "上海",
            district: "闵行区",
            province: "上海",
            country: "中国",
            coordinates: { lat: 31.05, lng: 121.43 },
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
    keywords: ["电影", "吃饭"],
    optionalAddOns: [],
    needsReview: false,
});
const approvedPlan = planCandidateSchema.parse({
    planId: "plan-approved",
    title: "approved",
    suitabilityScore: 90,
    fallbackLevel: "primary",
    reservationNeeded: false,
    rationale: "approved plan",
    fitSummary: [],
    recommendedAddOns: [],
    executionPreview: [],
    executionReminders: [],
    operationalRiskLevel: "low",
    fallbackStrategySummary: [],
    readyToGoChecklist: [],
    executionPolicySummary: [],
    shareMessage: "ok",
    notes: [],
    steps: [
        {
            stepId: "activity-1",
            stepType: "activity",
            targetId: "activity",
            targetName: "activity",
            startTime: "14:00",
            endTime: "15:30",
            durationMinutes: 90,
            executionPolicy: "required",
            failureImpact: "blocker",
            notes: [],
        },
        {
            stepId: "meal-1",
            stepType: "meal",
            targetId: "meal",
            targetName: "meal",
            startTime: "16:00",
            endTime: "17:30",
            durationMinutes: 90,
            executionPolicy: "required",
            failureImpact: "blocker",
            notes: [],
        },
    ],
});
const fallbackPlan = planCandidateSchema.parse({
    ...approvedPlan,
    planId: "plan-fallback",
    title: "fallback",
    fallbackLevel: "fallback",
});
beforeEach(() => {
    if (existsSync(storePath)) {
        rmSync(storePath, { force: true });
    }
});
describe("execution gate", () => {
    it("allows only the approved plan", () => {
        savePlans(intent, [approvedPlan, fallbackPlan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            approvedPlanId: approvedPlan.planId,
            candidatePlanIds: [approvedPlan.planId, fallbackPlan.planId],
        });
        const decision = ensurePlanApprovedForExecution(approvedPlan.planId);
        expect(decision.allowed).toBe(true);
        expect(decision.approvedPlanId).toBe(approvedPlan.planId);
    });
    it("blocks a non-approved plan even when it belongs to the same request", () => {
        savePlans(intent, [approvedPlan, fallbackPlan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            approvedPlanId: approvedPlan.planId,
            candidatePlanIds: [approvedPlan.planId, fallbackPlan.planId],
        });
        expect(() => ensurePlanApprovedForExecution(fallbackPlan.planId)).toThrowError(ExecutionGateError);
        try {
            ensurePlanApprovedForExecution(fallbackPlan.planId);
        }
        catch (error) {
            expect(error).toBeInstanceOf(ExecutionGateError);
            expect(error.decision.blockedReason).toBe("plan_not_approved");
        }
    });
    it("blocks best-effort plans after review failed", () => {
        savePlans(intent, [approvedPlan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [approvedPlan.planId],
            cycleStatus: "failed_after_max_rounds",
            planJudgements: [makeReviseJudgement(approvedPlan.planId)],
        });
        try {
            ensurePlanApprovedForExecution(approvedPlan.planId);
        }
        catch (error) {
            expect(error).toBeInstanceOf(ExecutionGateError);
            expect(error.decision.blockedReason).toBe("planning_failed_after_max_rounds");
            return;
        }
        throw new Error("Expected execution gate to block.");
    });
    it("allows confirmable degraded plans when failure is only due to judge instability", () => {
        savePlans(intent, [approvedPlan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [approvedPlan.planId],
            cycleStatus: "failed_after_max_rounds",
            planJudgements: [makeReviseJudgement(approvedPlan.planId)],
        });
        const aggregate = getLifecycleAggregateByPlanId(approvedPlan.planId);
        if (!aggregate) {
            throw new Error("Expected aggregate to exist.");
        }
        if (!aggregate.planningCycle) {
            throw new Error("Expected planning cycle to exist.");
        }
        aggregate.planningCycle = {
            ...aggregate.planningCycle,
            judgeSummary: "failed; no approved plan; best plan-approved; degraded review",
        };
        aggregate.planJudgements = [{
                ...aggregate.planJudgements[0],
                blockingIssues: [],
                warnings: [
                    {
                        code: "judge_output_unstable",
                        severity: "warning",
                        message: "fallback used",
                        dimensionKey: "communication_quality",
                        fixHint: "retry",
                    },
                    {
                        code: "judge_llm_failed",
                        severity: "warning",
                        message: "llm failed",
                        dimensionKey: "communication_quality",
                        fixHint: "retry",
                    },
                ],
            }];
        savePlanningReview(aggregate.requestId, aggregate.planningCycle, aggregate.planJudgements);
        const decision = ensurePlanApprovedForExecution(approvedPlan.planId);
        expect(decision.allowed).toBe(true);
        expect(decision.cycleStatus).toBe("failed_after_max_rounds");
    });
    it("still blocks degraded plans that clearly exceed the requested time window", () => {
        const overrunPlan = planCandidateSchema.parse({
            ...approvedPlan,
            steps: [
                {
                    ...approvedPlan.steps[0],
                    startTime: "14:00",
                    endTime: "16:00",
                },
                {
                    ...approvedPlan.steps[1],
                    startTime: "17:00",
                    endTime: "18:30",
                },
            ],
        });
        savePlans(intent, [overrunPlan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [overrunPlan.planId],
            cycleStatus: "failed_after_max_rounds",
            planJudgements: [makeReviseJudgement(overrunPlan.planId)],
        });
        const aggregate = getLifecycleAggregateByPlanId(overrunPlan.planId);
        if (!aggregate?.planningCycle) {
            throw new Error("Expected aggregate with planning cycle.");
        }
        aggregate.planningCycle = {
            ...aggregate.planningCycle,
            judgeSummary: "failed; no approved plan; best plan-approved; degraded review",
        };
        aggregate.planJudgements = [{
                ...aggregate.planJudgements[0],
                blockingIssues: [],
                warnings: [
                    {
                        code: "judge_output_unstable",
                        severity: "warning",
                        message: "fallback used",
                        dimensionKey: "communication_quality",
                        fixHint: "retry",
                    },
                    {
                        code: "judge_llm_failed",
                        severity: "warning",
                        message: "llm failed",
                        dimensionKey: "communication_quality",
                        fixHint: "retry",
                    },
                ],
            }];
        savePlanningReview(aggregate.requestId, aggregate.planningCycle, aggregate.planJudgements);
        expect(() => ensurePlanApprovedForExecution(overrunPlan.planId)).toThrowError(ExecutionGateError);
    });
    it("allows degraded confirm when the plan stays within an approximate four-hour budget", () => {
        const approximateIntent = parsedIntentSchema.parse({
            ...intent,
            request: {
                ...intent.request,
                rawText: "今天下午两点和朋友去附近看电影和吃饭，大约四小时",
                durationConstraintMode: "approximate",
                durationToleranceHours: 1,
            },
        });
        const approximatePlan = planCandidateSchema.parse({
            ...approvedPlan,
            planId: "plan-approximate",
            steps: [
                {
                    ...approvedPlan.steps[0],
                    startTime: "14:00",
                    endTime: "16:00",
                    durationMinutes: 120,
                },
                {
                    ...approvedPlan.steps[1],
                    startTime: "16:20",
                    endTime: "18:40",
                    durationMinutes: 140,
                },
            ],
        });
        savePlans(approximateIntent, [approximatePlan]);
        persistPlanningReview({
            requestId: approximateIntent.request.requestId,
            candidatePlanIds: [approximatePlan.planId],
            cycleStatus: "failed_after_max_rounds",
            planJudgements: [makeReviseJudgement(approximatePlan.planId)],
        });
        const aggregate = getLifecycleAggregateByPlanId(approximatePlan.planId);
        if (!aggregate?.planningCycle) {
            throw new Error("Expected aggregate with planning cycle.");
        }
        aggregate.planningCycle = {
            ...aggregate.planningCycle,
            judgeSummary: "failed; no approved plan; best plan-approximate; degraded review",
        };
        aggregate.planJudgements = [{
                ...aggregate.planJudgements[0],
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
            }];
        savePlanningReview(aggregate.requestId, aggregate.planningCycle, aggregate.planJudgements);
        const decision = ensurePlanApprovedForExecution(approximatePlan.planId);
        expect(decision.allowed).toBe(true);
    });
    it("allows degraded confirm for high-score best-effort plans even when warnings are absent", () => {
        savePlans(intent, [approvedPlan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [approvedPlan.planId],
            cycleStatus: "failed_after_max_rounds",
            planJudgements: [{
                    ...makeReviseJudgement(approvedPlan.planId),
                    totalScore: 72,
                    blockingIssues: [],
                    warnings: [],
                }],
        });
        const aggregate = getLifecycleAggregateByPlanId(approvedPlan.planId);
        if (!aggregate?.planningCycle) {
            throw new Error("Expected aggregate with planning cycle.");
        }
        aggregate.planningCycle = {
            ...aggregate.planningCycle,
            judgeSummary: "failed; no approved plan; best plan-approved; degraded review",
        };
        savePlanningReview(aggregate.requestId, aggregate.planningCycle, aggregate.planJudgements);
        const decision = ensurePlanApprovedForExecution(approvedPlan.planId);
        expect(decision.allowed).toBe(true);
        expect(decision.cycleStatus).toBe("failed_after_max_rounds");
    });
    it("allows degraded confirm when reject only comes from degraded judge fallback blocking marker", () => {
        savePlans(intent, [approvedPlan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [approvedPlan.planId],
            cycleStatus: "failed_after_max_rounds",
            planJudgements: [{
                    ...makeReviseJudgement(approvedPlan.planId),
                    decision: "reject",
                    totalScore: 42,
                    blockingIssues: [
                        {
                            code: "judge_output_unstable_with_hard_constraints",
                            severity: "blocking",
                            message: "fallback marker",
                            dimensionKey: "constraint_satisfaction",
                            fixHint: "retry",
                        },
                    ],
                    warnings: [
                        {
                            code: "judge_output_unstable",
                            severity: "warning",
                            message: "fallback used",
                            dimensionKey: "communication_quality",
                            fixHint: "retry",
                        },
                    ],
                }],
        });
        const aggregate = getLifecycleAggregateByPlanId(approvedPlan.planId);
        if (!aggregate?.planningCycle) {
            throw new Error("Expected aggregate with planning cycle.");
        }
        aggregate.planningCycle = {
            ...aggregate.planningCycle,
            judgeSummary: "failed; no approved plan; best plan-approved; degraded review",
        };
        savePlanningReview(aggregate.requestId, aggregate.planningCycle, aggregate.planJudgements);
        const decision = ensurePlanApprovedForExecution(approvedPlan.planId);
        expect(decision.allowed).toBe(true);
    });
    it("blocks when the approved plan is missing a pass judgement", () => {
        savePlans(intent, [approvedPlan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            approvedPlanId: approvedPlan.planId,
            candidatePlanIds: [approvedPlan.planId],
            planJudgements: [makePassJudgement("another-plan")],
        });
        try {
            ensurePlanApprovedForExecution(approvedPlan.planId);
        }
        catch (error) {
            expect(error).toBeInstanceOf(ExecutionGateError);
            expect(error.decision.blockedReason).toBe("judgement_missing");
            return;
        }
        throw new Error("Expected execution gate to block.");
    });
});
