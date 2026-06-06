import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
vi.mock("../../src/providers/index.js", () => ({
    getOutingProvider: vi.fn(() => ({
        resolveLocation: vi.fn(async ({ queryText }) => {
            if (queryText === "模糊地点" || queryText === "待确定" || queryText === "附近") {
                return undefined;
            }
            if (queryText === "Jiefang Square in Fuxin" || queryText === "Fuxin Jiefang Square") {
                return {
                    queryText,
                    displayName: "阜新市解放广场",
                    city: "阜新",
                    district: "海州区",
                    province: "辽宁省",
                    country: "中国",
                    coordinates: { lat: 42.021, lng: 121.67 },
                    provider: "mock",
                    confidence: 0.95,
                    searchRadiusKm: 5,
                    source: "geocoded",
                };
            }
            if (queryText === "Nanjing East Road, Shanghai" || queryText === "Shanghai Nanjing East Road") {
                return {
                    queryText,
                    displayName: "上海市南京东路",
                    city: "上海",
                    district: "黄浦区",
                    province: "上海",
                    country: "中国",
                    coordinates: { lat: 31.2387, lng: 121.4907 },
                    provider: "mock",
                    confidence: 0.95,
                    searchRadiusKm: 5,
                    source: "geocoded",
                };
            }
            if (queryText === "南京东路") {
                return {
                    queryText,
                    displayName: "西藏自治区拉萨市墨竹工卡县南京东路",
                    city: "拉萨",
                    district: "墨竹工卡县",
                    province: "西藏自治区",
                    country: "中国",
                    coordinates: { lat: 29.8501, lng: 91.7302 },
                    provider: "mock",
                    confidence: 0.95,
                    searchRadiusKm: 5,
                    source: "geocoded",
                };
            }
            return {
                queryText,
                displayName: queryText === "北京海淀" ? "北京市海淀区" : queryText,
                city: queryText.includes("上海") ? "上海" : "北京",
                district: queryText.includes("海淀") ? "海淀区" : undefined,
                province: queryText.includes("上海") ? "上海" : "北京",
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
const storeSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const storePath = resolve(process.cwd(), ".claude", "tmp", `outing-plan-store${storeSuffix}.json`);
beforeEach(() => {
    if (existsSync(storePath)) {
        rmSync(storePath, { force: true });
    }
    mockedCallLlm.mockReset();
    mockedGetAgendaPlanningContext.mockReset();
    mockedGetAgendaPlanningContext.mockResolvedValue({
        timezone: undefined,
        busyWindows: [],
        hasReliableAgendaSource: false,
    });
});
describe("parseIntent", () => {
    it("parses a complete couple request without clarification", async () => {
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
        const intent = await parseIntent("今天下午我在北京海淀，和对象约会，纪念日，想要室内一点，预算高一点，别太远");
        expect(intent.needsReview).toBe(false);
        expect(intent.outingMode).toBe("couple");
        expect(intent.request.location?.displayName).toBe("北京市海淀区");
        expect(intent.request.preferredStartTime).toBe("15:00");
        expect(intent.request.durationHours).toBe(5);
        expect(intent.clarification).toBeUndefined();
    });
    it("keeps clarification for a vague request instead of auto-planning", async () => {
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
                clarificationQuestion: "这次是和谁去、几个人，以及更想吃饭、玩活动，还是两者结合？",
                clarificationMissingFields: ["outing_mode", "group_size", "preferences"],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("今天下午想出去玩一下");
        expect(intent.needsReview).toBe(true);
        expect(intent.clarification?.missingFields).toContain("outing_mode");
        expect(intent.clarification?.missingFields).toContain("group_size");
        expect(intent.clarification?.missingFields).toContain("preferences");
        expect(intent.clarification?.missingFields).toContain("location");
    });
    it("treats location as a required clarification field for generic outing requests", async () => {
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
                keywords: ["朋友", "出去玩"],
                optionalAddOns: [],
                needsReview: true,
                clarificationQuestion: "你打算几点开始，大概玩多久？",
                clarificationMissingFields: ["group_size", "start_time", "duration"],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("我今天和朋友出去玩");
        expect(intent.needsReview).toBe(true);
        expect(intent.clarification?.missingFields).toContain("location");
        expect(intent.clarification?.missingFields).toContain("start_time");
        expect(intent.clarification?.missingFields).toContain("duration");
    });
    it("does not accept a hallucinated location that was not grounded in the raw request", async () => {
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
                locationText: "成都太古里",
                budgetLevel: "low",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "14:00",
                durationHours: 5,
                maxDistanceKm: 5,
                keywords: ["朋友", "下午"],
                optionalAddOns: [],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("今天下午想和朋友出去玩，预算低一点，玩到晚上");
        expect(intent.needsReview).toBe(true);
        expect(intent.request.location).toBeUndefined();
        expect(intent.clarification?.missingFields).toContain("location");
    });
    it("recognizes chinese headcount phrases such as 两个人 without reopening group_size", async () => {
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "unknown",
                outingMode: "friends",
                groupType: "friends",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: ["大学生"],
                locationText: "广州天河城附近",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "15:00",
                durationHours: 4,
                maxDistanceKm: 5,
                keywords: ["两个人", "大学生"],
                optionalAddOns: [],
                needsReview: true,
                clarificationQuestion: "这次更像朋友一起、情侣约会，还是家人出游？",
                clarificationMissingFields: ["outing_mode", "group_size"],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("我改主意了，现在要去广州市天河城附近玩，两个人，都是大学生，下午三点开始，玩四小时");
        expect(intent.needsReview).toBe(true);
        expect(intent.groupProfile.adults).toBe(2);
        expect(intent.clarification?.missingFields).toContain("outing_mode");
        expect(intent.clarification?.missingFields).not.toContain("group_size");
    });
    it("asks for location when nearby is requested without a place anchor", async () => {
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
    });
    it("keeps clarifying when location lookup cannot resolve the supplied place", async () => {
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
    });
    it("does not use agenda defaults to silently clear missing start time and duration", async () => {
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
        const intent = await parseIntent("今天晚上在北京海淀和朋友出去玩一会");
        expect(intent.needsReview).toBe(true);
        expect(intent.clarification?.missingFields).toContain("duration");
    });
    it("uses authorized device location when nearby was requested", async () => {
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
    });
    it("only asks for unresolved duration after explicit location and time were provided", async () => {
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
        const intent = await parseIntent("今天晚上在北京海淀和一个朋友出去玩一会");
        expect(intent.needsReview).toBe(true);
        expect(intent.clarification?.missingFields).toEqual(["duration"]);
        expect(intent.request.preferredStartTime).toBe("19:00");
        expect(intent.request.location?.displayName).toBe("北京市海淀区");
    });
    it("infers duration from an explicit time range but still preserves other missing fields", async () => {
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: ["散步", "烧烤"],
                locationText: "阜新市实验中学附近",
                budgetLevel: "medium",
                weatherPreference: "outdoor",
                celebrationType: "none",
                mobilityNeeds: [],
                maxDistanceKm: 5,
                keywords: ["散步", "烧烤"],
                optionalAddOns: [],
                needsReview: true,
                clarificationQuestion: "你大概几点开始，准备玩多久？",
                clarificationMissingFields: ["start_time", "duration"],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("晚上七点到九点，想散步和吃烧烤");
        expect(intent.request.preferredStartTime).toBe("19:00");
        expect(intent.request.durationHours).toBe(2);
        expect(intent.needsReview).toBe(true);
    });
    it("prefers explicit time range from raw text when llm still marks duration missing", async () => {
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "couple",
                outingMode: "couple",
                groupType: "couple",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: ["散步"],
                locationText: "上海交通大学闵行校区附近",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "19:00",
                maxDistanceKm: 5,
                keywords: ["今晚七点到九点", "散步", "别太贵"],
                optionalAddOns: [],
                needsReview: true,
                clarificationQuestion: "你大概几点开始，准备玩多久？",
                clarificationMissingFields: ["duration"],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("今晚七点到九点，和女朋友在上海交通大学闵行校区附近散步，吃得爽一点，别太贵");
        expect(intent.needsReview).toBe(false);
        expect(intent.request.preferredStartTime).toBe("19:00");
        expect(intent.request.durationHours).toBe(2);
        expect(intent.clarification).toBeUndefined();
    });
    it("falls back to rule-based parsing when the llm request is unavailable", async () => {
        mockedCallLlm.mockRejectedValueOnce(new Error("401 quota exceeded"));
        const intent = await parseIntent("Tonight at 7pm for 2 hours, couple outing near Shanghai Jiao Tong University Minhang campus, walk first then dinner, budget medium");
        expect(intent.needsReview).toBe(false);
        expect(intent.outingMode).toBe("couple");
        expect(intent.request.preferredStartTime).toBe("19:00");
        expect(intent.request.durationHours).toBe(2);
    });
    it("normalizes english near-location text before resolving it", async () => {
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                adults: 3,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
                locationText: "near Jiefang Square in Fuxin",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "14:00",
                durationHours: 4,
                maxDistanceKm: 5,
                keywords: ["friends", "bbq"],
                optionalAddOns: [],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("This afternoon, three friends want to hang out near Jiefang Square in Fuxin for 4 hours and then have bbq.");
        expect(intent.needsReview).toBe(false);
        expect(intent.request.location?.displayName).toBe("阜新市解放广场");
    });
    it("falls back to raw-text location extraction when the llm omits locationText", async () => {
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                adults: 3,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "14:00",
                durationHours: 4,
                maxDistanceKm: 5,
                keywords: ["friends", "bbq"],
                optionalAddOns: [],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("This afternoon, three friends want to hang out near Jiefang Square in Fuxin for 4 hours and then have bbq.");
        expect(intent.needsReview).toBe(false);
        expect(intent.request.location?.displayName).toBe("阜新市解放广场");
    });
    it("keeps a repaired english request grounded by falling back to the raw location anchor", async () => {
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                groupSize: 3,
                childrenAges: [],
                locationText: "near Jiefang Square in Fuxin",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "this afternoon",
                durationHours: 4,
                mealCategories: ["bbq"],
                activityCategories: ["unspecified"],
                planStructurePreference: "either",
                hardConstraints: ["near Jiefang Square in Fuxin"],
                softPreferences: [],
                optionalAddOns: [],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "friends",
                outingMode: "friends",
                groupType: "friends",
                adults: 3,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: ["three friends"],
                locationText: "阜新解放广场附近",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "this afternoon",
                durationHours: 4,
                maxDistanceKm: 5,
                keywords: ["阜新", "解放广场", "烧烤"],
                optionalAddOns: [],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("This afternoon, three friends want to hang out near Jiefang Square in Fuxin for 4 hours and then have bbq.");
        expect(intent.needsReview).toBe(false);
        expect(intent.request.location?.displayName).toBe("阜新市解放广场");
    });
    it("tries a reordered english location candidate when provider resolution needs city first", async () => {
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
                locationText: "Nanjing East Road, Shanghai",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "19:00",
                durationHours: 2,
                maxDistanceKm: 5,
                keywords: ["friends", "walk"],
                optionalAddOns: [],
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("Tonight two friends want to walk and eat near Nanjing East Road, Shanghai for 2 hours.");
        expect(intent.needsReview).toBe(false);
        expect(intent.request.location?.city).toBe("上海");
    });
    it("keeps location clarification for ambiguous nearby wording", async () => {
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
                locationText: "附近",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "19:00",
                durationHours: 2,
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
        const intent = await parseIntent("和朋友在附近玩");
        expect(intent.needsReview).toBe(true);
        expect(intent.clarification?.missingFields).toContain("location");
    });
    it("recognizes ktv as a structured activity category", async () => {
        mockedCallLlm.mockRejectedValueOnce(new Error("401 quota exceeded"));
        const intent = await parseIntent("今天下午两点，3个朋友，在阜新市解放广场附近玩4小时，我想去ktv再吃烧烤");
        expect(intent.needsReview).toBe(false);
        expect(intent.request.activityCategories).toContain("ktv");
        expect(intent.request.hardConstraints).toContain("activity_category:ktv");
    });
    it("recognizes uppercase KTV as a structured activity category", async () => {
        mockedCallLlm.mockRejectedValueOnce(new Error("401 quota exceeded"));
        const intent = await parseIntent("今天下午两点到八点我想和三个朋友在上海市吴泾宝龙广场附近先去KTV再吃饭");
        expect(intent.needsReview).toBe(false);
        expect(intent.request.activityCategories).toContain("ktv");
        expect(intent.request.hardConstraints).toContain("activity_category:ktv");
    });
    it("recognizes 唱K as a structured activity category", async () => {
        mockedCallLlm.mockRejectedValueOnce(new Error("401 quota exceeded"));
        const intent = await parseIntent("今天下午想和朋友先去唱K再聚餐，在上海市吴泾宝龙广场附近玩4小时");
        expect(intent.needsReview).toBe(false);
        expect(intent.request.activityCategories).toContain("ktv");
        expect(intent.request.hardConstraints).toContain("activity_category:ktv");
    });
    it("does not misclassify generic hanging out as ktv", async () => {
        mockedCallLlm.mockRejectedValueOnce(new Error("401 quota exceeded"));
        const intent = await parseIntent("今天下午想和朋友在上海市吴泾宝龙广场附近玩一会儿再吃饭");
        expect(intent.request.activityCategories).not.toContain("ktv");
        expect(intent.request.hardConstraints).not.toContain("activity_category:ktv");
    });
    it("marks approximate duration when the user says roughly four hours", async () => {
        mockedCallLlm.mockRejectedValueOnce(new Error("401 quota exceeded"));
        const intent = await parseIntent("今天下午两点我想和女朋友在上海市人民广场附近看电影和吃饭，时间大约四小时");
        expect(intent.request.durationHours).toBe(4);
        expect(intent.request.durationConstraintMode).toBe("approximate");
        expect(intent.request.durationToleranceHours).toBe(1);
    });
    it("keeps strict duration when the user says four hours without fuzzy wording", async () => {
        mockedCallLlm.mockRejectedValueOnce(new Error("401 quota exceeded"));
        const intent = await parseIntent("今天下午两点我想和女朋友在上海市人民广场附近看电影和吃饭，玩4小时");
        expect(intent.request.durationHours).toBe(4);
        expect(intent.request.durationConstraintMode).toBe("strict");
        expect(intent.request.durationToleranceHours).toBe(0);
    });
    it("keeps explicit time windows strict even if fuzzy wording is also present", async () => {
        mockedCallLlm.mockRejectedValueOnce(new Error("401 quota exceeded"));
        const intent = await parseIntent("今天下午两点到六点我想和女朋友在上海市人民广场附近看电影和吃饭，大约四小时");
        expect(intent.request.durationHours).toBe(4);
        expect(intent.request.durationConstraintMode).toBe("strict");
        expect(intent.request.durationToleranceHours).toBe(0);
    });
});
