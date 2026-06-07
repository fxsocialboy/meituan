import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
import { runPlanningAgent } from "../../src/agent/planning-agent.js";
import { callLlm } from "../../src/agent/llm-client.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
const mockedCallLlm = vi.mocked(callLlm);
const baseIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-1",
        rawText: "今天下午想和老婆孩子出去玩几个小时，别离家太远，老婆最近减脂",
        scenarioHint: "family",
        preferredStartTime: "14:00",
        durationHours: 5,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "flexible",
        celebrationType: "none",
        mobilityNeeds: [],
        status: "received",
    },
    outingMode: "family",
    groupProfile: {
        groupType: "family",
        adults: 2,
        children: 1,
        childAges: [5],
        dietaryNotes: ["dieting-friendly"],
        socialNotes: [],
    },
    keywords: ["老婆", "孩子"],
    optionalAddOns: [],
    needsReview: false,
});
describe("runPlanningAgent", () => {
    it("repairs missing share messages from valid plan output", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "亲子乐园 + 轻食",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_family_playground",
                                startTime: "14:00",
                                endTime: "15:30",
                                notes: ["child-friendly"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_family_lightmeal",
                                startTime: "16:00",
                                endTime: "17:30",
                                notes: ["dieting-friendly"],
                            },
                        ],
                        notes: ["near home"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{
                    type: "text",
                    text: JSON.stringify({
                        plans: [
                            {
                                title: "亲子乐园 + 轻食",
                                steps: [
                                    { stepType: "activity", targetId: "activity_family_playground", startTime: "14:00", endTime: "15:30", notes: ["child-friendly"] },
                                    { stepType: "meal", targetId: "restaurant_family_lightmeal", startTime: "16:00", endTime: "17:30", notes: ["dieting-friendly"] },
                                ],
                                notes: ["near home"],
                            },
                        ],
                    }),
                    citations: null,
                }],
        });
        const result = await runPlanningAgent(baseIntent);
        expect(result.plans).toHaveLength(1);
        expect(result.plans[0].shareMessage).toContain("Sunshine Indoor Playground");
    });
    it("uses the repair path when the first response is invalid", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm
            .mockResolvedValueOnce({
            text: "{\"plans\":[{\"title\":\"broken\",\"steps\":[]}]}",
            stopReason: "end_turn",
            content: [{ type: "text", text: "{\"plans\":[{\"title\":\"broken\",\"steps\":[]}]}", citations: null }],
        })
            .mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "修复后的方案",
                        shareMessage: "搞定了，下午 14:00 出发，先去 Sunshine Indoor Playground，然后去 Green Bowl Light Kitchen，发给家人确认就行。",
                        reservationNeeded: false,
                        suitabilityScore: 92,
                        notes: ["repair pass"],
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_family_playground",
                                startTime: "14:00",
                                endTime: "15:30",
                                notes: [],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_family_lightmeal",
                                startTime: "16:00",
                                endTime: "17:30",
                                notes: [],
                            },
                        ],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{
                    type: "text",
                    text: JSON.stringify({
                        plans: [
                            {
                                title: "修复后的方案",
                                shareMessage: "搞定了，下午 14:00 出发，先去 Sunshine Indoor Playground，然后去 Green Bowl Light Kitchen，发给家人确认就行。",
                                reservationNeeded: false,
                                suitabilityScore: 92,
                                notes: ["repair pass"],
                                steps: [
                                    { stepType: "activity", targetId: "activity_family_playground", startTime: "14:00", endTime: "15:30", notes: [] },
                                    { stepType: "meal", targetId: "restaurant_family_lightmeal", startTime: "16:00", endTime: "17:30", notes: [] },
                                ],
                            },
                        ],
                    }),
                    citations: null,
                }],
        });
        const result = await runPlanningAgent(baseIntent);
        expect(result.plans[0].title).toBe("修复后的方案");
        expect(mockedCallLlm).toHaveBeenCalledTimes(2);
    });
    it("injects the selected structure template into the planning prompt", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "多活动结构约束方案",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_family_playground",
                                startTime: "14:00",
                                endTime: "15:30",
                                notes: [],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_family_lightmeal",
                                startTime: "16:00",
                                endTime: "17:30",
                                notes: [],
                            },
                        ],
                        notes: [],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{
                    type: "text",
                    text: JSON.stringify({
                        plans: [
                            {
                                title: "多活动结构约束方案",
                                steps: [
                                    { stepType: "activity", targetId: "activity_family_playground", startTime: "14:00", endTime: "15:30", notes: [] },
                                    { stepType: "meal", targetId: "restaurant_family_lightmeal", startTime: "16:00", endTime: "17:30", notes: [] },
                                ],
                                notes: [],
                            },
                        ],
                    }),
                    citations: null,
                }],
        });
        await runPlanningAgent(baseIntent, undefined, {
            structureDecision: {
                template: "two_activities_then_meal",
                reason: "The user explicitly wants a richer plan.",
                wantsMultipleActivities: true,
                primaryActivityKind: "movie",
                primaryActivityStrategy: "pair_with_second_activity",
            },
        });
        const firstCall = mockedCallLlm.mock.calls[0]?.[0];
        expect(firstCall?.messages[0]?.content).toContain("Planning structure decision:");
        expect(firstCall?.messages[0]?.content).toContain("\"template\": \"two_activities_then_meal\"");
        expect(firstCall?.messages[0]?.content).toContain("The user explicitly wants a richer plan with multiple activity moments when feasible.");
    });
});
