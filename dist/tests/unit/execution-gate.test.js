import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ExecutionGateError, ensurePlanApprovedForExecution } from "../../src/agent/execution-gate.js";
import { savePlans } from "../../src/agent/plan-store.js";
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
