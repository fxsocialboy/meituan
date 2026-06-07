import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/planning-orchestrator.js", () => ({
    runPlanningCycle: vi.fn(),
}));
vi.mock("../../src/agent/input-gateway.js", () => ({
    analyzePlanningInput: vi.fn(),
}));
vi.mock("../../src/agent/agenda-service.js", () => ({
    getTodayAgenda: vi.fn(),
}));
vi.mock("../../src/agent/ip-geolocation-service.js", () => ({
    getAuthorizedCoarseLocation: vi.fn(),
}));
vi.mock("../../src/agent/lifecycle-service.js", () => ({
    getLifecycleStatusByRequestId: vi.fn(),
    recordFeedback: vi.fn(),
    selectPlan: vi.fn(),
    trackTripEvent: vi.fn(),
}));
vi.mock("../../src/agent/plan-store.js", () => ({
    getCurrentConversation: vi.fn(() => undefined),
    getLatestLifecycleAggregate: vi.fn(() => undefined),
}));
import { analyzePlanningInput } from "../../src/agent/input-gateway.js";
import { runPlanningCycle } from "../../src/agent/planning-orchestrator.js";
import { handleChatTurn } from "../../src/chat/router.js";
import { createChatSessionState } from "../../src/chat/session.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
const mockedAnalyzePlanningInput = vi.mocked(analyzePlanningInput);
const mockedRunPlanningCycle = vi.mocked(runPlanningCycle);
function makePlan() {
    return planCandidateSchema.parse({
        planId: "plan-outdoor-smoke",
        title: "示例方案",
        suitabilityScore: 80,
        fallbackLevel: "primary",
        reservationNeeded: false,
        rationale: "demo",
        fitSummary: ["demo"],
        recommendedAddOns: [],
        executionPreview: [],
        executionReminders: [],
        operationalRiskLevel: "low",
        fallbackStrategySummary: [],
        readyToGoChecklist: [],
        executionPolicySummary: [],
        shareMessage: "demo",
        notes: [],
        steps: [
            {
                stepId: "activity-1",
                stepType: "activity",
                targetId: "activity-1",
                targetName: "Activity",
                startTime: "14:00",
                endTime: "16:00",
                durationMinutes: 120,
                executionPolicy: "recommended",
                failureImpact: "degrade",
                notes: [],
            },
            {
                stepId: "meal-1",
                stepType: "meal",
                targetId: "meal-1",
                targetName: "Meal",
                startTime: "16:20",
                endTime: "17:50",
                durationMinutes: 90,
                executionPolicy: "required",
                failureImpact: "blocker",
                notes: [],
            },
        ],
    });
}
function makePlanningCycle(plan = makePlan(), requestId = "req-outdoor-smoke") {
    return {
        status: "approved",
        round: 1,
        candidatePlans: [plan],
        planJudgements: [],
        approvedPlanId: plan.planId,
        bestPlanId: plan.planId,
        judgeSummary: `approved ${plan.planId}`,
        planningCycle: {
            cycleId: "cycle-outdoor-smoke",
            requestId,
            round: 1,
            status: "approved",
            candidatePlanIds: [plan.planId],
            approvedPlanId: plan.planId,
            bestPlanId: plan.planId,
            judgeSummary: `approved ${plan.planId}`,
            createdAt: "2026-06-04T00:00:00.000Z",
            updatedAt: "2026-06-04T00:00:00.000Z",
        },
    };
}
describe("chat outdoor revision smoke", () => {
    it("reuses prior context when the user switches to outdoor activity", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                request: {
                    requestId: "req-outdoor-base",
                    rawText: "明天下午两点到七点想和女朋友去上海市人民广场玩，看电影和吃饭",
                    scenarioHint: "couple",
                    locationText: "上海市人民广场",
                    preferredStartTime: "14:00",
                    durationHours: 5,
                    maxDistanceKm: 5,
                    budgetLevel: "medium",
                    weatherPreference: "flexible",
                    celebrationType: "none",
                    mobilityNeeds: [],
                    mealCategories: ["unspecified"],
                    activityCategories: ["movie"],
                    planStructurePreference: "either",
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
                keywords: ["电影", "吃饭"],
                optionalAddOns: [],
                needsReview: false,
            }),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                request: {
                    requestId: "req-outdoor-revised",
                    rawText: "修改要求：我想选户外活动\nlocation: 上海市人民广场\ngroup: 和对象一起，2个人\nstart_time: 14:00开始\nduration: 5小时",
                    scenarioHint: "couple",
                    locationText: "上海市人民广场",
                    preferredStartTime: "14:00",
                    durationHours: 5,
                    maxDistanceKm: 5,
                    budgetLevel: "medium",
                    weatherPreference: "outdoor",
                    celebrationType: "none",
                    mobilityNeeds: [],
                    mealCategories: ["unspecified"],
                    activityCategories: ["outdoor_sightseeing"],
                    planStructurePreference: "either",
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
                keywords: ["户外"],
                optionalAddOns: [],
                needsReview: false,
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle(makePlan(), "req-outdoor-base"))
            .mockResolvedValueOnce(makePlanningCycle(makePlan(), "req-outdoor-revised"));
        const session = createChatSessionState();
        await handleChatTurn("明天下午两点到七点想和女朋友去上海市人民广场玩，看电影和吃饭", session);
        const reply = await handleChatTurn("我想选户外活动", session);
        const secondCall = mockedAnalyzePlanningInput.mock.calls[1];
        expect(secondCall?.[0]).toContain("修改要求：我想选户外活动");
        expect(secondCall?.[0]).toContain("location: 上海市人民广场");
        expect(secondCall?.[0]).toContain("group:");
        expect(secondCall?.[0]).toContain("start_time:");
        expect(secondCall?.[0]).toContain("duration:");
        expect(reply.text).toContain("更新后的方案");
    });
});
