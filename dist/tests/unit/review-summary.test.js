import { describe, expect, it } from "vitest";
import { formatPlanningReviewSummary } from "../../src/cli/review-summary.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { requestLifecycleAggregateSchema } from "../../src/domain/lifecycle.js";
import { persistPlanningReview } from "../helpers/planning-review.js";
const intent = parsedIntentSchema.parse({
    request: {
        requestId: "req-review-summary",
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
const plan = planCandidateSchema.parse({
    planId: "plan-approved",
    title: "电影 + 吃饭",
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
        expect(output).toContain("规划状态：已评审通过");
        expect(output).toContain("规划评审轮次：第 1 轮");
        expect(output).toContain(`已批准方案：${plan.planId}`);
        expect(output).toContain(`当前方案 ${plan.planId}：已批准，可确认执行`);
    });
    it("shows best-effort status after max rounds", () => {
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
        const output = formatPlanningReviewSummary(aggregate);
        expect(output).toContain("规划状态：已达到最大重规划轮次，仅有 best-effort 结果");
        expect(output).toContain(`当前方案 ${plan.planId}：best-effort，仅供参考，不可确认`);
        expect(output).toContain("失败说明");
        expect(output).toContain("建议");
    });
    it("shows confirmable degraded wording for best-effort plans that can still be executed", () => {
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
            planJudgements: [{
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
                        {
                            code: "judge_llm_failed",
                            severity: "warning",
                            message: "llm failed",
                            dimensionKey: "communication_quality",
                            fixHint: "retry",
                        },
                    ],
                }],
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
        const output = formatPlanningReviewSummary(aggregate);
        expect(output).toContain(`当前方案 ${plan.planId}：best-effort，但可继续确认执行`);
    });
    it("shows degraded-review wording when judge summary indicates fallback review", () => {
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
        const output = formatPlanningReviewSummary(aggregate);
        expect(output).toContain("degraded review");
        expect(output).toContain("结构化输出未稳定完成");
        expect(output).toContain("可以直接重试一次");
    });
    it("explains time-window conflict more explicitly when review summary indicates timing overrun", () => {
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
            planJudgements: [{
                    ...persisted.planJudgements[0],
                    plannerFeedback: {
                        ...persisted.planJudgements[0].plannerFeedback,
                        summary: "Schedule is too tight for the requested movie and meal sequence.",
                        instructions: ["Reduce one stop or extend the available outing window."],
                    },
                    warnings: [{
                            code: "time_window_moderate_overrun",
                            severity: "warning",
                            message: "The plan slightly overruns the requested window.",
                            dimensionKey: "time_pacing",
                            fixHint: "Extend the time window or shorten the itinerary.",
                        }],
                }],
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
        const output = formatPlanningReviewSummary(aggregate);
        expect(output).toContain("时间窗口比较紧");
        expect(output).toContain("延长可玩时长");
    });
    it("explains nearby supply shortage more explicitly when review summary indicates no feasible nearby plan", () => {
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
            planJudgements: [{
                    ...persisted.planJudgements[0],
                    plannerFeedback: {
                        ...persisted.planJudgements[0].plannerFeedback,
                        summary: "No feasible nearby plan was available after tool-backed planning.",
                        instructions: ["Try a broader radius or a different activity type."],
                    },
                    blockingIssues: [{
                            code: "nearby_supply_unavailable",
                            severity: "blocking",
                            message: "No nearby activity supply matched the request.",
                            dimensionKey: "executability",
                            fixHint: "Change location, widen radius, or switch activity type.",
                        }],
                }],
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
        const output = formatPlanningReviewSummary(aggregate);
        expect(output).toContain("可用供给不足");
        expect(output).toContain("换一个地点附近重新搜");
    });
});
