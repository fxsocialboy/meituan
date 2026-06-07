import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/agenda-service.js", () => ({
    getTodayAgenda: vi.fn(),
}));
vi.mock("../../src/agent/executor.js", () => ({
    confirmPlan: vi.fn(),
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
vi.mock("../../src/agent/planning-orchestrator.js", () => ({
    runPlanningCycle: vi.fn(),
}));
import { confirmPlan } from "../../src/agent/executor.js";
import { analyzePlanningInput } from "../../src/agent/input-gateway.js";
import { runPlanningCycle } from "../../src/agent/planning-orchestrator.js";
import { handleChatTurn } from "../../src/chat/router.js";
import { createChatSessionState } from "../../src/chat/session.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
const mockedAnalyzePlanningInput = vi.mocked(analyzePlanningInput);
const mockedConfirmPlan = vi.mocked(confirmPlan);
const mockedRunPlanningCycle = vi.mocked(runPlanningCycle);
function makeIntent(overrides) {
    const base = {
        request: {
            requestId: "req-base",
            rawText: "今天晚上想和女朋友在上海交通大学闵行校区思源门附近散步和吃夜宵，19:00开始，玩2小时",
            scenarioHint: "couple",
            locationText: "上海交通大学闵行校区思源门附近",
            preferredStartTime: "19:00",
            durationHours: 2,
            maxDistanceKm: 5,
            budgetLevel: "medium",
            weatherPreference: "flexible",
            celebrationType: "none",
            mobilityNeeds: [],
            mealCategories: ["snack"],
            activityCategories: ["walk"],
            planStructurePreference: "activity_then_meal",
            hardConstraints: [],
            softPreferences: [],
            status: "received",
        },
        outingMode: "couple",
        groupProfile: {
            groupType: "couple",
            adults: 2,
            children: 0,
            childAges: [],
            dietaryNotes: [],
            socialNotes: [],
        },
        keywords: ["散步", "夜宵"],
        optionalAddOns: [],
        needsReview: false,
    };
    return parsedIntentSchema.parse({
        ...base,
        ...overrides,
        request: {
            ...base.request,
            ...(overrides?.request ?? {}),
        },
        groupProfile: {
            ...base.groupProfile,
            ...(overrides?.groupProfile ?? {}),
        },
    });
}
function makePlan(planId, title, mealName) {
    return planCandidateSchema.parse({
        planId,
        title,
        suitabilityScore: 86,
        fallbackLevel: "primary",
        reservationNeeded: false,
        rationale: "good fit",
        fitSummary: ["short transfer", "easy to execute"],
        recommendedAddOns: [],
        executionPreview: ["reserve dinner"],
        executionReminders: ["leave buffer before dinner"],
        operationalRiskLevel: "low",
        fallbackStrategySummary: ["switch dinner venue if needed"],
        readyToGoChecklist: ["confirm meal stop"],
        executionPolicySummary: ["meal is required"],
        shareMessage: "今晚安排好了。",
        notes: [],
        steps: [
            {
                stepId: `${planId}-activity`,
                stepType: "activity",
                targetId: `${planId}-activity-target`,
                targetName: "Campus Walk",
                startTime: "19:00",
                endTime: "20:00",
                durationMinutes: 60,
                executionPolicy: "recommended",
                failureImpact: "degrade",
                notes: [],
            },
            {
                stepId: `${planId}-meal`,
                stepType: "meal",
                targetId: `${planId}-meal-target`,
                targetName: mealName,
                startTime: "20:15",
                endTime: "21:15",
                durationMinutes: 60,
                executionPolicy: "required",
                failureImpact: "blocker",
                notes: [],
            },
        ],
    });
}
function makePlanningCycle(plan = makePlan("plan-1", "默认方案", "餐厅"), overrides) {
    return {
        status: "approved",
        round: 1,
        candidatePlans: [plan],
        planJudgements: [],
        approvedPlanId: plan.planId,
        bestPlanId: plan.planId,
        judgeSummary: `approved ${plan.planId}`,
        planningCycle: {
            cycleId: "cycle-integration-1",
            requestId: "req-base",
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
describe("chat multi-turn context integration", () => {
    it("accumulates clarification fields across turns and reaches plan generation", async () => {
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
            originalUserInput: "今天想去阜新市实验中学附近玩\ngroup: 我自己一个人",
            question: "你大概几点开始，准备玩多久？",
            missingFields: ["start_time", "duration", "preferences"],
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-clarify-integration",
                    rawText: "今天想去阜新市实验中学附近玩\ngroup: 我自己一个人\nstart_time: 晚上七点开始，玩到九点\npreferences: 想散步和吃烧烤",
                    locationText: "阜新市实验中学附近",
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
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle(makePlan("plan-clarify-1", "散步 + 烧烤", "烧烤店")));
        const session = createChatSessionState();
        const reply1 = await handleChatTurn("今天想去阜新市实验中学附近玩", session);
        const reply2 = await handleChatTurn("我自己一个人", session);
        const reply3 = await handleChatTurn("晚上七点开始，玩到九点，想散步和吃烧烤", session);
        expect(reply1.text).toContain("还缺");
        expect(reply2.text).toContain("还缺");
        expect(reply3.text).toContain("plan-clarify-1");
        expect(session.pendingClarification).toBeUndefined();
        expect(session.latestPlanningInput).toContain("group: 我自己一个人");
        expect(session.latestPlanningInput).toContain("start_time: 晚上七点开始，玩到九点");
        expect(session.latestPlanningInput).toContain("preferences: 想散步和吃烧烤");
    });
    it("does not generate plans when location is still missing after clarification", async () => {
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
            originalUserInput: "我今天和朋友出去玩\nstart_time: 下午两点开始，玩到晚上八点\nduration: 玩到晚上八点\ngroup: 一共两个人，都是男大学生",
            question: "还缺地点。你想在哪附近安排？",
            missingFields: ["location"],
        });
        const session = createChatSessionState();
        const reply1 = await handleChatTurn("我今天和朋友出去玩", session);
        const reply2 = await handleChatTurn("下午两点开始，玩到晚上八点，一共两个人，都是男大学生", session);
        expect(reply1.text).toContain("还缺");
        expect(reply2.text).toContain("地点");
        expect(session.mode).toBe("clarifying");
        expect(session.pendingClarification?.missingFields).toEqual(["location"]);
        expect(mockedRunPlanningCycle).not.toHaveBeenCalled();
    });
    it("accepts a manual location reply after IP consent is offered", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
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
            intent: makeIntent({
                request: {
                    requestId: "req-manual-location-integration",
                    rawText: "今天想在附近玩一玩\nlocation: 上海市南京东路",
                    locationText: "上海市南京东路",
                },
            }),
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle(makePlan("plan-manual-location", "南京东路散步 + 晚饭", "商圈餐厅")));
        const session = createChatSessionState();
        const firstReply = await handleChatTurn("今天想在附近玩一玩", session);
        const secondReply = await handleChatTurn("上海市南京东路", session);
        expect(firstReply.text).toContain("IP");
        expect(secondReply.text).toContain("plan-manual-location");
        expect(session.pendingClarification).toBeUndefined();
    });
    it("accepts an English manual location reply after IP consent is offered", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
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
            intent: makeIntent({
                request: {
                    requestId: "req-manual-location-integration-en",
                    rawText: "I want to hang out nearby this afternoon\nlocation: Nanjing East Road, Shanghai",
                    locationText: "Nanjing East Road, Shanghai",
                },
            }),
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle(makePlan("plan-manual-location-en", "Nanjing East Road walk + dinner", "Mall Restaurant")));
        const session = createChatSessionState();
        await handleChatTurn("I want to hang out nearby this afternoon", session);
        const secondReply = await handleChatTurn("Nanjing East Road, Shanghai", session);
        expect(secondReply.text).toContain("plan-manual-location-en");
        expect(session.pendingClarification).toBeUndefined();
    });
    it("continues revising within the same conversation after confirmation", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedConfirmPlan.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-initial",
                },
            }),
        })
            .mockResolvedValue({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-bbq",
                    rawText: "修改要求：我想吃烧烤\nlocation: 上海交通大学闵行校区思源门附近\ngroup: 和对象一起，2个人\nstart_time: 19:00开始\nduration: 2小时",
                },
                keywords: ["散步", "烧烤", "夜宵"],
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle(makePlan("plan-original", "散步 + 夜宵", "校园夜宵店")))
            .mockResolvedValue(makePlanningCycle(makePlan("plan-bbq", "散步 + 烧烤夜宵", "烧烤店")));
        mockedConfirmPlan.mockResolvedValueOnce({
            planId: "plan-original",
            actions: [],
            shareMessage: "已确认。",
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
        await handleChatTurn("今天晚上想和女朋友在上海交通大学闵行校区思源门附近散步和吃夜宵，19:00开始，玩2小时", session);
        await handleChatTurn("确认", session);
        const reply = await handleChatTurn("我想吃烧烤", session);
        expect(reply.text).toContain("更新后的方案");
        expect(reply.text).toContain("烧烤");
        expect(session.mode).toBe("plans_shown");
        expect(session.latestPlanningInput).toContain("修改要求：我想吃烧烤");
    });
    it("replans after a no-feasible planner failure when the user relaxes the request", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-no-feasible-base",
                    rawText: "今天下午两点到四点我想和女朋友去上海市吴泾宝龙广场附近看电影再吃正餐",
                    locationText: "上海市吴泾宝龙广场附近",
                    preferredStartTime: "14:00",
                    durationHours: 2,
                    mealCategories: ["unspecified"],
                    activityCategories: ["movie"],
                },
                keywords: ["电影", "正餐"],
            }),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-no-feasible-relaxed",
                    rawText: "修改要求：那我延长到六点半\nlocation: 上海市吴泾宝龙广场附近\ngroup: 和对象一起，2个人\nstart_time: 14:00开始\nduration: 4.5小时",
                    locationText: "上海市吴泾宝龙广场附近",
                    preferredStartTime: "14:00",
                    durationHours: 4.5,
                    mealCategories: ["unspecified"],
                    activityCategories: ["movie"],
                },
                keywords: ["电影", "正餐"],
            }),
        });
        mockedRunPlanningCycle
            .mockRejectedValueOnce(new Error("No feasible nearby plan was available after tool-backed planning."))
            .mockResolvedValueOnce(makePlanningCycle(makePlan("plan-relaxed", "电影 + 晚餐", "湘菜小炒")));
        const session = createChatSessionState();
        const firstReply = await handleChatTurn("今天下午两点到四点我想和女朋友去上海市吴泾宝龙广场附近看电影再吃正餐", session);
        const secondReply = await handleChatTurn("那我延长到六点半", session);
        expect(firstReply.text).toContain("没有找到可稳定执行的附近方案");
        expect(mockedAnalyzePlanningInput).toHaveBeenCalledTimes(2);
        expect(mockedAnalyzePlanningInput.mock.calls[1]?.[0]).toContain("那我延长到六点半");
        expect(secondReply.text).toContain("plan-relaxed");
        expect(session.mode).toBe("plans_shown");
    });
    it("replans after a non-ready confirm result when the user changes the request", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedConfirmPlan.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-exec-failed-base",
                },
            }),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-exec-failed-revised",
                    rawText: "修改要求：那就换个地点附近吃饭\nlocation: 上海交通大学闵行校区思源门附近\ngroup: 和对象一起，2个人\nstart_time: 19:00开始\nduration: 2小时",
                },
                keywords: ["吃饭"],
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle(makePlan("plan-failed-exec", "散步 + 夜宵", "校园夜宵店")))
            .mockResolvedValueOnce(makePlanningCycle(makePlan("plan-replanned", "附近吃饭", "新餐厅")));
        mockedConfirmPlan.mockResolvedValueOnce({
            planId: "plan-failed-exec",
            actions: [
                {
                    actionId: "failed-reserve",
                    actionType: "reserve_restaurant",
                    planId: "plan-failed-exec",
                    status: "failed",
                    message: "餐厅预订失败：校园夜宵店",
                    failureReason: "餐厅预订失败：校园夜宵店",
                    blocking: true,
                    degraded: false,
                    retryable: true,
                    outcomeCode: "rejected",
                },
            ],
            shareMessage: "还没锁定成功",
            selectedAddOns: [],
            usedRecommendedAddOns: false,
            executionStatus: "needs_attention",
            readyToGo: false,
            blockingIssues: ["餐厅预订失败：校园夜宵店"],
            degradedExperienceNotes: [],
            departureAdvice: ["先补齐失败的关键预订，再决定是否按原计划出发。"],
            receiptSummary: ["已完成 0 个动作", "1 个动作失败"],
            outcomeMessage: "还有关键动作需要处理，当前不能直接出发：餐厅预订失败：校园夜宵店",
            nextSteps: ["你也可以直接改时间、地点、人数或偏好，我会基于当前会话重新规划。"],
        });
        const session = createChatSessionState();
        await handleChatTurn("今天晚上想和女朋友在上海交通大学闵行校区思源门附近散步和吃夜宵，19:00开始，玩2小时", session);
        const confirmReply = await handleChatTurn("确认", session);
        const revisedReply = await handleChatTurn("那就换个地点附近吃饭", session);
        expect(confirmReply.text).toContain("当前不能直接出发");
        expect(revisedReply.text).toContain("plan-replanned");
        expect(mockedAnalyzePlanningInput).toHaveBeenCalledTimes(2);
        expect(mockedAnalyzePlanningInput.mock.calls[1]?.[0]).toContain("那就换个地点附近吃饭");
        expect(session.mode).toBe("plans_shown");
    });
    it("inherits prior time and group fields when the user changes only the location", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-fuxin-initial",
                    rawText: "今天下午想和朋友在阜新市解放广场附近玩4小时，下午两点开始，四个人，先唱歌再吃烧烤",
                    locationText: "阜新市解放广场附近",
                    preferredStartTime: "14:00",
                    durationHours: 4,
                    budgetLevel: "medium",
                    weatherPreference: "flexible",
                    mealCategories: ["bbq"],
                    activityCategories: ["shopping"],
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
            }),
        })
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-fuxin-revised",
                    rawText: "修改要求：我改主意了，现在想去阜新市万达广场附近逛街和吃饭，时间、人数和之前一样",
                    locationText: "阜新市万达广场附近",
                    preferredStartTime: "14:00",
                    durationHours: 4,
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
            }),
        });
        mockedRunPlanningCycle
            .mockResolvedValueOnce(makePlanningCycle(makePlan("plan-fuxin-1", "唱歌 + 烧烤", "烧烤店")))
            .mockResolvedValueOnce(makePlanningCycle(makePlan("plan-fuxin-2", "逛街 + 晚饭", "商圈餐厅")));
        const session = createChatSessionState();
        await handleChatTurn("今天下午想和朋友在阜新市解放广场附近玩4小时，下午两点开始，四个人，先唱歌再吃烧烤", session);
        const reply = await handleChatTurn("我改主意了，现在想去阜新市万达广场附近逛街和吃饭，时间、人数和之前一样", session);
        const secondCall = mockedAnalyzePlanningInput.mock.calls[1];
        expect(secondCall?.[0]).toContain("修改要求：我改主意了，现在想去阜新市万达广场附近逛街和吃饭，时间、人数和之前一样");
        expect(secondCall?.[0]).toContain("location: 阜新市万达广场");
        expect(secondCall?.[0]).toContain("group:");
        expect(secondCall?.[0]).toContain("4个人");
        expect(secondCall?.[0]).toContain("start_time: 14:00开始");
        expect(secondCall?.[0]).toContain("duration: 4小时");
        expect(reply.text).toContain("更新后的方案");
        expect(session.mode).toBe("plans_shown");
    });
    it("keeps the latest context across two consecutive revisions", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-chain-1",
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
            intent: makeIntent({
                request: {
                    requestId: "req-chain-2",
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
            intent: makeIntent({
                request: {
                    requestId: "req-chain-3",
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
            .mockResolvedValueOnce(makePlanningCycle(makePlan("plan-chain-1", "解放广场散步 + 吃饭", "餐厅")))
            .mockResolvedValueOnce(makePlanningCycle(makePlan("plan-chain-2", "万达广场轻松玩 + 晚饭", "商圈餐厅")))
            .mockResolvedValueOnce(makePlanningCycle(makePlan("plan-chain-3", "KTV + 烧烤", "烧烤店")));
        const session = createChatSessionState();
        await handleChatTurn("今天下午两点到六点想和两个朋友去阜新市解放广场附近散步和吃饭", session);
        await handleChatTurn("我改主意了，现在想去阜新市万达广场附近玩，时间人数不变", session);
        const reply = await handleChatTurn("我想去ktv和吃烧烤", session);
        expect(reply.text).toContain("plan-chain-3");
        expect(session.latestPlanningInput).toContain("location: 阜新市万达广场附近");
        expect(session.latestPlanningInput).toContain("group: 和朋友一起，3个人");
        expect(session.mode).toBe("plans_shown");
    });
    it("does not fall back to historical plans when the current turn has no candidates", async () => {
        const session = createChatSessionState();
        session.activeRequestId = "req-old";
        session.lastPresentedPlanIds = [];
        session.mode = "editing_plan";
        const reply = await handleChatTurn("选第一个", session);
        expect(reply.text).toContain("当前没有可选方案");
    });
    it("treats a generic fresh outing opener as a new request even after plans were shown", async () => {
        mockedAnalyzePlanningInput.mockReset();
        mockedRunPlanningCycle.mockReset();
        mockedAnalyzePlanningInput
            .mockResolvedValueOnce({
            status: "ready",
            intent: makeIntent({
                request: {
                    requestId: "req-old-plan",
                },
            }),
        })
            .mockResolvedValueOnce({
            status: "needs_clarification",
            reason: "missing_info",
            originalUserInput: "我今天要出去玩",
            question: "这次是谁一起去、几个人？",
            missingFields: ["outing_mode", "group_size", "location", "start_time", "duration"],
        });
        mockedRunPlanningCycle.mockResolvedValueOnce(makePlanningCycle(makePlan("plan-old", "老方案", "老餐厅")));
        const session = createChatSessionState();
        await handleChatTurn("今天下午两点到六点想和两个朋友去阜新市解放广场附近散步和吃饭", session);
        const reply = await handleChatTurn("我今天要出去玩", session);
        expect(reply.text).toContain("还缺");
        expect(reply.text).not.toContain("更新后的方案");
        expect(mockedAnalyzePlanningInput.mock.calls[1]?.[0]).toBe("我今天要出去玩");
    });
});
