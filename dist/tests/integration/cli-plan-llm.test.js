import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
import { confirmPlan } from "../../src/agent/executor.js";
import { getLifecycleStatusByRequestId, recordFeedback, trackTripEvent } from "../../src/agent/lifecycle-service.js";
import { generatePlans } from "../../src/agent/planner.js";
import { callLlm } from "../../src/agent/llm-client.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { persistPlanningReview } from "../helpers/planning-review.js";
const mockedCallLlm = vi.mocked(callLlm);
const friendsIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-integration",
        rawText: "今天下午和朋友出去玩几个小时，4个人，别太远",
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
        durationHours: 5,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "flexible",
        celebrationType: "none",
        mobilityNeeds: [],
        status: "received",
    },
    outingMode: "friends",
    groupProfile: {
        groupType: "friends",
        adults: 4,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: ["4 adults", "2 men", "2 women"],
    },
    keywords: ["朋友", "4个人"],
    optionalAddOns: ["cake", "flowers"],
    needsReview: false,
});
describe("plan to confirm integration", () => {
    it("keeps the confirm flow working with stored agent plans", async () => {
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "展览 + 聚餐",
                        shareMessage: "搞定了，下午 14:00 出发，先去West Bund Photo Gallery，然后去Lane 8 Social Bistro，发给朋友们确认就行。",
                        reservationNeeded: true,
                        suitabilityScore: 90,
                        notes: ["primary"],
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_friends_gallery",
                                startTime: "14:00",
                                endTime: "15:40",
                                notes: ["gallery visit"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_friends_bistro",
                                startTime: "16:00",
                                endTime: "17:30",
                                notes: ["sharing dishes"],
                            },
                        ],
                    },
                    {
                        title: "Citywalk + Cafe",
                        shareMessage: "搞定了，下午 14:00 出发，先去Old Street Citywalk Snack Route，然后去Near Home Garden Cafe，发给朋友们确认就行。",
                        reservationNeeded: false,
                        suitabilityScore: 82,
                        notes: ["fallback"],
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_friends_citywalk",
                                startTime: "14:00",
                                endTime: "16:00",
                                notes: ["citywalk"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_shared_cafe",
                                startTime: "16:15",
                                endTime: "17:30",
                                notes: ["relaxed meal"],
                            },
                        ],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "展览 + 聚餐", shareMessage: "搞定了，下午 14:00 出发，先去West Bund Photo Gallery，然后去Lane 8 Social Bistro，发给朋友们确认就行。", reservationNeeded: true, suitabilityScore: 90, notes: ["primary"], steps: [{ stepType: "activity", targetId: "activity_friends_gallery", startTime: "14:00", endTime: "15:40", notes: ["gallery visit"] }, { stepType: "meal", targetId: "restaurant_friends_bistro", startTime: "16:00", endTime: "17:30", notes: ["sharing dishes"] }] }, { title: "Citywalk + Cafe", shareMessage: "搞定了，下午 14:00 出发，先去Old Street Citywalk Snack Route，然后去Near Home Garden Cafe，发给朋友们确认就行。", reservationNeeded: false, suitabilityScore: 82, notes: ["fallback"], steps: [{ stepType: "activity", targetId: "activity_friends_citywalk", startTime: "14:00", endTime: "16:00", notes: ["citywalk"] }, { stepType: "meal", targetId: "restaurant_shared_cafe", startTime: "16:15", endTime: "17:30", notes: ["relaxed meal"] }] }] }), citations: null }],
        });
        const plans = await generatePlans(friendsIntent);
        expect(plans).toHaveLength(2);
        expect(plans[0].steps.some((step) => step.stepType === "activity")).toBe(true);
        expect(plans[0].steps.some((step) => step.stepType === "meal")).toBe(true);
        expect(plans[0].title).toBe("Citywalk + Cafe");
        expect(plans[0].fallbackLevel).toBe("primary");
        expect(plans[1].title).toBe("展览 + 聚餐");
        expect(plans[1].rationale).toContain("backup choice with lower execution risk");
        const reserveHeavyPlan = plans.find((plan) => plan.title === "展览 + 聚餐");
        expect(reserveHeavyPlan).toBeDefined();
        persistPlanningReview({
            requestId: friendsIntent.request.requestId,
            approvedPlanId: reserveHeavyPlan.planId,
            candidatePlanIds: plans.map((plan) => plan.planId),
        });
        const summary = await confirmPlan(reserveHeavyPlan.planId, ["cake", "flowers"]);
        expect(summary.selectedAddOns).toEqual(["cake", "flowers"]);
        expect(summary.usedRecommendedAddOns).toBe(false);
        expect(summary.actions.map((action) => action.actionType)).toEqual([
            "join_waitlist",
            "reserve_restaurant",
            "hold_activity_slot",
            "book_activity",
            "order_addon",
            "order_addon",
            "send_share",
        ]);
        expect(summary.actions[0]?.message).toContain("已加入排队队列");
        expect(summary.receiptSummary[0]).toContain("已完成");
        expect(summary.actions.find((action) => action.actionType === "order_addon" && action.status === "failed")?.failureReason).toBe("Local florist unavailable");
        trackTripEvent(friendsIntent.request.requestId, "completed", "friends finished outing");
        recordFeedback(friendsIntent.request.requestId, {
            requestId: friendsIntent.request.requestId,
            planId: reserveHeavyPlan.planId,
            overallRating: 4,
            wouldReuse: true,
            liked: ["gallery"],
            disliked: ["long_queue"],
            stepFeedback: [],
            budgetFit: "good",
            pacingFit: "good",
            weatherFit: "good",
            mobilityFit: "good",
            addOnFeedback: [],
            freeformNotes: "good flow",
            normalizedSignals: ["queue_too_long"],
        });
        const lifecycle = getLifecycleStatusByRequestId(friendsIntent.request.requestId);
        expect(lifecycle.lifecycleState).toBe("evaluated");
        expect(lifecycle.tripEvents.at(-1)?.eventType).toBe("completed");
        expect(lifecycle.feedback?.normalizedSignals).toContain("queue_too_long");
        expect(lifecycle.preferenceSnapshot?.negativeSignals).toContain("queue_too_long");
    });
});
