import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
import { callLlm } from "../../src/agent/llm-client.js";
import { confirmPlan } from "../../src/agent/executor.js";
import { generatePlans } from "../../src/agent/planner.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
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
    it("uses recommended add-ons by default and adds action messages, outcome message, and next steps", async () => {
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
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "陶艺 + 晚餐", steps: [{ stepType: "activity", targetId: "activity_couple_art_cafe", startTime: "15:00", endTime: "16:40", notes: ["indoor date"] }, { stepType: "meal", targetId: "restaurant_couple_bistro", startTime: "17:00", endTime: "18:30", notes: ["quiet table"] }], notes: ["primary"] }] }), citations: null }],
        });
        const [plan] = await generatePlans(coupleIntent);
        const summary = await confirmPlan(plan.planId);
        expect(summary.selectedAddOns).toEqual(expect.arrayContaining(["flowers", "gift"]));
        expect(summary.usedRecommendedAddOns).toBe(true);
        expect(summary.actions.some((action) => action.message.length > 0)).toBe(true);
        expect(summary.actions.filter((action) => action.actionType === "order_addon")).toHaveLength(2);
        expect(summary.actions.find((action) => action.actionType === "send_share")?.message).toContain("已生成并发送分享文案");
        expect(summary.receiptSummary[0]).toContain("已完成");
        expect(summary.executionStatus).toBe("partially_ready");
        expect(summary.readyToGo).toBe(true);
        expect(summary.degradedExperienceNotes.length).toBeGreaterThan(0);
        expect(summary.outcomeMessage).toContain("核心行程可执行");
        expect(summary.nextSteps.some((line) => line.includes("add-on") || line.includes("附加服务"))).toBe(true);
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
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "展览 + 河岸巡游", steps: [{ stepType: "activity", targetId: "activity_couple_river_cruise", startTime: "14:00", endTime: "15:30", notes: ["booking required"] }, { stepType: "meal", targetId: "restaurant_friends_bistro", startTime: "16:00", endTime: "17:30", notes: ["group dinner"] }], notes: ["booking pressure"] }] }), citations: null }],
        });
        const [plan] = await generatePlans(friendIntent);
        const summary = await confirmPlan(plan.planId);
        expect(summary.executionStatus).toBe("needs_attention");
        expect(summary.readyToGo).toBe(false);
        expect(summary.blockingIssues.length).toBeGreaterThan(0);
        expect(summary.nextSteps.some((line) => line.includes("活动预订") || line.includes("关键预订"))).toBe(true);
    });
});
