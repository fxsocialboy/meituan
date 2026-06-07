import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/executor.js", () => ({
    confirmPlan: vi.fn(),
}));
vi.mock("../../src/agent/planning-orchestrator.js", () => ({
    runPlanningCycle: vi.fn(),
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
import { ExecutionGateError } from "../../src/agent/execution-gate.js";
import { confirmPlan } from "../../src/agent/executor.js";
import { analyzePlanningInput } from "../../src/agent/input-gateway.js";
import { getAuthorizedCoarseLocation } from "../../src/agent/ip-geolocation-service.js";
import { selectPlan } from "../../src/agent/lifecycle-service.js";
import { runPlanningCycle } from "../../src/agent/planning-orchestrator.js";
import { handleChatTurn } from "../../src/chat/router.js";
import { createChatSessionState } from "../../src/chat/session.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
const mockedGetTodayAgenda = vi.mocked(getTodayAgenda);
const mockedConfirmPlan = vi.mocked(confirmPlan);
const mockedAnalyzePlanningInput = vi.mocked(analyzePlanningInput);
const mockedGetAuthorizedCoarseLocation = vi.mocked(getAuthorizedCoarseLocation);
const mockedRunPlanningCycle = vi.mocked(runPlanningCycle);
const mockedSelectPlan = vi.mocked(selectPlan);
function makeReadyIntent() {
    return parsedIntentSchema.parse({
        request: {
            requestId: "req-ready",
            rawText: "今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁",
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
        executionReminders: ["confirm earlier"],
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
function makePlanningCycle(plan = makePlan(), overrides) {
    return {
        status: "approved",
        round: 1,
        candidatePlans: [plan],
        planJudgements: [],
        approvedPlanId: plan.planId,
        bestPlanId: plan.planId,
        judgeSummary: `approved ${plan.planId}`,
        planningCycle: {
            cycleId: "cycle-1",
            requestId: "req-ready",
            round: 1,
            status: "approved",
            candidatePlanIds: [plan.planId],
            approvedPlanId: plan.planId,
            judgeSummary: `approved ${plan.planId}`,
            createdAt: "2026-06-04T00:00:00.000Z",
            updatedAt: "2026-06-04T00:00:00.000Z",
        },
        ...overrides,
    };
}
describe("chat router", () => {
    it("routes agenda-style queries to the agenda service", async () => {
        mockedGetTodayAgenda.mockReset();
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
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
        expect(mockedRunPlanningCycle).not.toHaveBeenCalled();
    });
    it("asks for coarse location consent before manual location for nearby intent", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedGetAuthorizedCoarseLocation.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "今天想在附近玩一玩",
            question: "你现在大概在哪个位置？",
            missingFields: ["location"],
        });
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天想在附近玩一玩", session);
        expect(reply.text).toContain("IP");
        expect(session.pendingClarification?.kind).toBe("location_consent");
        expect(mockedGetAuthorizedCoarseLocation).not.toHaveBeenCalled();
        expect(mockedRunPlanningCycle).not.toHaveBeenCalled();
    });
    it("continues planning after the user grants coarse location consent", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedGetAuthorizedCoarseLocation.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "今天想在附近玩一玩",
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
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle());
        const session = createChatSessionState();
        await handleChatTurn("今天想在附近玩一玩", session);
        const reply = await handleChatTurn("允许", session);
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith("今天想在附近玩一玩", {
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
    it("accepts a direct location reply instead of repeating IP consent", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedGetAuthorizedCoarseLocation.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "今天想在附近玩一玩",
            question: "你现在大概在哪个位置？",
            missingFields: ["location"],
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-manual-location",
                    rawText: "今天想在附近玩一玩\nlocation: 上海市南京东路",
                    locationText: "上海市南京东路",
                },
            }),
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle());
        const session = createChatSessionState();
        await handleChatTurn("今天想在附近玩一玩", session);
        const reply = await handleChatTurn("上海市南京东路", session);
        expect(mockedGetAuthorizedCoarseLocation).not.toHaveBeenCalled();
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith("今天想在附近玩一玩\nlocation: 上海市南京东路", { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("plan-1");
        expect(session.pendingClarification).toBeUndefined();
    });
    it("accepts an English location reply while waiting for coarse location consent", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedGetAuthorizedCoarseLocation.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "I want to hang out nearby this afternoon",
            question: "Where are you roughly now?",
            missingFields: ["location"],
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-manual-location-en",
                    rawText: "I want to hang out nearby this afternoon\nlocation: Nanjing East Road, Shanghai",
                    locationText: "Nanjing East Road, Shanghai",
                },
            }),
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle());
        const session = createChatSessionState();
        await handleChatTurn("I want to hang out nearby this afternoon", session);
        const reply = await handleChatTurn("Nanjing East Road, Shanghai", session);
        expect(mockedGetAuthorizedCoarseLocation).not.toHaveBeenCalled();
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith(expect.stringContaining("location: Nanjing East Road"), { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("plan-1");
    });
    it("asks a clarification question instead of planning immediately", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "今天下午想出去玩一玩",
            question: "这次和谁去、几个人，主要想吃饭还是玩乐？",
            missingFields: ["outing_mode", "group_size", "preferences"],
        });
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午想出去玩一玩", session);
        expect(reply.text).toContain("和谁去");
        expect(session.mode).toBe("clarifying");
        expect(session.pendingClarification?.missingFields).toEqual(["outing_mode", "group_size", "preferences"]);
        expect(mockedRunPlanningCycle).not.toHaveBeenCalled();
    });
    it("accumulates clarification input structurally instead of appending opaque free text", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "今天想去阜新市实验中学附近玩",
            question: "这次是谁一起去、几个人？",
            missingFields: ["outing_mode", "group_size", "start_time", "duration", "preferences"],
        })
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "今天想去阜新市实验中学附近玩\n同行信息：我自己一个人",
            question: "你大概几点开始，准备玩多久？",
            missingFields: ["start_time", "duration", "preferences"],
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-clarify-structured",
                    rawText: "今天想去阜新市实验中学附近玩\n同行信息：我自己一个人\n开始时间：晚上七点开始，玩到九点\n偏好：想散步和吃烧烤",
                },
                outingMode: "friends",
                groupProfile: {
                    groupType: "friends",
                    adults: 1,
                    children: 0,
                    childAges: [],
                    dietaryNotes: [],
                    socialNotes: [],
                },
            }),
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle());
        const session = createChatSessionState();
        await handleChatTurn("今天想去阜新市实验中学附近玩", session);
        await handleChatTurn("我自己一个人", session);
        const reply = await handleChatTurn("晚上七点开始，玩到九点", session);
        expect(mockedAnalyzePlanningInput).toHaveBeenNthCalledWith(2, "今天想去阜新市实验中学附近玩\ngroup: 我自己一个人", { authorizedDeviceLocation: undefined });
        expect(mockedAnalyzePlanningInput).toHaveBeenNthCalledWith(3, "今天想去阜新市实验中学附近玩\ngroup: 我自己一个人\nstart_time: 晚上七点开始，玩到九点\nduration: 玩到九点", { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("plan-1");
        expect(session.mode).toBe("plans_shown");
        expect(session.latestPlanningInput).toContain("同行信息");
        expect(session.latestPlanningInput).not.toContain("补充上下文");
    });
    it("keeps asking for location when one clarification turn only fills time and group fields", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "我今天和朋友出去玩",
            question: "你打算几点开始，大概玩多久？",
            missingFields: ["location", "group_size", "start_time", "duration"],
        })
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "我今天和朋友出去玩\nstart_time: 下午两点开始\nduration: 玩到晚上八点\ngroup: 一共两个人，都是男大学生",
            question: "还差地点。你想在哪附近出发，或者以哪个地标为锚点？",
            missingFields: ["location"],
        });
        const session = createChatSessionState();
        await handleChatTurn("我今天和朋友出去玩", session);
        const reply = await handleChatTurn("下午两点开始，玩到晚上八点，一共两个人，都是男大学生", session);
        const secondCall = mockedAnalyzePlanningInput.mock.calls[1];
        expect(secondCall?.[0]).toContain("我今天和朋友出去玩");
        expect(secondCall?.[0]).toContain("group: 一共两个人，都是男大学生");
        expect(secondCall?.[0]).toContain("start_time: 下午两点开始，玩到晚上八点");
        expect(secondCall?.[0]).toContain("duration: 玩到晚上八点");
        expect(secondCall?.[0]).not.toContain("location:");
        expect(secondCall?.[1]).toEqual({ authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("地点");
        expect(session.mode).toBe("clarifying");
        expect(mockedRunPlanningCycle).not.toHaveBeenCalled();
    });
    it("guides the user back when the input is out of scope", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "out_of_scope",
            message: "这是一个周末短时出游规划智能体。",
            suggestions: ["今天下午想和朋友在静安寺附近玩4小时，先逛展再吃饭"],
        });
        const session = createChatSessionState();
        const reply = await handleChatTurn("帮我写一个排序算法", session);
        expect(reply.text).toContain("周末短时出游规划智能体");
        expect(reply.text).toContain("静安寺附近");
        expect(session.pendingClarification).toBeUndefined();
        expect(mockedRunPlanningCycle).not.toHaveBeenCalled();
    });
    it("shows a normalized upstream error message instead of raw fetch failed when planning hits llm outage", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        });
        mockedRunPlanningCycle.mockRejectedValueOnce(new Error("LLM upstream temporarily unavailable (transient_network)"));
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        expect(reply.text).toContain("我已经接收到你的要求，但这轮方案生成没有稳定完成。");
        expect(reply.text).toContain("LLM upstream temporarily unavailable");
        expect(reply.text).not.toContain("fetch failed");
    });
    it("shows readable guidance when planner finds no feasible nearby plan", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        });
        mockedRunPlanningCycle.mockRejectedValueOnce(new Error("No feasible nearby plan was available after tool-backed planning."));
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        expect(reply.text).toContain("没有找到可稳定执行的附近方案");
        expect(reply.text).toContain("时间窗口太紧");
        expect(reply.text).toContain("换地点");
        expect(reply.text).not.toContain("No feasible nearby plan was available after tool-backed planning.");
    });
    it("replans within the same conversation when the user revises the current plan", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-revised",
                    rawText: "今天下午想和老婆孩子在北京海淀附近玩 4 到 5 小时，先玩再吃饭，室内一点\n修改要求：不要这个餐厅，换清淡一点的",
                },
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle())
            .mockResolvedValueOnce(makePlanningCycle(planCandidateSchema.parse({
            ...makePlan(),
            planId: "plan-2",
            title: "室内乐园 + 清淡晚餐",
        })));
        const session = createChatSessionState();
        await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        const reply = await handleChatTurn("不要这个餐厅，换清淡一点的", session);
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith(expect.stringContaining("修改要求：不要这个餐厅，换清淡一点的"), { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("更新后的方案");
        expect(reply.text).toContain("已调整用餐偏好");
        expect(session.mode).toBe("plans_shown");
    });
    it("replans within the same conversation when the user revises the group size after plans are shown", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-group-revised",
                    rawText: "今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁\n修改要求：改成三个人",
                },
                groupProfile: {
                    ...makeReadyIntent().groupProfile,
                    adults: 3,
                },
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle())
            .mockResolvedValueOnce(makePlanningCycle());
        const session = createChatSessionState();
        await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        const reply = await handleChatTurn("改成三个人", session);
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith(expect.stringContaining("修改要求：改成三个人"), { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("更新后的方案");
        expect(reply.text).toContain("已调整同行人信息");
        expect(session.mode).toBe("plans_shown");
    });
    it("replans within the same conversation when the user revises the time window after plans are shown", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-time-revised",
                    rawText: "今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁\n修改要求：改成下午三点到六点",
                    preferredStartTime: "15:00",
                    durationHours: 3,
                },
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle())
            .mockResolvedValueOnce(makePlanningCycle());
        const session = createChatSessionState();
        await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        const reply = await handleChatTurn("改成下午三点到六点", session);
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith(expect.stringContaining("修改要求：改成下午三点到六点"), { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("更新后的方案");
        expect(reply.text).toContain("已调整时间安排");
        expect(session.mode).toBe("plans_shown");
    });
    it("starts a new request when the user explicitly asks for a new plan", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        })
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "重新来一个明天下午和朋友在朝阳玩的",
            question: "和几个朋友一起？预算和室内外偏好是什么？",
            missingFields: ["group_size", "preferences"],
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle());
        const session = createChatSessionState();
        await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        const reply = await handleChatTurn("重新来一个明天下午和朋友在朝阳玩的", session);
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith("重新来一个明天下午和朋友在朝阳玩的", { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("和几个朋友一起");
        expect(session.mode).toBe("clarifying");
    });
    it("degrades gracefully when replanning fails inside chat", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        });
        mockedRunPlanningCycle.mockRejectedValueOnce(new Error("Planner selected an unknown activity: beijing-planetarium"));
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        expect(reply.text).toContain("这轮方案生成没有稳定完成");
        expect(reply.text).toContain("beijing-planetarium");
    });
    it("converts a planner location failure back into a clarification prompt", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-location-fallback",
                    rawText: "今天下午和朋友两个人去玩，预算低",
                    locationText: undefined,
                    location: undefined,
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
                needsReview: false,
            }),
        });
        mockedRunPlanningCycle.mockRejectedValueOnce(new Error("A resolved location is required before generating nearby plans."));
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午和朋友两个人去玩，预算低", session);
        expect(reply.text).toContain("地点");
        expect(session.mode).toBe("clarifying");
        expect(session.pendingClarification?.missingFields).toEqual(["location"]);
    });
    it("does not select a historical plan when the current turn has no presented candidates", async () => {
        mockedSelectPlan.mockReset();
        const session = createChatSessionState();
        session.activeRequestId = "req-stale";
        session.lastPresentedPlanIds = [];
        session.mode = "editing_plan";
        const reply = await handleChatTurn("选第一个", session);
        expect(reply.text).toContain("当前没有可选方案");
        expect(mockedSelectPlan).not.toHaveBeenCalled();
    });
    it("selects the intended plan from Chinese selection commands after plans are shown", async () => {
        mockedSelectPlan.mockReset();
        mockedAnalyzePlanningInput.mockReset();
        const primaryPlan = makePlan();
        const fallbackPlan = planCandidateSchema.parse({
            ...makePlan(),
            planId: "plan-2",
            title: "备选方案",
            fallbackLevel: "fallback",
        });
        mockedSelectPlan.mockReturnValue({
            requestId: "req-ready",
            plans: [primaryPlan, fallbackPlan],
        });
        const session = createChatSessionState();
        session.activeRequestId = "req-ready";
        session.lastPresentedPlanIds = [primaryPlan.planId, fallbackPlan.planId];
        session.mode = "plans_shown";
        const reply = await handleChatTurn("选方案一", session);
        expect(mockedSelectPlan).toHaveBeenCalledWith(primaryPlan.planId);
        expect(mockedAnalyzePlanningInput).not.toHaveBeenCalled();
        expect(session.activePlanId).toBe(primaryPlan.planId);
        expect(session.mode).toBe("selected");
        expect(reply.text).toContain(primaryPlan.planId);
    });
    it("confirms the selected plan from Chinese commands and keeps add-ons", async () => {
        mockedConfirmPlan.mockReset();
        mockedAnalyzePlanningInput.mockReset();
        mockedConfirmPlan.mockResolvedValueOnce({
            planId: "plan-1",
            actions: [],
            shareMessage: "搞定了",
            selectedAddOns: ["cake", "flowers"],
            usedRecommendedAddOns: false,
            executionStatus: "ready_to_go",
            readyToGo: true,
            blockingIssues: [],
            degradedExperienceNotes: [],
            departureAdvice: [],
            receiptSummary: ["已完成 3 个动作"],
            outcomeMessage: "可以直接出发",
            nextSteps: [],
        });
        const session = createChatSessionState();
        session.activeRequestId = "req-ready";
        session.activePlanId = "plan-1";
        session.lastPresentedPlanIds = ["plan-1", "plan-2"];
        session.mode = "selected";
        const reply = await handleChatTurn("确认，带 cake 和 flowers", session);
        expect(mockedConfirmPlan).toHaveBeenCalledWith("plan-1", ["cake", "flowers"]);
        expect(mockedAnalyzePlanningInput).not.toHaveBeenCalled();
        expect(session.mode).toBe("confirmed");
        expect(reply.text).toContain("plan-1");
    });
    it("recognizes a natural Chinese flower phrase in a confirm command", async () => {
        mockedConfirmPlan.mockReset();
        mockedConfirmPlan.mockResolvedValueOnce({
            planId: "plan-1",
            actions: [],
            shareMessage: "done",
            selectedAddOns: ["flowers"],
            usedRecommendedAddOns: false,
            executionStatus: "ready_to_go",
            readyToGo: true,
            blockingIssues: [],
            degradedExperienceNotes: [],
            departureAdvice: [],
            receiptSummary: ["done"],
            outcomeMessage: "ready",
            nextSteps: [],
        });
        const session = createChatSessionState();
        session.activeRequestId = "req-ready";
        session.activePlanId = "plan-1";
        session.lastPresentedPlanIds = ["plan-1", "plan-2"];
        session.mode = "selected";
        await handleChatTurn("确认，带一束花来", session);
        expect(mockedConfirmPlan).toHaveBeenCalledWith("plan-1", ["flowers"]);
        expect(session.mode).toBe("confirmed");
    });
    it("recognizes a natural Chinese cake phrase in a confirm command", async () => {
        mockedConfirmPlan.mockReset();
        mockedConfirmPlan.mockResolvedValueOnce({
            planId: "plan-1",
            actions: [],
            shareMessage: "done",
            selectedAddOns: ["cake"],
            usedRecommendedAddOns: false,
            executionStatus: "ready_to_go",
            readyToGo: true,
            blockingIssues: [],
            degradedExperienceNotes: [],
            departureAdvice: [],
            receiptSummary: ["done"],
            outcomeMessage: "ready",
            nextSteps: [],
        });
        const session = createChatSessionState();
        session.activeRequestId = "req-ready";
        session.activePlanId = "plan-1";
        session.lastPresentedPlanIds = ["plan-1", "plan-2"];
        session.mode = "selected";
        await handleChatTurn("确认，买个蛋糕", session);
        expect(mockedConfirmPlan).toHaveBeenCalledWith("plan-1", ["cake"]);
        expect(session.mode).toBe("confirmed");
    });
    it("recognizes combined Chinese add-on phrases in a confirm command", async () => {
        mockedConfirmPlan.mockReset();
        mockedConfirmPlan.mockResolvedValueOnce({
            planId: "plan-1",
            actions: [],
            shareMessage: "done",
            selectedAddOns: ["cake", "flowers"],
            usedRecommendedAddOns: false,
            executionStatus: "ready_to_go",
            readyToGo: true,
            blockingIssues: [],
            degradedExperienceNotes: [],
            departureAdvice: [],
            receiptSummary: ["done"],
            outcomeMessage: "ready",
            nextSteps: [],
        });
        const session = createChatSessionState();
        session.activeRequestId = "req-ready";
        session.activePlanId = "plan-1";
        session.lastPresentedPlanIds = ["plan-1", "plan-2"];
        session.mode = "selected";
        await handleChatTurn("确认，带鲜花和蛋糕", session);
        expect(mockedConfirmPlan).toHaveBeenCalledWith("plan-1", ["cake", "flowers"]);
        expect(session.mode).toBe("confirmed");
    });
    it("returns a clear chat message when execution gate blocks confirmation", async () => {
        mockedConfirmPlan.mockReset();
        mockedConfirmPlan.mockRejectedValueOnce(new ExecutionGateError({
            allowed: false,
            planId: "plan-1",
            blockedReason: "planning_failed_after_max_rounds",
            cycleStatus: "failed_after_max_rounds",
            message: "This result is best-effort only and cannot be confirmed because review never approved a plan.",
        }));
        const session = createChatSessionState();
        session.activeRequestId = "req-ready";
        session.activePlanId = "plan-1";
        session.lastPresentedPlanIds = ["plan-1"];
        session.mode = "selected";
        const reply = await handleChatTurn("确认", session);
        expect(reply.text).toContain("当前不能确认这个方案");
        expect(reply.text).toContain("best-effort");
        expect(session.mode).toBe("selected");
    });
    it("adds recovery guidance after confirm returns a non-ready execution summary", async () => {
        mockedConfirmPlan.mockReset();
        mockedConfirmPlan.mockResolvedValueOnce({
            planId: "plan-1",
            actions: [
                {
                    actionId: "failed-1",
                    actionType: "reserve_restaurant",
                    planId: "plan-1",
                    status: "failed",
                    message: "餐厅预订失败：安静小馆",
                    failureReason: "餐厅预订失败：安静小馆",
                    blocking: true,
                    degraded: false,
                    retryable: true,
                    outcomeCode: "rejected",
                },
            ],
            shareMessage: "还没完全搞定",
            selectedAddOns: [],
            usedRecommendedAddOns: false,
            executionStatus: "needs_attention",
            readyToGo: false,
            blockingIssues: ["餐厅预订失败：安静小馆"],
            degradedExperienceNotes: [],
            departureAdvice: ["先补齐失败的关键预订，再决定是否按原计划出发。"],
            receiptSummary: ["已完成 0 个动作", "1 个动作失败"],
            outcomeMessage: "还有关键动作需要处理，当前不能直接出发：餐厅预订失败：安静小馆",
            nextSteps: ["你也可以直接改时间、地点、人数或偏好，我会基于当前会话重新规划。"],
        });
        const session = createChatSessionState();
        session.activeRequestId = "req-ready";
        session.activePlanId = "plan-1";
        session.lastPresentedPlanIds = ["plan-1"];
        session.mode = "selected";
        const reply = await handleChatTurn("确认", session);
        expect(reply.text).toContain("当前不能直接出发");
        expect(reply.text).toContain("你可以继续直接说换方案、改时间、改地点、改人数");
        expect(session.mode).toBe("confirmed");
    });
    it("explains best-effort retry guidance when planning ends without an approved plan", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle(makePlan(), {
            status: "failed_after_max_rounds",
            approvedPlanId: undefined,
            judgeSummary: "failed; no approved plan; best plan-1; degraded review",
            planningCycle: {
                cycleId: "cycle-1",
                requestId: "req-ready",
                round: 3,
                status: "failed_after_max_rounds",
                candidatePlanIds: ["plan-1"],
                judgeSummary: "failed; no approved plan; best plan-1; degraded review",
                createdAt: "2026-06-04T00:00:00.000Z",
                updatedAt: "2026-06-04T00:00:00.000Z",
            },
        }));
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        expect(reply.text).toContain("已完成 1 轮规划评审");
        expect(reply.text).toContain("下面为你生成了 1 条可执行方案");
        expect(reply.text).toContain("继续调整时间、地点、人数或偏好后重新生成");
    });
    it("adds explicit time-conflict guidance when best-effort is caused by a tight schedule", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle(makePlan(), {
            status: "failed_after_max_rounds",
            approvedPlanId: undefined,
            planJudgements: [{
                    planId: "plan-1",
                    decision: "reject",
                    totalScore: 55,
                    scoreBand: "weak",
                    confidence: 0.82,
                    dimensionScores: [],
                    blockingIssues: [],
                    warnings: [{
                            code: "time_window_moderate_overrun",
                            severity: "warning",
                            message: "The plan slightly overruns the requested window.",
                            dimensionKey: "time_pacing",
                            fixHint: "Extend the time window or shorten the itinerary.",
                        }],
                    strengths: [],
                    plannerFeedback: {
                        summary: "Schedule is too tight for the requested movie and meal sequence.",
                        instructions: ["Reduce one stop or extend the available outing window."],
                        keep: [],
                        change: ["time window"],
                        avoid: [],
                    },
                    shouldRetryPlanning: true,
                }],
            judgeSummary: "failed; no approved plan; best plan-1; stable review; time window overrun",
            planningCycle: {
                cycleId: "cycle-time-conflict",
                requestId: "req-ready",
                round: 3,
                status: "failed_after_max_rounds",
                candidatePlanIds: ["plan-1"],
                judgeSummary: "failed; no approved plan; best plan-1; stable review; time window overrun",
                createdAt: "2026-06-04T00:00:00.000Z",
                updatedAt: "2026-06-04T00:00:00.000Z",
            },
        }));
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        expect(reply.text).toContain("已完成 1 轮规划评审");
        expect(reply.text).toContain("下面为你生成了 1 条可执行方案");
        expect(reply.text).toContain("plan-1");
    });
    it("adds explicit supply guidance when best-effort is caused by nearby availability shortage", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput.mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle(makePlan(), {
            status: "failed_after_max_rounds",
            approvedPlanId: undefined,
            planJudgements: [{
                    planId: "plan-1",
                    decision: "reject",
                    totalScore: 52,
                    scoreBand: "weak",
                    confidence: 0.84,
                    dimensionScores: [],
                    blockingIssues: [{
                            code: "nearby_supply_unavailable",
                            severity: "blocking",
                            message: "No nearby activity supply matched the request.",
                            dimensionKey: "executability",
                            fixHint: "Change location, widen radius, or switch activity type.",
                        }],
                    warnings: [],
                    strengths: [],
                    plannerFeedback: {
                        summary: "No feasible nearby plan was available after tool-backed planning.",
                        instructions: ["Try a broader radius or a different activity type."],
                        keep: [],
                        change: ["location or activity type"],
                        avoid: [],
                    },
                    shouldRetryPlanning: true,
                }],
            judgeSummary: "failed; no approved plan; best plan-1; stable review; no feasible nearby plan",
            planningCycle: {
                cycleId: "cycle-supply-conflict",
                requestId: "req-ready",
                round: 3,
                status: "failed_after_max_rounds",
                candidatePlanIds: ["plan-1"],
                judgeSummary: "failed; no approved plan; best plan-1; stable review; no feasible nearby plan",
                createdAt: "2026-06-04T00:00:00.000Z",
                updatedAt: "2026-06-04T00:00:00.000Z",
            },
        }));
        const session = createChatSessionState();
        const reply = await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        expect(reply.text).toContain("已完成 1 轮规划评审");
        expect(reply.text).toContain("下面为你生成了 1 条可执行方案");
        expect(reply.text).toContain("plan-1");
    });
    it("keeps merged revision context after a replanning failure", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-revision-fail-1",
                    rawText: "今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁\n修改要求：我想吃烧烤",
                },
            }),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-revision-fail-2",
                    rawText: "今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁\n修改要求：我想吃烧烤\n修改要求：改成室内一点",
                },
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle())
            .mockRejectedValueOnce(new Error("No feasible nearby plan was available after tool-backed planning."))
            .mockResolvedValueOnce(makePlanningCycle());
        const session = createChatSessionState();
        await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        await handleChatTurn("我想吃烧烤", session);
        await handleChatTurn("改成室内一点", session);
        const thirdCall = mockedAnalyzePlanningInput.mock.calls[2];
        expect(thirdCall?.[0]).toContain("修改要求：改成室内一点");
        expect(thirdCall?.[0]).toContain("location:");
        expect(thirdCall?.[0]).toContain("group:");
        expect(thirdCall?.[0]).toContain("start_time:");
        expect(thirdCall?.[1]).toEqual({ authorizedDeviceLocation: undefined });
    });
    it("keeps context after confirmation and replans from follow-up preference changes", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedConfirmPlan.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        })
            .mockResolvedValue({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-confirmed-revised",
                    rawText: "今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁\n修改要求：我想吃烧烤",
                },
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle())
            .mockResolvedValue(makePlanningCycle(planCandidateSchema.parse({
            ...makePlan(),
            planId: "plan-bbq",
            title: "室内乐园 + 烧烤晚餐",
        })));
        mockedConfirmPlan.mockResolvedValueOnce({
            planId: "plan-1",
            actions: [],
            shareMessage: "搞定了",
            selectedAddOns: [],
            usedRecommendedAddOns: false,
            executionStatus: "ready_to_go",
            readyToGo: true,
            blockingIssues: [],
            degradedExperienceNotes: [],
            departureAdvice: [],
            receiptSummary: [],
            outcomeMessage: "",
            nextSteps: [],
        });
        const session = createChatSessionState();
        await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        await handleChatTurn("确认", session);
        const reply = await handleChatTurn("我想吃烧烤", session);
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith(expect.stringContaining("修改要求：我想吃烧烤"), { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("更新后的方案");
        expect(session.mode).toBe("plans_shown");
    });
    it("replans after selection when the user changes preference before confirmation", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedSelectPlan.mockReset();
        const primaryPlan = makePlan();
        const fallbackPlan = planCandidateSchema.parse({
            ...makePlan(),
            planId: "plan-2",
            title: "备选方案",
            fallbackLevel: "fallback",
        });
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeReadyIntent(),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-selected-revised",
                    rawText: "今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁\n修改要求：我想吃火锅",
                },
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle(primaryPlan))
            .mockResolvedValueOnce(makePlanningCycle(primaryPlan));
        mockedSelectPlan.mockReturnValue({
            requestId: "req-ready",
            plans: [primaryPlan, fallbackPlan],
        });
        const session = createChatSessionState();
        await handleChatTurn("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", session);
        await handleChatTurn("选方案一", session);
        const reply = await handleChatTurn("我想吃火锅", session);
        expect(mockedAnalyzePlanningInput).toHaveBeenLastCalledWith(expect.stringContaining("修改要求：我想吃火锅"), { authorizedDeviceLocation: undefined });
        expect(reply.text).toContain("更新后的方案");
        expect(reply.text).toContain("已调整用餐偏好");
        expect(session.mode).toBe("plans_shown");
    });
    it("keeps context after a location revision and then a weak preference-only revision", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-revision-base",
                    rawText: "今天下午两点到六点想和两个朋友去阜新市解放广场附近散步和吃饭",
                    locationText: "阜新市解放广场附近",
                    preferredStartTime: "14:00",
                    durationHours: 4,
                },
                outingMode: "friends",
                groupProfile: {
                    groupType: "friends",
                    adults: 3,
                    children: 0,
                    childAges: [],
                    dietaryNotes: [],
                    socialNotes: [],
                },
            }),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-revision-location",
                    rawText: "修改要求：我改主意了，现在想去阜新市万达广场附近玩，时间人数不变\nlocation: 阜新市万达广场\ngroup: 和朋友一起，3个人\nstart_time: 14:00开始\nduration: 4小时",
                    locationText: "阜新市万达广场附近",
                    preferredStartTime: "14:00",
                    durationHours: 4,
                },
                outingMode: "friends",
                groupProfile: {
                    groupType: "friends",
                    adults: 3,
                    children: 0,
                    childAges: [],
                    dietaryNotes: [],
                    socialNotes: [],
                },
            }),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: parsedIntentSchema.parse({
                ...makeReadyIntent(),
                request: {
                    ...makeReadyIntent().request,
                    requestId: "req-revision-preference",
                    rawText: "修改要求：我想去ktv和吃烧烤\nlocation: 阜新市万达广场附近\ngroup: 和朋友一起，3个人\nstart_time: 14:00开始\nduration: 4小时",
                    locationText: "阜新市万达广场附近",
                    preferredStartTime: "14:00",
                    durationHours: 4,
                },
                outingMode: "friends",
                groupProfile: {
                    groupType: "friends",
                    adults: 3,
                    children: 0,
                    childAges: [],
                    dietaryNotes: [],
                    socialNotes: [],
                },
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle())
            .mockResolvedValueOnce(makePlanningCycle())
            .mockResolvedValueOnce(makePlanningCycle());
        const session = createChatSessionState();
        await handleChatTurn("今天下午两点到六点想和两个朋友去阜新市解放广场附近散步和吃饭", session);
        await handleChatTurn("我改主意了，现在想去阜新市万达广场附近玩，时间人数不变", session);
        const reply = await handleChatTurn("我想去ktv和吃烧烤", session);
        const thirdCall = mockedAnalyzePlanningInput.mock.calls[2];
        expect(thirdCall?.[0]).toContain("修改要求：我想去ktv和吃烧烤");
        expect(thirdCall?.[0]).toContain("location: 阜新市万达广场附近");
        expect(thirdCall?.[0]).toContain("group: 和朋友一起，3个人");
        expect(thirdCall?.[0]).toContain("start_time: 14:00开始");
        expect(reply.text).toContain("更新后的方案");
        expect(session.mode).toBe("plans_shown");
    });
});
