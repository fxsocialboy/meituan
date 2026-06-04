import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
import { confirmPlan } from "../../src/agent/executor.js";
import { getLifecycleStatusByRequestId, recordFeedback, selectPlan, trackTripEvent, } from "../../src/agent/lifecycle-service.js";
import { callLlm } from "../../src/agent/llm-client.js";
import { generatePlans } from "../../src/agent/planner.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { persistPlanningReview } from "../helpers/planning-review.js";
const mockedCallLlm = vi.mocked(callLlm);
const storeSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const storePath = resolve(process.cwd(), ".claude", "tmp", `outing-plan-store${storeSuffix}.json`);
const coupleIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-lifecycle",
        rawText: "今天下午想和对象约会，室内一点，预算中等",
        scenarioHint: "couple",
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
        preferredStartTime: "15:00",
        durationHours: 5,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "indoor",
        celebrationType: "anniversary",
        mobilityNeeds: [],
        status: "received",
    },
    outingMode: "couple",
    groupProfile: {
        groupType: "couple",
        adults: 2,
        children: 0,
        childAges: [],
        dietaryNotes: ["dieting-friendly"],
        socialNotes: ["date night"],
    },
    keywords: ["约会", "纪念日"],
    optionalAddOns: [],
    needsReview: false,
});
function mockCouplePlan() {
    mockedCallLlm.mockResolvedValueOnce({
        text: JSON.stringify({
            plans: [
                {
                    title: "陶艺 + 晚餐",
                    steps: [
                        {
                            stepType: "activity",
                            targetId: "activity_couple_art_cafe",
                            startTime: "15:00",
                            endTime: "16:40",
                            notes: ["indoor date"],
                        },
                        {
                            stepType: "meal",
                            targetId: "restaurant_couple_bistro",
                            startTime: "17:00",
                            endTime: "18:30",
                            notes: ["quiet table"],
                        },
                    ],
                    notes: ["primary"],
                },
            ],
        }),
        stopReason: "end_turn",
        content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "陶艺 + 晚餐", steps: [{ stepType: "activity", targetId: "activity_couple_art_cafe", startTime: "15:00", endTime: "16:40", notes: ["indoor date"] }, { stepType: "meal", targetId: "restaurant_couple_bistro", startTime: "17:00", endTime: "18:30", notes: ["quiet table"] }], notes: ["primary"] }] }), citations: null }],
    });
}
beforeEach(() => {
    mockedCallLlm.mockReset();
    if (existsSync(storePath)) {
        rmSync(storePath, { force: true });
    }
});
describe("lifecycle flywheel", () => {
    it("persists status transitions, trip events, and feedback snapshot", async () => {
        mockCouplePlan();
        const [plan] = await generatePlans(coupleIntent);
        persistPlanningReview({
            requestId: coupleIntent.request.requestId,
            approvedPlanId: plan.planId,
            candidatePlanIds: [plan.planId],
        });
        expect(getLifecycleStatusByRequestId(coupleIntent.request.requestId).lifecycleState).toBe("planned");
        selectPlan(plan.planId);
        expect(getLifecycleStatusByRequestId(coupleIntent.request.requestId).selectedPlanId).toBe(plan.planId);
        expect(getLifecycleStatusByRequestId(coupleIntent.request.requestId).lifecycleState).toBe("selected");
        await confirmPlan(plan.planId);
        const afterConfirm = getLifecycleStatusByRequestId(coupleIntent.request.requestId);
        expect(afterConfirm.confirmedPlanId).toBe(plan.planId);
        expect(afterConfirm.executionSummary?.planId).toBe(plan.planId);
        expect(["ready_to_go", "attention_needed", "failed"]).toContain(afterConfirm.lifecycleState);
        expect(afterConfirm.securedReservationRefs.length).toBeGreaterThan(0);
        trackTripEvent(coupleIntent.request.requestId, "completed", "all good");
        expect(getLifecycleStatusByRequestId(coupleIntent.request.requestId).lifecycleState).toBe("consumed");
        recordFeedback(coupleIntent.request.requestId, {
            requestId: coupleIntent.request.requestId,
            planId: plan.planId,
            overallRating: 5,
            wouldReuse: true,
            liked: ["quiet dinner", "pottery"],
            disliked: [],
            stepFeedback: [],
            budgetFit: "good",
            pacingFit: "good",
            weatherFit: "good",
            mobilityFit: "good",
            addOnFeedback: [{ addon: "gift", rating: 5, note: "worked well" }],
            freeformNotes: "great outing",
            normalizedSignals: ["prefer_quiet_dinner"],
        });
        const afterFeedback = getLifecycleStatusByRequestId(coupleIntent.request.requestId);
        expect(afterFeedback.lifecycleState).toBe("evaluated");
        expect(afterFeedback.feedback?.overallRating).toBe(5);
        expect(afterFeedback.preferenceSnapshot?.preferredAddOns).toContain("gift");
        expect(afterFeedback.preferenceSnapshot?.positiveSignals).toContain("prefer_quiet_dinner");
    });
    it("does not cross-wire state when two requests generate the same activity and restaurant combination", async () => {
        const intentA = parsedIntentSchema.parse({
            ...coupleIntent,
            request: {
                ...coupleIntent.request,
                requestId: "req-cross-a",
            },
        });
        const intentB = parsedIntentSchema.parse({
            ...coupleIntent,
            request: {
                ...coupleIntent.request,
                requestId: "req-cross-b",
            },
        });
        mockCouplePlan();
        const [planA] = await generatePlans(intentA);
        persistPlanningReview({
            requestId: intentA.request.requestId,
            approvedPlanId: planA.planId,
            candidatePlanIds: [planA.planId],
        });
        mockCouplePlan();
        const [planB] = await generatePlans(intentB);
        persistPlanningReview({
            requestId: intentB.request.requestId,
            approvedPlanId: planB.planId,
            candidatePlanIds: [planB.planId],
        });
        expect(planA.planId).not.toBe(planB.planId);
        selectPlan(planB.planId);
        const aggregateAAfterSelect = getLifecycleStatusByRequestId(intentA.request.requestId);
        const aggregateBAfterSelect = getLifecycleStatusByRequestId(intentB.request.requestId);
        expect(aggregateAAfterSelect.selectedPlanId).toBeUndefined();
        expect(aggregateBAfterSelect.selectedPlanId).toBe(planB.planId);
        await confirmPlan(planB.planId);
        const aggregateAAfterConfirm = getLifecycleStatusByRequestId(intentA.request.requestId);
        const aggregateBAfterConfirm = getLifecycleStatusByRequestId(intentB.request.requestId);
        expect(aggregateAAfterConfirm.confirmedPlanId).toBeUndefined();
        expect(aggregateBAfterConfirm.confirmedPlanId).toBe(planB.planId);
        expect(["ready_to_go", "attention_needed", "failed"]).toContain(aggregateBAfterConfirm.lifecycleState);
    });
});
