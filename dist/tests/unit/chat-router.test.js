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
vi.mock("../../src/agent/input-gateway.js", () => ({
    analyzePlanningInput: vi.fn(),
}));
import { getTodayAgenda } from "../../src/agent/agenda-service.js";
import { analyzePlanningInput } from "../../src/agent/input-gateway.js";
import { getAuthorizedCoarseLocation } from "../../src/agent/ip-geolocation-service.js";
import { generatePlans } from "../../src/agent/planner.js";
import { handleChatTurn } from "../../src/chat/router.js";
import { createChatSessionState } from "../../src/chat/session.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
const mockedGetTodayAgenda = vi.mocked(getTodayAgenda);
const mockedAnalyzePlanningInput = vi.mocked(analyzePlanningInput);
const mockedGetAuthorizedCoarseLocation = vi.mocked(getAuthorizedCoarseLocation);
const mockedGeneratePlans = vi.mocked(generatePlans);
function makeReadyIntent() {
    return parsedIntentSchema.parse({
        request: {
            requestId: "req-ready",
            rawText: "今天下午想和老婆孩子在北京海淀附近玩 4 到 5 小时，先玩再吃饭，室内一点",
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
            weatherPreference: "indoor",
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
        keywords: ["亲子", "室内", "先玩再吃"],
        optionalAddOns: [],
        needsReview: false,
    });
}
function makePlan() {
    return planCandidateSchema.parse({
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
    });
}
describe("chat router", () => {
    it("routes agenda-style queries to the agenda service", async () => {
        mockedGetTodayAgenda.mockReset();
        mockedAnalyzePlanningInput.mockReset();
        mockedGeneratePlans.mockReset();
        mockedGetTodayAgenda.mockResolvedValueOnce({
            generatedAt: "2026-05-17T08:00:00.000Z",
            localItems: [],
            externalItems: [],
            externalSourceConfigured: false,
            externalSourceHealthy: false,
            userContext: {
                todayAgendaSourceAvailable: false,
            },
            notes: [],
        });
        const session = createChatSessionState();
        await handleChatTurn("我今天有什么安排", session);
        expect(mockedGetTodayAgenda).toHaveBeenCalledTimes(1);
        expect(mockedAnalyzePlanningInput).not.toHaveBeenCalled();
        expect(mockedGeneratePlans).not.toHaveBeenCalled();
    });
    it("asks for coarse location consent before manual location for nearby intent", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedGeneratePlans.mockReset();
        mockedGetAuthorizedCoarseLocation.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "今天想在附近玩一下",
            question: "你现在大概在哪个位置？",
            missingFields: ["location"],
        });
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天想在附近玩一下", session);
        expect(reply.text).toContain("公网 IP");
        expect(session.pendingClarification?.kind).toBe("location_consent");
        expect(mockedGetAuthorizedCoarseLocation).not.toHaveBeenCalled();
        expect(mockedGeneratePlans).not.toHaveBeenCalled();
    });
    it("continues planning after the user grants coarse location consent", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedGeneratePlans.mockReset();
        mockedGetAuthorizedCoarseLocation.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "今天想在附近玩一下",
            question: "你现在大概在哪个位置？",
            missingFields: ["location"],
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        });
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
        mockedGeneratePlans.mockResolvedValueOnce([makePlan()]);
        const session = createChatSessionState();
        await handleChatTurn("今天想在附近玩一下", session);
        const reply = await handleChatTurn("允许", session);
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith("今天想在附近玩一下", {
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
        expect(reply.text).toContain("plan-1");
        expect(session.pendingClarification).toBeUndefined();
    });
    it("asks a clarification question instead of planning immediately", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedGeneratePlans.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "今天下午想出去玩一下",
            question: "这次和谁去、几个人，主要想吃饭还是玩乐？",
            missingFields: ["outing_mode", "group_size", "preferences"],
        });
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午想出去玩一下", session);
        expect(reply.text).toContain("和谁去");
        expect(session.mode).toBe("clarifying");
        expect(session.pendingClarification?.missingFields).toEqual(["outing_mode", "group_size", "preferences"]);
        expect(mockedGeneratePlans).not.toHaveBeenCalled();
    });
    it("guides the user back when the input is out of scope", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedGeneratePlans.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "out_of_scope",
            message: "这是一个周末短时出游规划智能体。",
            suggestions: ["今天下午想和朋友在静安寺附近玩 4 小时，先逛展再吃饭"],
        });
        const session = createChatSessionState();
        const reply = await handleChatTurn("帮我写一个排序算法", session);
        expect(reply.text).toContain("周末短时出游规划智能体");
        expect(reply.text).toContain("静安寺附近");
        expect(session.pendingClarification).toBeUndefined();
        expect(mockedGeneratePlans).not.toHaveBeenCalled();
    });
});
