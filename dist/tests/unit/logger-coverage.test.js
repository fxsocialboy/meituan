import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
import { confirmPlan } from "../../src/agent/executor.js";
import { getEventLogPath } from "../../src/agent/logger.js";
import { recordFeedback, trackTripEvent } from "../../src/agent/lifecycle-service.js";
import { callLlm } from "../../src/agent/llm-client.js";
import { generatePlans } from "../../src/agent/planner.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { persistPlanningReview } from "../helpers/planning-review.js";
const mockedCallLlm = vi.mocked(callLlm);
const storeSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const storePath = resolve(process.cwd(), ".claude", "tmp", `outing-plan-store${storeSuffix}.json`);
const logPath = getEventLogPath();
const friendsIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-log-coverage",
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
function readEvents() {
    return readFileSync(logPath, "utf-8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
}
beforeEach(() => {
    mockedCallLlm.mockReset();
    if (existsSync(storePath)) {
        rmSync(storePath, { force: true });
    }
    if (existsSync(logPath)) {
        rmSync(logPath, { force: true });
    }
});
describe("logging coverage", () => {
    it("writes real end-to-end events for planning, provider calls, execution, tracking, and feedback", async () => {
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
                ],
            }),
            stopReason: "end_turn",
            content: [
                {
                    type: "text",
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
                        ],
                    }),
                    citations: null,
                },
            ],
        });
        const [plan] = await generatePlans(friendsIntent);
        persistPlanningReview({
            requestId: friendsIntent.request.requestId,
            approvedPlanId: plan.planId,
            candidatePlanIds: [plan.planId],
        });
        await confirmPlan(plan.planId, ["cake"]);
        trackTripEvent(friendsIntent.request.requestId, "completed", "great outing");
        recordFeedback(friendsIntent.request.requestId, {
            requestId: friendsIntent.request.requestId,
            planId: plan.planId,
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
        expect(existsSync(logPath)).toBe(true);
        const events = readEvents();
        const eventTypes = events.map((event) => event.eventType);
        expect(eventTypes).toContain("provider.call");
        expect(eventTypes).toContain("provider.result");
        expect(eventTypes).toContain("store.read");
        expect(eventTypes).toContain("store.write");
        expect(eventTypes).toContain("lifecycle.transition");
        expect(eventTypes).toContain("execution.summary");
        expect(eventTypes).toContain("feedback.recorded");
        expect(eventTypes).toContain("history.preference_snapshot");
        expect(events.some((event) => event.component === "provider" && event.payload.methodName === "getExecutionConfig")).toBe(true);
        expect(events.some((event) => event.component === "executor" && event.eventType === "execution.summary" && event.planId === plan.planId)).toBe(true);
        expect(events.some((event) => event.component === "lifecycle-service" && event.payload.cause === "trackTripEvent")).toBe(true);
        expect(events.some((event) => event.component === "lifecycle-service" && event.payload.cause === "recordFeedback")).toBe(true);
    });
});
