import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
vi.mock("../../src/providers/index.js", () => ({
    getOutingProvider: vi.fn(() => ({
        resolveLocation: vi.fn(async ({ queryText }) => {
            if (queryText === "模糊地点") {
                return undefined;
            }
            return {
                queryText,
                displayName: queryText === "北京海淀" ? "北京市海淀区" : queryText,
                city: "北京",
                district: "海淀区",
                province: "北京",
                country: "中国",
                coordinates: { lat: 39.9854, lng: 116.3055 },
                provider: "mock",
                confidence: 0.95,
                searchRadiusKm: 5,
                source: "geocoded",
            };
        }),
    })),
}));
vi.mock("../../src/agent/agenda-service.js", () => ({
    getAgendaPlanningContext: vi.fn(),
}));
import { getAgendaPlanningContext } from "../../src/agent/agenda-service.js";
import { callLlm } from "../../src/agent/llm-client.js";
import { parseIntent } from "../../src/tools/parse-intent.js";
const mockedGetAgendaPlanningContext = vi.mocked(getAgendaPlanningContext);
const mockedCallLlm = vi.mocked(callLlm);
describe("parseIntent", () => {
    it("parses expanded couple preferences from LLM output", async () => {
        mockedCallLlm.mockReset();
        mockedGetAgendaPlanningContext.mockReset();
        mockedGetAgendaPlanningContext.mockResolvedValue({
            timezone: undefined,
            busyWindows: [],
            hasReliableAgendaSource: false,
        });
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "couple",
                outingMode: "couple",
                groupType: "couple",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: ["dieting-friendly"],
                socialNotes: ["anniversary date"],
                locationText: "北京海淀",
                budgetLevel: "high",
                weatherPreference: "indoor",
                celebrationType: "anniversary",
                mobilityNeeds: ["accessible"],
                preferredStartTime: "15:00",
                durationHours: 5,
                maxDistanceKm: 4,
                keywords: ["约会", "纪念日"],
                optionalAddOns: ["flowers", "gift"],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("今天下午我在北京海淀，和对象约会，纪念日，想要室内一点，预算高一些，别太远");
        expect(intent.outingMode).toBe("couple");
        expect(intent.groupProfile.groupType).toBe("couple");
        expect(intent.request.locationText).toBe("北京海淀");
        expect(intent.request.location?.displayName).toBe("北京市海淀区");
        expect(intent.request.budgetLevel).toBe("high");
        expect(intent.request.weatherPreference).toBe("indoor");
        expect(intent.request.celebrationType).toBe("anniversary");
        expect(intent.request.mobilityNeeds).toEqual(["accessible"]);
        expect(intent.optionalAddOns).toEqual(["flowers", "gift"]);
        expect(intent.keywords).toContain("约会");
        expect(intent.clarification).toBeUndefined();
    });
    it("surfaces clarification when critical request details are missing", async () => {
        mockedCallLlm.mockReset();
        mockedGetAgendaPlanningContext.mockReset();
        mockedGetAgendaPlanningContext.mockResolvedValue({
            timezone: undefined,
            busyWindows: [],
            hasReliableAgendaSource: false,
        });
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "unknown",
                outingMode: "friends",
                groupType: "friends",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "14:00",
                durationHours: 5,
                maxDistanceKm: 5,
                keywords: ["出去玩"],
                optionalAddOns: [],
                needsReview: true,
                clarificationQuestion: "你这次是和谁去、几个人，主要想吃饭、玩乐，还是两者结合？",
                clarificationMissingFields: ["outing_mode", "group_size", "preferences"],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("今天下午想出去玩一下");
        expect(intent.needsReview).toBe(true);
        expect(intent.clarification?.question).toContain("和谁去");
        expect(intent.clarification?.missingFields).toEqual(["outing_mode", "group_size", "preferences"]);
    });
    it("asks for location when the user wants nearby recommendations without a place anchor", async () => {
        mockedCallLlm.mockReset();
        mockedGetAgendaPlanningContext.mockReset();
        mockedGetAgendaPlanningContext.mockResolvedValue({
            timezone: undefined,
            busyWindows: [],
            hasReliableAgendaSource: false,
        });
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "14:00",
                durationHours: 5,
                maxDistanceKm: 5,
                keywords: ["附近"],
                optionalAddOns: [],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("今天想在附近和朋友玩一会儿");
        expect(intent.needsReview).toBe(true);
        expect(intent.clarification?.missingFields).toContain("location");
        expect(intent.clarification?.question).toContain("哪个位置");
    });
    it("keeps clarifying when location lookup cannot resolve the supplied place", async () => {
        mockedCallLlm.mockReset();
        mockedGetAgendaPlanningContext.mockReset();
        mockedGetAgendaPlanningContext.mockResolvedValue({
            timezone: undefined,
            busyWindows: [],
            hasReliableAgendaSource: false,
        });
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
                locationText: "模糊地点",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "14:00",
                durationHours: 5,
                maxDistanceKm: 5,
                keywords: ["附近"],
                optionalAddOns: [],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("我在模糊地点附近，今天下午和朋友出去玩");
        expect(intent.needsReview).toBe(true);
        expect(intent.clarification?.missingFields).toContain("location");
        expect(intent.clarification?.question).toContain("模糊地点");
    });
    it("uses agenda context to fill start time and duration before asking the user", async () => {
        mockedCallLlm.mockReset();
        mockedGetAgendaPlanningContext.mockReset();
        mockedGetAgendaPlanningContext.mockResolvedValue({
            timezone: "Asia/Shanghai",
            busyWindows: [
                {
                    startTimeLabel: "14:00",
                    endTimeLabel: "18:00",
                    title: "工作安排",
                    source: "external_calendar",
                },
            ],
            hasReliableAgendaSource: true,
        });
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
                locationText: "北京海淀",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                maxDistanceKm: 5,
                keywords: ["晚上"],
                optionalAddOns: [],
                needsReview: true,
                clarificationQuestion: "你打算几点开始，大概玩多久？",
                clarificationMissingFields: ["start_time", "duration"],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("今天晚上在北京海淀和朋友出去玩一下");
        expect(intent.needsReview).toBe(false);
        expect(intent.request.preferredStartTime).toBe("19:00");
        expect(intent.request.durationHours).toBe(4);
        expect(intent.clarification).toBeUndefined();
    });
    it("uses authorized device location before asking for manual location", async () => {
        mockedCallLlm.mockReset();
        mockedGetAgendaPlanningContext.mockReset();
        mockedGetAgendaPlanningContext.mockResolvedValue({
            timezone: undefined,
            busyWindows: [],
            hasReliableAgendaSource: false,
        });
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "14:00",
                durationHours: 5,
                maxDistanceKm: 5,
                keywords: ["附近"],
                optionalAddOns: [],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("今天想在附近和朋友玩一会儿", {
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
        expect(intent.needsReview).toBe(false);
        expect(intent.request.location?.source).toBe("device");
        expect(intent.request.location?.displayName).toBe("北京 海淀区");
    });
    it("only asks for unresolved fields after partial auto-fill", async () => {
        mockedCallLlm.mockReset();
        mockedGetAgendaPlanningContext.mockReset();
        mockedGetAgendaPlanningContext.mockResolvedValue({
            timezone: undefined,
            busyWindows: [],
            hasReliableAgendaSource: false,
        });
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
                locationText: "北京海淀",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                maxDistanceKm: 5,
                keywords: ["晚上"],
                optionalAddOns: [],
                needsReview: true,
                clarificationQuestion: "你打算几点开始，大概玩多久？",
                clarificationMissingFields: ["location", "start_time", "duration"],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("今天晚上在北京海淀和朋友出去玩一下");
        expect(intent.needsReview).toBe(true);
        expect(intent.clarification?.missingFields).toEqual(["duration"]);
        expect(intent.clarification?.question).toContain("玩多久");
        expect(intent.request.preferredStartTime).toBe("19:00");
        expect(intent.request.location?.displayName).toBe("北京市海淀区");
    });
});
