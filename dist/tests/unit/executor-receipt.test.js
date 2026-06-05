import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
import { callLlm } from "../../src/agent/llm-client.js";
import { confirmPlan } from "../../src/agent/executor.js";
import { savePlans } from "../../src/agent/plan-store.js";
import { generatePlans } from "../../src/agent/planner.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { persistPlanningReview } from "../helpers/planning-review.js";
const mockedCallLlm = vi.mocked(callLlm);
const coupleIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-exec",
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
    optionalAddOns: ["flowers"],
    needsReview: false,
});
const friendIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-exec-friend",
        rawText: "下午和朋友出去玩，先确认活动再说",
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
        adults: 4,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: [],
    },
    keywords: ["朋友"],
    optionalAddOns: [],
    needsReview: false,
});
describe("confirmPlan enriched receipt", () => {
    it("uses recommended add-ons by default and keeps existing receipt behavior", async () => {
        mockedCallLlm.mockReset();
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
            content: [],
        });
        const [plan] = await generatePlans(coupleIntent);
        persistPlanningReview({
            requestId: coupleIntent.request.requestId,
            approvedPlanId: plan.planId,
            candidatePlanIds: [plan.planId],
        });
        const summary = await confirmPlan(plan.planId);
        expect(summary.selectedAddOns).toEqual(expect.arrayContaining(["flowers", "gift"]));
        expect(summary.usedRecommendedAddOns).toBe(true);
        expect(summary.actions.some((action) => action.message.length > 0)).toBe(true);
        expect(summary.actions.filter((action) => action.actionType === "order_addon")).toHaveLength(2);
        expect(summary.executionStatus).toBe("partially_ready");
        expect(summary.readyToGo).toBe(true);
        expect(summary.restaurantBookingSummary).toMatchObject({
            partySize: 2,
            arrivalHint: "建议按预订时间前后 10-15 分钟内到店",
        });
        expect(summary.movieTicketSummary).toBeUndefined();
        expect(summary.performanceTicketSummary).toBeUndefined();
        expect(summary.venueVisitSummary).toBeUndefined();
        expect(summary.ktvBookingSummary).toBeUndefined();
    });
    it("marks the plan as needing attention when a blocking booking fails", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "展览 + 河岸巡游",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_couple_river_cruise",
                                startTime: "14:00",
                                endTime: "15:30",
                                notes: ["booking required"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_friends_bistro",
                                startTime: "16:00",
                                endTime: "17:30",
                                notes: ["group dinner"],
                            },
                        ],
                        notes: ["booking pressure"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const [plan] = await generatePlans(friendIntent);
        persistPlanningReview({
            requestId: friendIntent.request.requestId,
            approvedPlanId: plan.planId,
            candidatePlanIds: [plan.planId],
        });
        const summary = await confirmPlan(plan.planId);
        expect(summary.executionStatus).toBe("needs_attention");
        expect(summary.readyToGo).toBe(false);
        expect(summary.blockingIssues.length).toBeGreaterThan(0);
        expect(summary.receiptSummary.some((line) => line.includes("暂时不能按原计划直接出发"))).toBe(true);
        expect(summary.nextSteps).toContain("你也可以直接改时间、地点、人数或偏好，我会基于当前会话重新规划。");
        expect(summary.restaurantBookingSummary).toMatchObject({
            partySize: 4,
            arrivalHint: "已加入队列，建议到店前再确认当前叫号进度",
        });
        expect(summary.performanceTicketSummary).toBeUndefined();
    });
    it("adds movie ticket summary for cinema-like activities", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "电影 + 晚餐",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_couple_movie_cinema",
                                startTime: "15:20",
                                endTime: "17:10",
                                notes: ["movie date"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_couple_bistro",
                                startTime: "17:30",
                                endTime: "19:00",
                                notes: ["quiet table"],
                            },
                        ],
                        notes: ["movie night"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const [plan] = await generatePlans(coupleIntent);
        persistPlanningReview({
            requestId: coupleIntent.request.requestId,
            approvedPlanId: plan.planId,
            candidatePlanIds: [plan.planId],
        });
        const summary = await confirmPlan(plan.planId);
        expect(summary.movieTicketSummary).toEqual({
            venueName: "Moonbeam Cinema",
            mockShowTime: "15:20",
            ticketCount: 2,
            arrivalHint: "建议开场前 15 分钟到场取票或检票",
        });
        expect(summary.performanceTicketSummary).toBeUndefined();
    });
    it("adds performance ticket summary for theatre-like activities and excludes movie summary", async () => {
        const plan = planCandidateSchema.parse({
            planId: "plan-performance",
            title: "剧场演出 + 晚餐",
            suitabilityScore: 81,
            fallbackLevel: "primary",
            reservationNeeded: true,
            shareMessage: "先去剧场看演出，再去吃饭。",
            rationale: "performance outing for couple",
            fitSummary: ["theatre venue", "easy dinner transfer"],
            recommendedAddOns: [],
            executionPreview: ["book performance", "reserve dinner table"],
            executionReminders: [],
            operationalRiskLevel: "medium",
            fallbackStrategySummary: [],
            readyToGoChecklist: ["确认演出票", "确认餐厅预订"],
            executionPolicySummary: [],
            notes: [],
            steps: [
                {
                    stepId: "activity-performance",
                    stepType: "activity",
                    targetId: "activity_couple_art_cafe",
                    targetName: "Grand Theatre",
                    startTime: "19:30",
                    endTime: "21:00",
                    durationMinutes: 90,
                    executionPolicy: "required",
                    failureImpact: "blocker",
                    notes: ["performance night", "theatre"],
                },
                {
                    stepId: "meal-performance",
                    stepType: "meal",
                    targetId: "restaurant_couple_bistro",
                    targetName: "Quiet Hearth Bistro",
                    startTime: "21:10",
                    endTime: "22:20",
                    durationMinutes: 70,
                    executionPolicy: "required",
                    failureImpact: "degrade",
                    notes: ["late dinner"],
                },
            ],
        });
        savePlans(coupleIntent, [plan]);
        persistPlanningReview({
            requestId: coupleIntent.request.requestId,
            approvedPlanId: plan.planId,
            candidatePlanIds: [plan.planId],
        });
        const summary = await confirmPlan(plan.planId);
        expect(summary.performanceTicketSummary).toEqual({
            venueName: "Grand Theatre",
            mockShowTime: "19:30",
            ticketCount: 2,
            arrivalHint: "建议开场前 20 分钟到场检票",
        });
        expect(summary.movieTicketSummary).toBeUndefined();
    });
    it("adds venue visit summary for museum and gallery activities", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "展览 + 晚餐",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_friends_gallery",
                                startTime: "15:30",
                                endTime: "16:50",
                                notes: ["gallery visit"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_friends_bistro",
                                startTime: "17:10",
                                endTime: "18:30",
                                notes: ["group dinner"],
                            },
                        ],
                        notes: ["gallery night"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const [plan] = await generatePlans(friendIntent);
        persistPlanningReview({
            requestId: friendIntent.request.requestId,
            approvedPlanId: plan.planId,
            candidatePlanIds: [plan.planId],
        });
        const summary = await confirmPlan(plan.planId);
        expect(summary.venueVisitSummary).toEqual({
            venueName: "West Bund Photo Gallery",
            mockEntryWindow: "15:30",
            visitorCount: 4,
            entryHint: "建议提前 10 分钟到场核验预约信息",
        });
        expect(summary.performanceTicketSummary).toBeUndefined();
    });
});
