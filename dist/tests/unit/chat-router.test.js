import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/executor.js", () => ({
    confirmPlan: vi.fn(),
}));
vi.mock("../../src/agent/planner.js", () => ({
    generatePlans: vi.fn(),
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
    setCurrentConversation: vi.fn(),
    clearCurrentConversation: vi.fn(),
}));
vi.mock("../../src/tools/parse-intent.js", () => ({
    parseIntent: vi.fn(),
}));
import { getTodayAgenda } from "../../src/agent/agenda-service.js";
import { getAuthorizedCoarseLocation } from "../../src/agent/ip-geolocation-service.js";
import { generatePlans } from "../../src/agent/planner.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { handleChatTurn } from "../../src/chat/router.js";
import { createChatSessionState } from "../../src/chat/session.js";
import { parseIntent } from "../../src/tools/parse-intent.js";
const mockedGetTodayAgenda = vi.mocked(getTodayAgenda);
const mockedGetAuthorizedCoarseLocation = vi.mocked(getAuthorizedCoarseLocation);
const mockedParseIntent = vi.mocked(parseIntent);
const mockedGeneratePlans = vi.mocked(generatePlans);
describe("chat router", () => {
    it("routes agenda-style queries to the agenda service", async () => {
        mockedGetTodayAgenda.mockReset();
        mockedParseIntent.mockReset();
        mockedGeneratePlans.mockReset();
        mockedGetTodayAgenda.mockResolvedValueOnce({
            generatedAt: "2026-05-17T08:00:00.000Z",
            localItems: [
                {
                    itemId: "req-agenda",
                    title: "陶艺 + 晚餐",
                    startTimeLabel: "15:00",
                    endTimeLabel: "18:30",
                    statusLabel: "现在可出发",
                    source: "local_outing",
                    requestId: "req-agenda",
                    planId: "plan-agenda",
                    notes: ["北京市海淀区"],
                },
            ],
            externalItems: [],
            externalSourceConfigured: false,
            externalSourceHealthy: false,
            userContext: {
                todayAgendaSourceAvailable: false,
            },
            notes: ["当前仅能读取本系统内今天有更新或仍在进行中的 outing 安排，尚未接入个人日历。"],
        });
        const session = createChatSessionState();
        const reply = await handleChatTurn("我今天有什么安排", session);
        expect(mockedGetTodayAgenda).toHaveBeenCalledTimes(1);
        expect(mockedParseIntent).not.toHaveBeenCalled();
        expect(mockedGeneratePlans).not.toHaveBeenCalled();
        expect(reply.text).toContain("本地出游安排");
        expect(reply.text).toContain("陶艺 + 晚餐");
    });
    it("asks for coarse location consent before manual location for nearby intent", async () => {
        mockedParseIntent.mockReset();
        mockedGeneratePlans.mockReset();
        mockedGetAuthorizedCoarseLocation.mockReset();
        mockedParseIntent.mockResolvedValueOnce(parsedIntentSchema.parse({
            request: {
                requestId: "req-location-clarify",
                rawText: "今天想在附近玩一下",
                scenarioHint: "friends",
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
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
            },
            keywords: ["附近"],
            optionalAddOns: [],
            needsReview: true,
            clarification: {
                question: "你现在大概在哪个位置，或者想按哪个地点附近来搜？",
                missingFields: ["location"],
            },
        }));
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天想在附近玩一下", session);
        expect(reply.text).toContain("公网 IP 获取粗定位");
        expect(session.pendingClarification?.kind).toBe("location_consent");
        expect(session.pendingClarification?.missingFields).toEqual(["location"]);
        expect(mockedGetAuthorizedCoarseLocation).not.toHaveBeenCalled();
        expect(mockedGeneratePlans).not.toHaveBeenCalled();
    });
    it("continues planning after the user grants coarse location consent", async () => {
        mockedParseIntent.mockReset();
        mockedGeneratePlans.mockReset();
        mockedGetAuthorizedCoarseLocation.mockReset();
        mockedParseIntent
            .mockResolvedValueOnce(parsedIntentSchema.parse({
            request: {
                requestId: "req-nearby",
                rawText: "今天想在附近玩一下",
                scenarioHint: "friends",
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
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
            },
            keywords: ["附近"],
            optionalAddOns: [],
            needsReview: true,
            clarification: {
                question: "你现在大概在哪个位置，或者想按哪个地点附近来搜？",
                missingFields: ["location"],
            },
        }))
            .mockResolvedValueOnce(parsedIntentSchema.parse({
            request: {
                requestId: "req-nearby-final",
                rawText: "今天想在附近玩一下",
                scenarioHint: "friends",
                locationText: "北京 海淀区",
                location: {
                    queryText: "北京 海淀区",
                    displayName: "北京 海淀区",
                    city: "北京",
                    district: "海淀区",
                    province: "北京",
                    country: "中国",
                    coordinates: { lat: 39.9854, lng: 116.3055 },
                    provider: "ipapi",
                    confidence: 0.6,
                    searchRadiusKm: 8,
                    source: "device",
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
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
            },
            keywords: ["附近"],
            optionalAddOns: [],
            needsReview: false,
        }));
        mockedGetAuthorizedCoarseLocation.mockResolvedValueOnce({
            queryText: "北京 海淀区",
            displayName: "北京 海淀区",
            city: "北京",
            district: "海淀区",
            province: "北京",
            country: "中国",
            coordinates: { lat: 39.9854, lng: 116.3055 },
            provider: "ipapi",
            confidence: 0.6,
            searchRadiusKm: 8,
            source: "device",
        });
        mockedGeneratePlans.mockResolvedValueOnce([
            planCandidateSchema.parse({
                planId: "plan-nearby-1",
                title: "附近展览 + 晚餐",
                suitabilityScore: 88,
                fallbackLevel: "primary",
                reservationNeeded: false,
                rationale: "nearby fit",
                fitSummary: ["nearby"],
                recommendedAddOns: [],
                executionPreview: ["reserve dinner"],
                executionReminders: ["早点出发"],
                operationalRiskLevel: "low",
                fallbackStrategySummary: ["switch restaurant if needed"],
                readyToGoChecklist: ["check traffic"],
                executionPolicySummary: ["dinner first if late"],
                shareMessage: "搞定了",
                notes: [],
                steps: [
                    {
                        stepId: "activity-1",
                        stepType: "activity",
                        targetId: "activity_nearby_gallery",
                        targetName: "Nearby Gallery",
                        startTime: "14:00",
                        endTime: "15:30",
                        durationMinutes: 90,
                        executionPolicy: "recommended",
                        failureImpact: "degrade",
                        notes: [],
                    },
                    {
                        stepId: "meal-1",
                        stepType: "meal",
                        targetId: "restaurant_nearby_bistro",
                        targetName: "Nearby Bistro",
                        startTime: "16:00",
                        endTime: "17:15",
                        durationMinutes: 75,
                        executionPolicy: "required",
                        failureImpact: "blocker",
                        notes: [],
                    },
                ],
            }),
        ]);
        const session = createChatSessionState();
        await handleChatTurn("今天想在附近玩一下", session);
        const reply = await handleChatTurn("允许", session);
        expect(mockedGetAuthorizedCoarseLocation).toHaveBeenCalledTimes(1);
        expect(mockedParseIntent).toHaveBeenLastCalledWith("今天想在附近玩一下", {
            authorizedDeviceLocation: {
                queryText: "北京 海淀区",
                displayName: "北京 海淀区",
                city: "北京",
                district: "海淀区",
                province: "北京",
                country: "中国",
                coordinates: { lat: 39.9854, lng: 116.3055 },
                provider: "ipapi",
                confidence: 0.6,
                searchRadiusKm: 8,
                source: "device",
            },
        });
        expect(reply.text).toContain("已生成 1 条可执行方案");
        expect(session.authorizedDeviceLocation?.source).toBe("device");
        expect(session.pendingClarification).toBeUndefined();
    });
    it("falls back to manual location after the user denies coarse location consent", async () => {
        mockedParseIntent.mockReset();
        mockedGeneratePlans.mockReset();
        mockedGetAuthorizedCoarseLocation.mockReset();
        mockedParseIntent.mockResolvedValueOnce(parsedIntentSchema.parse({
            request: {
                requestId: "req-location-denied",
                rawText: "今天想在附近玩一下",
                scenarioHint: "friends",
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
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
            },
            keywords: ["附近"],
            optionalAddOns: [],
            needsReview: true,
            clarification: {
                question: "你现在大概在哪个位置，或者想按哪个地点附近来搜？",
                missingFields: ["location"],
            },
        }));
        const session = createChatSessionState();
        await handleChatTurn("今天想在附近玩一下", session);
        const reply = await handleChatTurn("拒绝", session);
        expect(mockedGetAuthorizedCoarseLocation).not.toHaveBeenCalled();
        expect(reply.text).toContain("你发一个地点名就行");
        expect(session.locationConsentState).toBe("denied");
        expect(session.pendingClarification?.kind).toBe("missing_info");
        expect(session.pendingClarification?.missingFields).toEqual(["location"]);
    });
    it("asks a clarification question instead of planning immediately", async () => {
        mockedParseIntent.mockReset();
        mockedGeneratePlans.mockReset();
        mockedParseIntent.mockResolvedValueOnce(parsedIntentSchema.parse({
            request: {
                requestId: "req-clarify",
                rawText: "今天下午想出去玩一下",
                scenarioHint: "unknown",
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
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
            },
            keywords: ["出去玩"],
            optionalAddOns: [],
            needsReview: true,
            clarification: {
                question: "你这次和谁去、几个人，主要想吃饭还是玩乐？",
                missingFields: ["outing_mode", "group_size", "preferences"],
            },
        }));
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午想出去玩一下", session);
        expect(reply.text).toContain("你这次和谁去、几个人");
        expect(session.mode).toBe("clarifying");
        expect(session.pendingClarification?.missingFields).toEqual(["outing_mode", "group_size", "preferences"]);
        expect(session.pendingClarification?.resumeMode).toBe("idle");
        expect(mockedGeneratePlans).not.toHaveBeenCalled();
    });
    it("continues planning after the user answers a clarification", async () => {
        mockedParseIntent.mockReset();
        mockedGeneratePlans.mockReset();
        mockedParseIntent
            .mockResolvedValueOnce(parsedIntentSchema.parse({
            request: {
                requestId: "req-clarify",
                rawText: "今天下午想出去玩一下",
                scenarioHint: "unknown",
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
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
            },
            keywords: ["出去玩"],
            optionalAddOns: [],
            needsReview: true,
            clarification: {
                question: "你这次和谁去、几个人，主要想吃饭还是玩乐？",
                missingFields: ["outing_mode", "group_size", "preferences"],
            },
        }))
            .mockResolvedValueOnce(parsedIntentSchema.parse({
            request: {
                requestId: "req-final",
                rawText: "今天下午想出去玩一下\n补充上下文：和老婆孩子一起，2 大 1 小，先玩再吃饭",
                scenarioHint: "family",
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
            outingMode: "family",
            groupProfile: {
                groupType: "family",
                adults: 2,
                children: 1,
                childAges: [5],
                dietaryNotes: [],
                socialNotes: [],
            },
            keywords: ["家庭", "先玩再吃饭"],
            optionalAddOns: [],
            needsReview: false,
        }));
        mockedGeneratePlans.mockResolvedValueOnce([
            planCandidateSchema.parse({
                planId: "plan-1",
                title: "室内乐园 + 晚餐",
                suitabilityScore: 90,
                fallbackLevel: "primary",
                reservationNeeded: false,
                rationale: "family fit",
                fitSummary: ["child friendly"],
                recommendedAddOns: [],
                executionPreview: ["reserve dinner"],
                executionReminders: ["早点确认"],
                operationalRiskLevel: "low",
                fallbackStrategySummary: ["switch meal if needed"],
                readyToGoChecklist: ["reserve"],
                executionPolicySummary: ["meal is blocker"],
                shareMessage: "搞定了",
                notes: [],
                steps: [
                    {
                        stepId: "activity-1",
                        stepType: "activity",
                        targetId: "activity_family_playground",
                        targetName: "Sunshine Indoor Playground",
                        startTime: "14:00",
                        endTime: "15:30",
                        durationMinutes: 90,
                        executionPolicy: "recommended",
                        failureImpact: "degrade",
                        notes: [],
                    },
                    {
                        stepId: "meal-1",
                        stepType: "meal",
                        targetId: "restaurant_family_lightmeal",
                        targetName: "Green Bowl Light Kitchen",
                        startTime: "16:00",
                        endTime: "17:15",
                        durationMinutes: 75,
                        executionPolicy: "required",
                        failureImpact: "blocker",
                        notes: [],
                    },
                ],
            }),
        ]);
        const session = createChatSessionState();
        await handleChatTurn("今天下午想出去玩一下", session);
        const reply = await handleChatTurn("和老婆孩子一起，2 大 1 小，先玩再吃饭", session);
        expect(mockedParseIntent).toHaveBeenLastCalledWith("今天下午想出去玩一下\n补充上下文：和老婆孩子一起，2 大 1 小，先玩再吃饭", { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("已生成 1 条可执行方案");
        expect(session.mode).toBe("plans_shown");
        expect(session.pendingClarification).toBeUndefined();
    });
});
