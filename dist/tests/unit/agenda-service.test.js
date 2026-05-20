import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/plan-store.js", () => ({
    listLifecycleAggregates: vi.fn(),
}));
vi.mock("../../src/providers/agenda-provider.js", () => ({
    getAgendaProvider: vi.fn(),
}));
vi.mock("../../src/config/env.js", () => ({
    getAgendaProviderConfig: vi.fn(),
}));
import { getAgendaPlanningContext, getTodayAgenda } from "../../src/agent/agenda-service.js";
import { getAgendaProviderConfig } from "../../src/config/env.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { requestLifecycleAggregateSchema } from "../../src/domain/lifecycle.js";
import { listLifecycleAggregates } from "../../src/agent/plan-store.js";
import { getAgendaProvider } from "../../src/providers/agenda-provider.js";
const mockedListLifecycleAggregates = vi.mocked(listLifecycleAggregates);
const mockedGetAgendaProvider = vi.mocked(getAgendaProvider);
const mockedGetAgendaProviderConfig = vi.mocked(getAgendaProviderConfig);
const baseIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-agenda-local",
        rawText: "今天下午和对象约会",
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
        dietaryNotes: [],
        socialNotes: [],
    },
    keywords: ["约会"],
    optionalAddOns: [],
    needsReview: false,
});
const activePlan = planCandidateSchema.parse({
    planId: "plan-agenda-local",
    title: "陶艺 + 晚餐",
    suitabilityScore: 92,
    fallbackLevel: "primary",
    reservationNeeded: true,
    shareMessage: "搞定了",
    rationale: "good fit",
    fitSummary: [],
    recommendedAddOns: [],
    executionPreview: [],
    executionReminders: [],
    operationalRiskLevel: "medium",
    fallbackStrategySummary: [],
    readyToGoChecklist: [],
    executionPolicySummary: [],
    notes: [],
    steps: [
        {
            stepId: "activity-1",
            stepType: "activity",
            targetId: "activity_1",
            targetName: "陶艺馆",
            startTime: "15:00",
            endTime: "16:40",
            durationMinutes: 100,
            notes: [],
        },
        {
            stepId: "meal-1",
            stepType: "meal",
            targetId: "restaurant_1",
            targetName: "安静小馆",
            startTime: "17:00",
            endTime: "18:30",
            durationMinutes: 90,
            notes: [],
        },
    ],
});
describe("agenda service", () => {
    it("returns local agenda items when no external provider is configured", async () => {
        mockedGetAgendaProviderConfig.mockReturnValue({ mode: "local-only", timeoutMs: 5000 });
        mockedGetAgendaProvider.mockReturnValue({
            listTodayAgenda: vi.fn().mockResolvedValue({ items: [] }),
        });
        mockedListLifecycleAggregates.mockReturnValue([
            requestLifecycleAggregateSchema.parse({
                requestId: baseIntent.request.requestId,
                intent: baseIntent,
                lifecycleState: "ready_to_go",
                plans: [activePlan],
                selectedPlanId: activePlan.planId,
                confirmedPlanId: activePlan.planId,
                confirmedAt: new Date().toISOString(),
                securedReservationRefs: [],
                tripEvents: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            }),
        ]);
        const snapshot = await getTodayAgenda();
        expect(snapshot.localItems).toHaveLength(1);
        expect(snapshot.localItems[0]?.title).toBe("陶艺 + 晚餐");
        expect(snapshot.externalItems).toHaveLength(0);
        expect(snapshot.notes[0]).toContain("尚未接入个人日历");
    });
    it("merges external agenda items when the external provider succeeds", async () => {
        mockedGetAgendaProviderConfig.mockReturnValue({ mode: "external-api", apiUrl: "https://agenda.example.test", timeoutMs: 5000 });
        mockedGetAgendaProvider.mockReturnValue({
            listTodayAgenda: vi.fn().mockResolvedValue({
                items: [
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
                userContext: {
                    displayName: "Yanyi",
                    timezone: "Asia/Shanghai",
                },
            }),
        });
        mockedListLifecycleAggregates.mockReturnValue([]);
        const snapshot = await getTodayAgenda();
        expect(snapshot.externalItems).toHaveLength(1);
        expect(snapshot.userContext?.displayName).toBe("Yanyi");
        expect(snapshot.externalSourceHealthy).toBe(true);
    });
    it("falls back to local items when the external provider fails", async () => {
        mockedGetAgendaProviderConfig.mockReturnValue({ mode: "external-api", apiUrl: "https://agenda.example.test", timeoutMs: 5000 });
        mockedGetAgendaProvider.mockReturnValue({
            listTodayAgenda: vi.fn().mockResolvedValue({
                items: [],
                errorMessage: "HTTP 500 from https://agenda.example.test",
            }),
        });
        mockedListLifecycleAggregates.mockReturnValue([
            requestLifecycleAggregateSchema.parse({
                requestId: baseIntent.request.requestId,
                intent: baseIntent,
                lifecycleState: "in_trip",
                plans: [activePlan],
                selectedPlanId: activePlan.planId,
                confirmedPlanId: activePlan.planId,
                confirmedAt: new Date().toISOString(),
                securedReservationRefs: [],
                tripEvents: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            }),
        ]);
        const snapshot = await getTodayAgenda();
        expect(snapshot.localItems).toHaveLength(1);
        expect(snapshot.externalItems).toHaveLength(0);
        expect(snapshot.notes.some((line) => line.includes("外部日程源暂时不可用"))).toBe(true);
    });
    it("returns an honest empty state when both local and external agenda are empty", async () => {
        mockedGetAgendaProviderConfig.mockReturnValue({ mode: "local-only", timeoutMs: 5000 });
        mockedGetAgendaProvider.mockReturnValue({
            listTodayAgenda: vi.fn().mockResolvedValue({ items: [] }),
        });
        mockedListLifecycleAggregates.mockReturnValue([]);
        const snapshot = await getTodayAgenda();
        expect(snapshot.localItems).toHaveLength(0);
        expect(snapshot.externalItems).toHaveLength(0);
        expect(snapshot.notes[0]).toContain("暂未查到今天的安排");
    });
    it("exposes busy windows for parse-time resolution", async () => {
        mockedGetAgendaProviderConfig.mockReturnValue({ mode: "external-api", apiUrl: "https://agenda.example.test", timeoutMs: 5000 });
        mockedGetAgendaProvider.mockReturnValue({
            listTodayAgenda: vi.fn().mockResolvedValue({
                items: [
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
                userContext: {
                    timezone: "Asia/Shanghai",
                },
            }),
        });
        mockedListLifecycleAggregates.mockReturnValue([
            requestLifecycleAggregateSchema.parse({
                requestId: baseIntent.request.requestId,
                intent: baseIntent,
                lifecycleState: "ready_to_go",
                plans: [activePlan],
                selectedPlanId: activePlan.planId,
                confirmedPlanId: activePlan.planId,
                confirmedAt: new Date().toISOString(),
                securedReservationRefs: [],
                tripEvents: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            }),
        ]);
        const context = await getAgendaPlanningContext();
        expect(context.timezone).toBe("Asia/Shanghai");
        expect(context.hasReliableAgendaSource).toBe(true);
        expect(context.busyWindows).toEqual(expect.arrayContaining([
            expect.objectContaining({ title: "团队例会", startTimeLabel: "10:00", endTimeLabel: "10:30" }),
            expect.objectContaining({ title: "陶艺 + 晚餐", startTimeLabel: "15:00", endTimeLabel: "18:30" }),
        ]));
    });
});
