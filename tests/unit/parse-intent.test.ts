import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/agent/llm-client.js", () => ({
  callLlm: vi.fn(),
}));

vi.mock("../../src/providers/index.js", () => ({
  getOutingProvider: vi.fn(() => ({
    resolveLocation: vi.fn(async ({ queryText }: { queryText: string }) => {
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
const storeSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const storePath = resolve(process.cwd(), ".claude", "tmp", `outing-plan-store${storeSuffix}.json`);

beforeEach(() => {
  if (existsSync(storePath)) {
    rmSync(storePath, { force: true });
  }
});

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
    expect(intent.clarification?.missingFields).toEqual(["preferences"]);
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
  it("infers duration from a time range in clarification follow-up text", async () => {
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

    const intent = await parseIntent("晚上七点到九点，想散步和吃烧烤\n补充上下文：晚上七点开始，玩到九点");

    expect(intent.needsReview).toBe(false);
    expect(intent.request.preferredStartTime).toBe("19:00");
    expect(intent.request.durationHours).toBe(2);
  });

  it("falls back to rule-based normalized time when llm returns vague time text", async () => {
    mockedCallLlm.mockReset();
    mockedGetAgendaPlanningContext.mockReset();
    mockedGetAgendaPlanningContext.mockResolvedValue({
      timezone: undefined,
      busyWindows: [],
      hasReliableAgendaSource: false,
    });
    mockedCallLlm.mockResolvedValueOnce({
      text: JSON.stringify({
        scenarioHint: "family",
        outingMode: "family",
        groupType: "family",
        adults: 2,
        children: 1,
        childAges: [5],
        dietaryNotes: [],
        socialNotes: ["先玩再吃"],
        locationText: "上海交通大学闵行校区附近",
        budgetLevel: "medium",
        weatherPreference: "flexible",
        celebrationType: "none",
        mobilityNeeds: [],
        preferredStartTime: "今天下午",
        durationHours: 4,
        maxDistanceKm: 5,
        keywords: ["今天下午", "清淡一点"],
        optionalAddOns: [],
        needsReview: false,
        clarificationQuestion: "",
        clarificationMissingFields: [],
      }),
      stopReason: "end_turn",
      content: [],
    });

    const intent = await parseIntent("今天下午想和老婆孩子在上海交通大学闵行校区附近玩4小时，孩子5岁，先玩再吃，吃得清淡一点");

    expect(intent.needsReview).toBe(false);
    expect(intent.request.preferredStartTime).toBe("14:00");
    expect(intent.request.durationHours).toBe(4);
    expect(intent.request.locationText).toBe("上海交通大学闵行校区附近");
    expect(intent.groupProfile.childAges).toEqual([5]);
  });

  it("prefers explicit time range from raw text when llm still marks duration missing", async () => {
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
    mockedCallLlm.mockReset();
    mockedGetAgendaPlanningContext.mockReset();
    mockedGetAgendaPlanningContext.mockResolvedValue({
      timezone: undefined,
      busyWindows: [],
      hasReliableAgendaSource: false,
    });
    mockedCallLlm.mockRejectedValueOnce(new Error("401 quota exceeded"));

    const intent = await parseIntent("Tonight at 7pm for 2 hours, couple outing near Shanghai Jiao Tong University Minhang campus, walk first then dinner, budget medium");

    expect(intent.needsReview).toBe(false);
    expect(intent.outingMode).toBe("couple");
    expect(intent.request.preferredStartTime).toBe("19:00");
    expect(intent.request.durationHours).toBe(2);
    expect(intent.request.locationText).toBe("Shanghai Jiao Tong University Minhang campus");
  });

  it("captures generalized structured preferences without hardcoding a single example venue", async () => {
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
        dietaryNotes: [],
        socialNotes: [],
        locationText: "上海交通大学闵行校区",
        budgetLevel: "medium",
        weatherPreference: "flexible",
        celebrationType: "none",
        mobilityNeeds: [],
        mealCategories: ["bbq"],
        activityCategories: ["walk"],
        planStructurePreference: "activity_then_meal",
        preferredStartTime: "19:00",
        durationHours: 2,
        maxDistanceKm: 5,
        keywords: ["散步", "烧烤"],
        optionalAddOns: [],
        hardConstraints: ["meal_category:bbq"],
        softPreferences: ["prefer:indoor"],
        needsReview: false,
        clarificationQuestion: "",
        clarificationMissingFields: [],
      }),
      stopReason: "end_turn",
      content: [],
    });

    const intent = await parseIntent("晚上七点到九点，想散步和吃烧烤，先玩再吃，室内一点");

    expect(intent.request.mealCategories).toContain("bbq");
    expect(intent.request.activityCategories).toContain("walk");
    expect(intent.request.planStructurePreference).toBe("activity_then_meal");
    expect(intent.request.hardConstraints).toContain("meal_category:bbq");
    expect(intent.request.softPreferences).toContain("prefer:indoor");
  });

  it("falls back to rule-based parsing for natural Chinese requests with explicit time range and location", async () => {
    mockedCallLlm.mockReset();
    mockedGetAgendaPlanningContext.mockReset();
    mockedGetAgendaPlanningContext.mockResolvedValue({
      timezone: undefined,
      busyWindows: [],
      hasReliableAgendaSource: false,
    });
    mockedCallLlm.mockResolvedValueOnce({
      text: "{invalid json",
      stopReason: "end_turn",
      content: [],
    });

    const intent = await parseIntent("今晚七点到九点，和女朋友在上海交通大学闵行校区附近散步，吃烧烤");

    expect(intent.outingMode).toBe("couple");
    expect(intent.request.locationText).toContain("上海交通大学闵行校区");
    expect(intent.request.preferredStartTime).toBe("19:00");
    expect(intent.request.durationHours).toBe(2);
    expect(intent.request.mealCategories).toContain("bbq");
  });

  it("falls back to rule-based parsing for english near-location requests", async () => {
    mockedCallLlm.mockReset();
    mockedGetAgendaPlanningContext.mockReset();
    mockedGetAgendaPlanningContext.mockResolvedValue({
      timezone: undefined,
      busyWindows: [],
      hasReliableAgendaSource: false,
    });
    mockedCallLlm.mockResolvedValueOnce({
      text: "{invalid json",
      stopReason: "end_turn",
      content: [],
    });

    const intent = await parseIntent(
      "Tonight at 7pm for 2 hours, couple outing near Shanghai Jiao Tong University Minhang campus, walk first then dinner",
    );

    expect(intent.request.locationText).toContain("Shanghai Jiao Tong University Minhang campus");
    expect(intent.request.preferredStartTime).toBe("19:00");
    expect(intent.request.durationHours).toBe(2);
  });
});
