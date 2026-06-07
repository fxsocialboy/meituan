import { describe, expect, it } from "vitest";
import { formatAgendaPresentation, formatExecutionPresentation, formatLifecyclePresentation, formatPlanPresentation, } from "../../src/cli/presenters.js";
import { executionSummarySchema } from "../../src/domain/execution.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { requestLifecycleAggregateSchema } from "../../src/domain/lifecycle.js";
const intent = parsedIntentSchema.parse({
    request: {
        requestId: "req-cli-demo",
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
        arrivalBufferMinutes: 15,
        mealBufferMinutes: 20,
        queueTolerance: "medium",
        transitPreference: "flexible",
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
    keywords: ["约会"],
    optionalAddOns: ["flowers"],
    needsReview: false,
});
const plan = planCandidateSchema.parse({
    planId: "plan-cli-demo",
    title: "陶艺 + 晚餐",
    suitabilityScore: 92,
    fallbackLevel: "primary",
    reservationNeeded: true,
    shareMessage: "搞定了，下午 15:00 出发，先去陶艺馆，再去餐厅。",
    rationale: "best fit for a couple outing with indoor preference",
    fitSummary: ["date atmosphere works well", "indoor schedule avoids weather friction"],
    recommendedAddOns: ["flowers", "gift"],
    executionPreview: ["hold activity slot", "reserve dinner table", "send share message after confirmation"],
    executionReminders: ["15:00 前 30 分钟完成确认"],
    operationalRiskLevel: "medium",
    fallbackStrategySummary: ["if queue grows, switch the meal step to a lower-risk bistro"],
    readyToGoChecklist: ["确认活动名额", "确认餐厅预订", "把分享文案发给同行人"],
    executionPolicySummary: ["activity booking is required"],
    notes: [],
    steps: [
        {
            stepId: "activity-1",
            stepType: "activity",
            targetId: "activity_couple_art_cafe",
            targetName: "陶艺馆",
            startTime: "15:00",
            endTime: "16:40",
            durationMinutes: 100,
            executionPolicy: "required",
            failureImpact: "blocker",
            notes: ["indoor date"],
        },
        {
            stepId: "transit-1",
            stepType: "transit",
            targetId: "transit_activity_to_meal",
            targetName: "步行转场",
            startTime: "16:40",
            endTime: "17:00",
            durationMinutes: 20,
            travelMinutesFromPrevious: 20,
            notes: [],
        },
        {
            stepId: "meal-1",
            stepType: "meal",
            targetId: "restaurant_couple_bistro",
            targetName: "安静小馆",
            startTime: "17:00",
            endTime: "18:30",
            durationMinutes: 90,
            bufferBeforeMinutes: 10,
            executionPolicy: "required",
            failureImpact: "degrade",
            notes: ["quiet table"],
        },
    ],
});
const baseSummary = executionSummarySchema.parse({
    planId: plan.planId,
    actions: [
        {
            actionId: "a1",
            actionType: "reserve_restaurant",
            planId: plan.planId,
            status: "succeeded",
            referenceId: "rest-123",
            message: "已提交餐厅预订：安静小馆",
            blocking: true,
            degraded: false,
            retryable: false,
            outcomeCode: "confirmed",
        },
        {
            actionId: "a2",
            actionType: "book_activity",
            planId: plan.planId,
            status: "succeeded",
            referenceId: "act-123",
            message: "已提交活动预订：陶艺馆",
            blocking: true,
            degraded: false,
            retryable: false,
            outcomeCode: "confirmed",
        },
        {
            actionId: "a3",
            actionType: "order_addon",
            planId: plan.planId,
            status: "failed",
            message: "附加服务下单失败：flowers",
            failureReason: "Local florist unavailable",
            blocking: false,
            degraded: true,
            retryable: true,
            outcomeCode: "rejected",
        },
        {
            actionId: "a4",
            actionType: "send_share",
            planId: plan.planId,
            status: "succeeded",
            message: "已生成并发送分享文案：陶艺 + 晚餐",
            blocking: false,
            degraded: false,
            retryable: false,
            outcomeCode: "confirmed",
        },
    ],
    shareMessage: plan.shareMessage,
    selectedAddOns: ["flowers", "gift"],
    usedRecommendedAddOns: true,
    executionStatus: "partially_ready",
    readyToGo: true,
    blockingIssues: [],
    degradedExperienceNotes: ["Local florist unavailable"],
    departureAdvice: ["按计划在 15:00 左右出发即可。"],
    receiptSummary: ["已完成 3 个动作", "1 个动作失败"],
    outcomeMessage: "大部分动作已完成，核心行程可执行，但有部分非阻塞项未达成。",
    nextSteps: ["如需附加服务，建议改用其他商家或去掉失败的 add-on 后重试。"],
});
const restaurantSummary = executionSummarySchema.parse({
    ...baseSummary,
    restaurantBookingSummary: {
        venueName: "安静小馆",
        mockArrivalTime: "17:00",
        partySize: 2,
        arrivalHint: "建议按预订时间前后 10-15 分钟内到店",
    },
});
const movieSummary = executionSummarySchema.parse({
    ...baseSummary,
    movieTicketSummary: {
        venueName: "Mock Cinema",
        mockShowTime: "15:00",
        ticketCount: 2,
        arrivalHint: "建议开场前 15 分钟到场取票或检票",
    },
});
const performanceSummary = executionSummarySchema.parse({
    ...baseSummary,
    performanceTicketSummary: {
        venueName: "Grand Theatre",
        mockShowTime: "19:30",
        ticketCount: 2,
        arrivalHint: "建议开场前 20 分钟到场检票",
    },
});
const venueVisitSummary = executionSummarySchema.parse({
    ...baseSummary,
    venueVisitSummary: {
        venueName: "City Memory Museum",
        mockEntryWindow: "15:00",
        visitorCount: 2,
        entryHint: "建议提前 10 分钟到场核验预约信息",
    },
});
const blockingFailureSummary = executionSummarySchema.parse({
    ...baseSummary,
    executionStatus: "needs_attention",
    readyToGo: false,
    blockingIssues: ["餐厅预订失败：安静小馆"],
    outcomeMessage: "还有关键动作需要处理，当前不能直接出发：餐厅预订失败：安静小馆",
    nextSteps: [
        "餐厅环节有异常，建议优先切换到 fallback 方案或提前电话确认。",
        "你也可以直接改时间、地点、人数或偏好，我会基于当前会话重新规划。",
    ],
    actions: [
        {
            actionId: "bf-1",
            actionType: "reserve_restaurant",
            planId: plan.planId,
            status: "failed",
            message: "餐厅预订失败：安静小馆",
            failureReason: "餐厅预订失败：安静小馆",
            blocking: true,
            degraded: false,
            retryable: true,
            outcomeCode: "rejected",
        },
    ],
});
const ktvSummary = executionSummarySchema.parse({
    ...baseSummary,
    ktvBookingSummary: {
        venueName: "Star KTV",
        mockRoomWindow: "15:00-17:00",
        roomType: "中包",
        partySizeHint: "当前 4 人，适合中包",
        arrivalHint: "建议提前 10 分钟到店确认包厢与时段",
    },
});
describe("CLI presenters", () => {
    it("renders agenda output with local and external sections", () => {
        const output = formatAgendaPresentation({
            generatedAt: "2026-05-17T08:00:00.000Z",
            localItems: [
                {
                    itemId: "req-cli-demo",
                    title: "陶艺 + 晚餐",
                    startTimeLabel: "15:00",
                    endTimeLabel: "18:30",
                    statusLabel: "现在可以出发",
                    source: "local_outing",
                    requestId: "req-cli-demo",
                    planId: "plan-cli-demo",
                    notes: ["北京市海淀区"],
                },
            ],
            externalItems: [
                {
                    itemId: "ext-1",
                    title: "团队例会",
                    startTimeLabel: "10:00",
                    endTimeLabel: "10:30",
                    statusLabel: "已安排",
                    source: "external_calendar",
                    notes: [],
                },
            ],
            externalSourceConfigured: true,
            externalSourceHealthy: true,
            userContext: {
                displayName: "Yanyi",
                timezone: "Asia/Shanghai",
                todayAgendaSourceAvailable: true,
            },
            notes: ["已合并本地 outing 安排与外部日程。"],
        });
        expect(output).toContain("Yanyi，这是你今天的安排。");
        expect(output).toContain("本地出游安排");
        expect(output).toContain("15:00-18:30｜陶艺 + 晚餐｜现在可以出发");
        expect(output).toContain("外部日程");
        expect(output).toContain("10:00-10:30｜团队例会｜已安排");
    });
    it("renders plan output as a readable demo summary", () => {
        const output = formatPlanPresentation(intent, [plan]);
        expect(output).toContain("已生成 1 条可执行方案，请求 ID：req-cli-demo");
        expect(output).toContain("方案 1（推荐）｜陶艺 + 晚餐");
        expect(output).toContain("适配分 92  执行风险 中  建议先锁定预订");
        expect(output).toContain("检索锚点：北京市海淀区  半径 5 公里  provider mock");
        expect(output).toContain("行程安排");
        expect(output).toContain("15:00-16:40 活动：陶艺馆");
        expect(output).toContain("确认命令：npm run dev -- confirm --plan-id plan-cli-demo");
    });
    it("renders multiple activity steps in chronological order", () => {
        const multiActivityPlan = planCandidateSchema.parse({
            ...plan,
            planId: "plan-cli-multi",
            title: "电影前后双活动",
            steps: [
                {
                    stepId: "activity-1",
                    stepType: "activity",
                    targetId: "activity_couple_movie_cinema",
                    targetName: "Moonbeam Cinema",
                    startTime: "13:00",
                    endTime: "15:00",
                    durationMinutes: 120,
                    executionPolicy: "required",
                    failureImpact: "blocker",
                    notes: ["movie"],
                },
                {
                    stepId: "transit-1",
                    stepType: "transit",
                    targetId: "transit-1",
                    targetName: "Transit to Olive Terrace Wine-Free Kitchen",
                    startTime: "15:20",
                    endTime: "15:28",
                    durationMinutes: 8,
                    travelMinutesFromPrevious: 8,
                    notes: [],
                },
                {
                    stepId: "meal-1",
                    stepType: "meal",
                    targetId: "restaurant_couple_bistro",
                    targetName: "Olive Terrace Wine-Free Kitchen",
                    startTime: "15:43",
                    endTime: "17:13",
                    durationMinutes: 90,
                    executionPolicy: "required",
                    failureImpact: "blocker",
                    notes: ["dinner"],
                },
                {
                    stepId: "transit-2",
                    stepType: "transit",
                    targetId: "transit-2",
                    targetName: "Transit to Garden Tea Courtyard",
                    startTime: "17:28",
                    endTime: "17:36",
                    durationMinutes: 8,
                    travelMinutesFromPrevious: 8,
                    notes: [],
                },
                {
                    stepId: "activity-2",
                    stepType: "activity",
                    targetId: "activity_mixed_group_teahouse",
                    targetName: "Garden Tea Courtyard",
                    startTime: "17:36",
                    endTime: "18:36",
                    durationMinutes: 60,
                    executionPolicy: "optional",
                    failureImpact: "cosmetic",
                    notes: ["post-meal walk-down"],
                },
            ],
        });
        const output = formatPlanPresentation(intent, [multiActivityPlan]);
        expect(output).toContain("13:00-15:00 活动：Moonbeam Cinema");
        expect(output).toContain("15:43-17:13 用餐：Olive Terrace Wine-Free Kitchen");
        expect(output).toContain("17:36-18:36 活动：Garden Tea Courtyard");
    });
    it("renders confirmation output with restaurant booking summary when present", () => {
        const output = formatExecutionPresentation(restaurantSummary);
        expect(output).toContain("餐厅预订信息：安静小馆，17:00 Mock 到店，2 人");
        expect(output).toContain("到店提示：建议按预订时间前后 10-15 分钟内到店");
    });
    it("renders confirmation output with movie ticket summary when present", () => {
        const output = formatExecutionPresentation(movieSummary);
        expect(output).toContain("电影票信息：Mock Cinema，15:00 Mock 场次，2 张票");
        expect(output).toContain("到场提示：建议开场前 15 分钟到场取票或检票");
        expect(output).not.toContain("演出票务信息：");
    });
    it("renders confirmation output with performance ticket summary when present", () => {
        const output = formatExecutionPresentation(performanceSummary);
        expect(output).toContain("演出票务信息：Grand Theatre，19:30 Mock 开场，2 张票");
        expect(output).toContain("到场提示：建议开场前 20 分钟到场检票");
        expect(output).not.toContain("电影票信息：");
    });
    it("renders confirmation output with venue visit summary when present", () => {
        const output = formatExecutionPresentation(venueVisitSummary);
        expect(output).toContain("参观预约信息：City Memory Museum，15:00 Mock 入场时段，2 人");
        expect(output).toContain("入场提示：建议提前 10 分钟到场核验预约信息");
    });
    it("renders confirmation output with ktv booking summary when present", () => {
        const output = formatExecutionPresentation(ktvSummary);
        expect(output).toContain("KTV预订信息：Star KTV，15:00-17:00 Mock 包厢时段，中包");
        expect(output).toContain("人数提示：当前 4 人，适合中包");
        expect(output).toContain("到店提示：建议提前 10 分钟到店确认包厢与时段");
    });
    it("renders recovery guidance when blocking execution steps fail", () => {
        const output = formatExecutionPresentation(blockingFailureSummary);
        expect(output).toContain("恢复建议");
        expect(output).toContain("当前方案还有未完成的关键步骤");
        expect(output).toContain("重新生成新方案");
        expect(output).toContain("当前不能直接出发");
    });
    it("renders lifecycle status as a user-facing trip summary", () => {
        const aggregate = requestLifecycleAggregateSchema.parse({
            requestId: intent.request.requestId,
            intent,
            lifecycleState: "attention_needed",
            plans: [plan],
            selectedPlanId: plan.planId,
            confirmedPlanId: plan.planId,
            confirmedAt: "2026-04-29T08:00:00.000Z",
            executionSummary: movieSummary,
            fallbackReason: "Activity slot still needs confirmation",
            securedReservationRefs: ["rest-123", "act-123"],
            tripEvents: [
                {
                    eventId: "evt-1",
                    requestId: intent.request.requestId,
                    planId: plan.planId,
                    eventType: "departed",
                    note: "left home",
                    createdAt: "2026-04-29T08:10:00.000Z",
                },
            ],
            createdAt: "2026-04-29T07:50:00.000Z",
            updatedAt: "2026-04-29T08:10:00.000Z",
        });
        const output = formatLifecyclePresentation(aggregate);
        expect(output).toContain("请求 req-cli-demo：可出发，但有少量降级项");
        expect(output).toContain("当前方案：陶艺 + 晚餐（plan-cli-demo）");
        expect(output).toContain("出发状态：核心行程已锁定，可出发但有轻微降级。");
        expect(output).toContain("已锁定资源：rest-123  act-123");
        expect(output).toContain("最近动态：departed（left home）");
    });
});
