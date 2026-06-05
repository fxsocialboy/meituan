import { existsSync, rmSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/planner.js", () => ({
    generatePlans: vi.fn(),
}));
vi.mock("../../src/agent/plan-prejudge.js", () => ({
    buildPreJudgeEvidenceBatch: vi.fn(),
}));
vi.mock("../../src/agent/plan-judge.js", () => ({
    judgePlans: vi.fn(),
}));
import { buildPreJudgeEvidenceBatch } from "../../src/agent/plan-prejudge.js";
import { judgePlans } from "../../src/agent/plan-judge.js";
import { getEventLogPath } from "../../src/agent/logger.js";
import { readLoggedEvents } from "../../src/agent/log-viewer.js";
import { runPlanningCycle } from "../../src/agent/planning-orchestrator.js";
import { generatePlans } from "../../src/agent/planner.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { preJudgeEvidenceSchema } from "../../src/domain/plan-prejudge.js";
const mockedGeneratePlans = vi.mocked(generatePlans);
const mockedBuildPreJudgeEvidenceBatch = vi.mocked(buildPreJudgeEvidenceBatch);
const mockedJudgePlans = vi.mocked(judgePlans);
const logPath = getEventLogPath();
const baseIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-orchestrator",
        rawText: "今天下午和朋友在海淀附近玩4小时",
        scenarioHint: "friends",
        locationText: "北京海淀",
        location: {
            queryText: "北京海淀",
            displayName: "北京市海淀区",
            city: "北京",
            district: "海淀区",
            province: "北京",
            country: "中国",
            coordinates: { lat: 39.9854, lng: 116.3055 },
            provider: "mock",
            confidence: 0.95,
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
    keywords: ["朋友"],
    optionalAddOns: [],
    needsReview: false,
});
function makePlan(planId, title, score = 80) {
    return planCandidateSchema.parse({
        planId,
        title,
        suitabilityScore: score,
        fallbackLevel: "primary",
        reservationNeeded: false,
        rationale: "fit",
        fitSummary: ["close"],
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
                stepId: `${planId}-activity`,
                stepType: "activity",
                targetId: `${planId}-activity-target`,
                targetName: "Activity",
                startTime: "14:00",
                endTime: "15:00",
                notes: [],
            },
            {
                stepId: `${planId}-meal`,
                stepType: "meal",
                targetId: `${planId}-meal-target`,
                targetName: "Meal",
                startTime: "15:20",
                endTime: "16:30",
                notes: [],
            },
        ],
    });
}
function makeEvidence(planId) {
    return preJudgeEvidenceSchema.parse({
        planId,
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
        fallbackCoverage: "good",
    });
}
describe("planning orchestrator", () => {
    it("returns an approved plan on the first round and orders the approved plan first", async () => {
        const planA = makePlan("plan-a", "A", 75);
        const planB = makePlan("plan-b", "B", 82);
        mockedGeneratePlans.mockReset();
        mockedBuildPreJudgeEvidenceBatch.mockReset();
        mockedJudgePlans.mockReset();
        if (existsSync(logPath)) {
            rmSync(logPath, { force: true });
        }
        mockedGeneratePlans.mockResolvedValueOnce([planA, planB]);
        mockedBuildPreJudgeEvidenceBatch.mockResolvedValueOnce([makeEvidence("plan-a"), makeEvidence("plan-b")]);
        mockedJudgePlans.mockResolvedValueOnce({
            finalDecision: "approved",
            approvedPlanId: "plan-b",
            bestPlanId: "plan-b",
            reviewStability: "stable",
            feedbackForPlanner: undefined,
            planJudgements: [
                {
                    planId: "plan-a",
                    decision: "revise",
                    totalScore: 70,
                    scoreBand: "borderline",
                    confidence: 0.8,
                    dimensionScores: [],
                    blockingIssues: [],
                    warnings: [],
                    strengths: [],
                    plannerFeedback: { summary: "fix a", instructions: [], keep: [], change: [], avoid: [] },
                    shouldRetryPlanning: true,
                },
                {
                    planId: "plan-b",
                    decision: "pass",
                    totalScore: 88,
                    scoreBand: "good",
                    confidence: 0.9,
                    dimensionScores: [],
                    blockingIssues: [],
                    warnings: [],
                    strengths: [],
                    plannerFeedback: { summary: "keep b", instructions: [], keep: [], change: [], avoid: [] },
                    shouldRetryPlanning: false,
                },
            ],
        });
        const result = await runPlanningCycle({
            rawUserInput: baseIntent.request.rawText,
            intent: baseIntent,
        });
        expect(result.status).toBe("approved");
        expect(result.round).toBe(1);
        expect(result.approvedPlanId).toBe("plan-b");
        expect(result.candidatePlans[0]?.planId).toBe("plan-b");
        expect(mockedGeneratePlans).toHaveBeenCalledWith(baseIntent, { feedback: undefined, currentRound: 1 });
        const events = readLoggedEvents().filter((event) => event.requestId === baseIntent.request.requestId);
        expect(events.some((event) => event.eventType === "judge.plan_approved" && event.planId === "plan-b")).toBe(true);
    });
    it("replans with planner feedback and can approve on the second round", async () => {
        const roundOnePlan = makePlan("plan-a", "Round 1");
        const roundTwoPlan = makePlan("plan-c", "Round 2", 90);
        const feedback = {
            summary: "replace dinner",
            instructions: ["pick a steadier restaurant"],
            keep: ["activity block"],
            change: ["restaurant"],
            avoid: ["long queue"],
        };
        mockedGeneratePlans.mockReset();
        mockedBuildPreJudgeEvidenceBatch.mockReset();
        mockedJudgePlans.mockReset();
        if (existsSync(logPath)) {
            rmSync(logPath, { force: true });
        }
        mockedGeneratePlans
            .mockResolvedValueOnce([roundOnePlan])
            .mockResolvedValueOnce([roundTwoPlan]);
        mockedBuildPreJudgeEvidenceBatch
            .mockResolvedValueOnce([makeEvidence("plan-a")])
            .mockResolvedValueOnce([makeEvidence("plan-c")]);
        mockedJudgePlans
            .mockResolvedValueOnce({
            finalDecision: "replan",
            approvedPlanId: undefined,
            bestPlanId: "plan-a",
            reviewStability: "stable",
            feedbackForPlanner: feedback,
            planJudgements: [
                {
                    planId: "plan-a",
                    decision: "revise",
                    totalScore: 72,
                    scoreBand: "borderline",
                    confidence: 0.82,
                    dimensionScores: [],
                    blockingIssues: [],
                    warnings: [],
                    strengths: [],
                    plannerFeedback: feedback,
                    shouldRetryPlanning: true,
                },
            ],
        })
            .mockResolvedValueOnce({
            finalDecision: "approved",
            approvedPlanId: "plan-c",
            bestPlanId: "plan-c",
            reviewStability: "stable",
            feedbackForPlanner: undefined,
            planJudgements: [
                {
                    planId: "plan-c",
                    decision: "pass",
                    totalScore: 90,
                    scoreBand: "good",
                    confidence: 0.9,
                    dimensionScores: [],
                    blockingIssues: [],
                    warnings: [],
                    strengths: [],
                    plannerFeedback: feedback,
                    shouldRetryPlanning: false,
                },
            ],
        });
        const result = await runPlanningCycle({
            rawUserInput: baseIntent.request.rawText,
            normalizedUserInputs: [baseIntent.request.rawText],
            intent: baseIntent,
        });
        expect(result.status).toBe("approved");
        expect(result.round).toBe(2);
        expect(mockedGeneratePlans).toHaveBeenNthCalledWith(2, baseIntent, { feedback, currentRound: 2 });
        const events = readLoggedEvents().filter((event) => event.requestId === baseIntent.request.requestId);
        expect(events.some((event) => event.eventType === "planner.replan_requested")).toBe(true);
        expect(events.some((event) => event.eventType === "judge.plan_approved" && event.planId === "plan-c")).toBe(true);
    });
    it("returns failed_after_max_rounds when all review rounds are exhausted", async () => {
        const feedback = {
            summary: "still failing",
            instructions: ["retry"],
            keep: [],
            change: ["meal"],
            avoid: ["distance"],
        };
        mockedGeneratePlans.mockReset();
        mockedBuildPreJudgeEvidenceBatch.mockReset();
        mockedJudgePlans.mockReset();
        if (existsSync(logPath)) {
            rmSync(logPath, { force: true });
        }
        mockedGeneratePlans
            .mockResolvedValueOnce([makePlan("plan-1", "Round 1")])
            .mockResolvedValueOnce([makePlan("plan-2", "Round 2")])
            .mockResolvedValueOnce([makePlan("plan-3", "Round 3")]);
        mockedBuildPreJudgeEvidenceBatch
            .mockResolvedValueOnce([makeEvidence("plan-1")])
            .mockResolvedValueOnce([makeEvidence("plan-2")])
            .mockResolvedValueOnce([makeEvidence("plan-3")]);
        mockedJudgePlans
            .mockResolvedValueOnce({
            finalDecision: "replan",
            approvedPlanId: undefined,
            bestPlanId: "plan-1",
            reviewStability: "stable",
            feedbackForPlanner: feedback,
            planJudgements: [{
                    planId: "plan-1",
                    decision: "revise",
                    totalScore: 70,
                    scoreBand: "borderline",
                    confidence: 0.8,
                    dimensionScores: [],
                    blockingIssues: [],
                    warnings: [],
                    strengths: [],
                    plannerFeedback: feedback,
                    shouldRetryPlanning: true,
                }],
        })
            .mockResolvedValueOnce({
            finalDecision: "replan",
            approvedPlanId: undefined,
            bestPlanId: "plan-2",
            reviewStability: "stable",
            feedbackForPlanner: feedback,
            planJudgements: [{
                    planId: "plan-2",
                    decision: "revise",
                    totalScore: 69,
                    scoreBand: "borderline",
                    confidence: 0.8,
                    dimensionScores: [],
                    blockingIssues: [],
                    warnings: [],
                    strengths: [],
                    plannerFeedback: feedback,
                    shouldRetryPlanning: true,
                }],
        })
            .mockResolvedValueOnce({
            finalDecision: "failed",
            approvedPlanId: undefined,
            bestPlanId: "plan-3",
            reviewStability: "stable",
            feedbackForPlanner: feedback,
            planJudgements: [{
                    planId: "plan-3",
                    decision: "reject",
                    totalScore: 55,
                    scoreBand: "weak",
                    confidence: 0.84,
                    dimensionScores: [],
                    blockingIssues: [],
                    warnings: [],
                    strengths: [],
                    plannerFeedback: feedback,
                    shouldRetryPlanning: true,
                }],
        });
        const result = await runPlanningCycle({
            rawUserInput: baseIntent.request.rawText,
            intent: baseIntent,
        });
        expect(result.status).toBe("failed_after_max_rounds");
        expect(result.round).toBe(3);
        expect(result.bestPlanId).toBe("plan-3");
        expect(result.planningCycle.status).toBe("failed_after_max_rounds");
        const events = readLoggedEvents().filter((event) => event.requestId === baseIntent.request.requestId);
        expect(events.some((event) => event.eventType === "planner.replan_exhausted")).toBe(true);
        expect(events.some((event) => event.eventType === "judge.plan_failed" && event.planId === "plan-3")).toBe(true);
    });
});
