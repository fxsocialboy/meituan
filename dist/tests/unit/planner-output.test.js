import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
import { callLlm } from "../../src/agent/llm-client.js";
import { generatePlans, resolvePrimaryAnchorPreferences } from "../../src/agent/planner.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
const mockedCallLlm = vi.mocked(callLlm);
const coupleIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-couple",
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
    keywords: ["约会", "纪念日"],
    optionalAddOns: ["flowers"],
    needsReview: false,
});
const friendsIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-friends-short",
        rawText: "下午和朋友4个人出去玩，别排太久，离家近一点",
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
        preferredStartTime: "14:30",
        durationHours: 4,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "flexible",
        celebrationType: "none",
        mobilityNeeds: [],
        queueTolerance: "low",
        status: "received",
    },
    outingMode: "friends",
    groupProfile: {
        groupType: "friends",
        adults: 4,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: ["short outing"],
    },
    keywords: ["朋友", "4个人"],
    optionalAddOns: [],
    needsReview: false,
});
const bbqIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-bbq-night",
        rawText: "今晚七点到九点，和朋友在附近散步再吃烧烤夜宵",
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
        preferredStartTime: "19:00",
        durationHours: 2,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "flexible",
        celebrationType: "none",
        mobilityNeeds: [],
        mealCategories: ["bbq"],
        activityCategories: ["walk"],
        planStructurePreference: "activity_then_meal",
        hardConstraints: [],
        softPreferences: [],
        status: "received",
    },
    outingMode: "friends",
    groupProfile: {
        groupType: "friends",
        adults: 4,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: ["night outing"],
    },
    keywords: ["烧烤", "夜宵", "散步"],
    optionalAddOns: [],
    needsReview: false,
});
const longWindowFlexibleActivityIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-flexible-long-window",
        rawText: "下午和朋友逛展再吃饭，时间比较充足",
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
        durationHours: 6,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "indoor",
        celebrationType: "none",
        mobilityNeeds: [],
        activityCategories: ["museum"],
        status: "received",
    },
    outingMode: "friends",
    groupProfile: {
        groupType: "friends",
        adults: 4,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: ["long hangout"],
    },
    keywords: ["展览", "朋友"],
    optionalAddOns: [],
    needsReview: false,
});
const longWindowMovieRichIntent = parsedIntentSchema.parse({
    request: {
        requestId: "req-movie-rich-window",
        rawText: "下午和女朋友看电影吃饭，行程丰富一点",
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
        preferredStartTime: "13:00",
        durationHours: 5,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "indoor",
        celebrationType: "none",
        mobilityNeeds: [],
        activityCategories: ["movie"],
        softPreferences: ["行程丰富一点"],
        status: "received",
    },
    outingMode: "couple",
    groupProfile: {
        groupType: "couple",
        adults: 2,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: ["date night"],
    },
    keywords: ["看电影", "丰富一点"],
    optionalAddOns: [],
    needsReview: false,
});
describe("generatePlans enriched output", () => {
    it("blocks planning when the request still needs clarification", async () => {
        await expect(generatePlans(parsedIntentSchema.parse({
            request: {
                requestId: "req-needs-review",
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
        }))).rejects.toThrow("你这次和谁去、几个人，主要想吃饭还是玩乐？");
    });
    it("rejects nearby planning when resolved location is missing", async () => {
        await expect(generatePlans(parsedIntentSchema.parse({
            request: {
                requestId: "req-missing-location",
                rawText: "今天下午和对象约会",
                scenarioHint: "couple",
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
                dietaryNotes: ["dieting-friendly"],
                socialNotes: ["date night"],
            },
            keywords: ["约会"],
            optionalAddOns: ["flowers"],
            needsReview: false,
        }))).rejects.toThrow("A resolved location is required before generating nearby plans.");
    });
    it("adds transit-aware timing, readiness details, and default add-on step", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "陶艺 + 晚餐",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_couple_art_cafe",
                                startTime: "15:00",
                                endTime: "16:40",
                                notes: ["indoor date"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_couple_bistro",
                                startTime: "17:00",
                                endTime: "18:30",
                                notes: ["quiet table"],
                            },
                        ],
                        notes: ["primary"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "陶艺 + 晚餐", steps: [{ stepType: "activity", targetId: "activity_couple_art_cafe", startTime: "15:00", endTime: "16:40", notes: ["indoor date"] }, { stepType: "meal", targetId: "restaurant_couple_bistro", startTime: "17:00", endTime: "18:30", notes: ["quiet table"] }], notes: ["primary"] }] }), citations: null }],
        });
        const plans = await generatePlans(coupleIntent);
        expect(plans).toHaveLength(1);
        expect(plans[0].rationale).toContain("couple outing");
        expect(plans[0].rationale).toContain("indoor preference");
        expect(plans[0].rationale).toContain("suggested add-ons");
        expect(plans[0].fitSummary.some((line) => line.includes("距离北京市海淀区约") || line.includes("活动和用餐之间转场约"))).toBe(true);
        expect(plans[0].fitSummary.some((line) => line.includes("date atmosphere") || line.includes("date-night"))).toBe(true);
        expect(plans[0].recommendedAddOns).toEqual(expect.arrayContaining(["flowers", "gift"]));
        expect(plans[0].executionPreview).toContain("prepare add-ons: flowers, gift");
        expect(plans[0].executionPreview).toContain("send share message after confirmation");
        expect(plans[0].executionPreview.some((line) => line.includes("transfer to dinner"))).toBe(true);
        expect(plans[0].executionReminders[0]).toContain("15:00 前 30 分钟完成确认");
        expect(plans[0].executionReminders).toContain("活动侧存在预约压力，建议确认后立即锁定名额。");
        expect(plans[0].executionReminders).toContain("本方案按室内节奏设计，临时改户外可能影响整体体验。");
        expect(plans[0].executionReminders).toContain("如需仪式感，建议优先准备 flowers、gift。");
        expect(plans[0].operationalRiskLevel).toBeDefined();
        expect(plans[0].readyToGoChecklist.length).toBeGreaterThan(0);
        expect(plans[0].executionPolicySummary.length).toBeGreaterThan(0);
        expect(plans[0].fallbackStrategySummary.length).toBeGreaterThan(0);
        expect(plans[0].steps.some((step) => step.stepType === "transit")).toBe(true);
        expect(plans[0].steps.some((step) => step.stepType === "add_on")).toBe(false);
    });
    it("prefers the lower-risk fallback plan for short friend outings with low queue tolerance", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "烧烤 + 展览",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_friends_gallery",
                                startTime: "14:30",
                                endTime: "16:10",
                                notes: ["artsy stop"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_friends_bbq",
                                startTime: "16:30",
                                endTime: "18:00",
                                notes: ["popular dinner"],
                            },
                        ],
                        notes: ["high queue risk"],
                    },
                    {
                        title: "展览 + 小馆子",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_friends_gallery",
                                startTime: "14:30",
                                endTime: "16:10",
                                notes: ["artsy stop"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_friends_bistro",
                                startTime: "16:30",
                                endTime: "18:00",
                                notes: ["fallback dinner"],
                            },
                        ],
                        notes: ["lower queue risk"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "烧烤 + 展览", steps: [{ stepType: "activity", targetId: "activity_friends_gallery", startTime: "14:30", endTime: "16:10", notes: ["artsy stop"] }, { stepType: "meal", targetId: "restaurant_friends_bbq", startTime: "16:30", endTime: "18:00", notes: ["popular dinner"] }], notes: ["high queue risk"] }, { title: "展览 + 小馆子", steps: [{ stepType: "activity", targetId: "activity_friends_gallery", startTime: "14:30", endTime: "16:10", notes: ["artsy stop"] }, { stepType: "meal", targetId: "restaurant_friends_bistro", startTime: "16:30", endTime: "18:00", notes: ["fallback dinner"] }], notes: ["lower queue risk"] }] }), citations: null }],
        });
        const plans = await generatePlans(friendsIntent);
        expect(plans).toHaveLength(2);
        expect(plans[0].steps.find((step) => step.stepType === "meal")?.targetId).toBe("restaurant_friends_bistro");
        expect(plans[0].suitabilityScore).toBeGreaterThan(plans[1].suitabilityScore);
        expect(plans[1].steps.find((step) => step.stepType === "meal")?.targetId).toBe("restaurant_friends_bbq");
        expect(plans[1].fallbackStrategySummary.some((line) => line.includes("switch the meal step"))).toBe(true);
    });
    it("shortens coffee-like meals and keeps bbq requests on substantive meal venues", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "散步 + 烧烤",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_friends_citywalk",
                                startTime: "19:00",
                                endTime: "20:00",
                                notes: ["walk first"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_friends_bbq",
                                startTime: "20:10",
                                endTime: "21:40",
                                notes: ["bbq supper"],
                            },
                        ],
                        notes: ["primary"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "散步 + 烧烤", steps: [{ stepType: "activity", targetId: "activity_friends_citywalk", startTime: "19:00", endTime: "20:00", notes: ["walk first"] }, { stepType: "meal", targetId: "restaurant_friends_bbq", startTime: "20:10", endTime: "21:40", notes: ["bbq supper"] }], notes: ["primary"] }] }), citations: null }],
        });
        const plans = await generatePlans(bbqIntent);
        const mealStep = plans[0].steps.find((step) => step.stepType === "meal");
        expect(mealStep?.targetId).toBe("restaurant_friends_bbq");
        expect(mealStep?.durationMinutes).toBeGreaterThanOrEqual(90);
        expect(plans[0].recommendedAddOns).toEqual([]);
    });
    it("keeps movie activities near fixed screening duration even in wider windows", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "电影 + 晚饭",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_couple_movie_cinema",
                                startTime: "15:00",
                                endTime: "16:30",
                                notes: ["movie first"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_couple_bistro",
                                startTime: "17:00",
                                endTime: "18:30",
                                notes: ["dinner"],
                            },
                        ],
                        notes: ["primary"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "电影 + 晚饭", steps: [{ stepType: "activity", targetId: "activity_couple_cinema", startTime: "15:00", endTime: "16:30", notes: ["movie first"] }, { stepType: "meal", targetId: "restaurant_couple_bistro", startTime: "17:00", endTime: "18:30", notes: ["dinner"] }], notes: ["primary"] }] }), citations: null }],
        });
        const plans = await generatePlans(coupleIntent);
        const activityStep = plans[0].steps.find((step) => step.stepType === "activity");
        expect(activityStep?.targetId).toBe("activity_couple_movie_cinema");
        expect(activityStep?.durationMinutes).toBe(120);
    });
    it("stretches flexible visit-style activities within a long outing window", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "展览 + 聚餐",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_friends_gallery",
                                startTime: "14:00",
                                endTime: "16:00",
                                notes: ["gallery first"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_friends_bistro",
                                startTime: "16:30",
                                endTime: "18:00",
                                notes: ["dinner after gallery"],
                            },
                        ],
                        notes: ["primary"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "展览 + 聚餐", steps: [{ stepType: "activity", targetId: "activity_friends_gallery", startTime: "14:00", endTime: "16:00", notes: ["gallery first"] }, { stepType: "meal", targetId: "restaurant_friends_bistro", startTime: "16:30", endTime: "18:00", notes: ["dinner after gallery"] }], notes: ["primary"] }] }), citations: null }],
        });
        const plans = await generatePlans(longWindowFlexibleActivityIntent);
        const activityStep = plans[0].steps.find((step) => step.stepType === "activity");
        expect(activityStep?.targetId).toBe("activity_friends_gallery");
        expect(activityStep?.durationMinutes).toBe(180);
    });
    it("keeps richer movie outings on a stable movie-plus-meal base mainline in phase one", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "电影约会",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_couple_movie_cinema",
                                startTime: "13:00",
                                endTime: "15:00",
                                notes: ["movie first"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_couple_bistro",
                                startTime: "16:00",
                                endTime: "17:30",
                                notes: ["dinner"],
                            },
                        ],
                        notes: ["primary"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "电影约会", steps: [{ stepType: "activity", targetId: "activity_couple_movie_cinema", startTime: "13:00", endTime: "15:00", notes: ["movie first"] }, { stepType: "meal", targetId: "restaurant_couple_bistro", startTime: "16:00", endTime: "17:30", notes: ["dinner"] }], notes: ["primary"] }] }), citations: null }],
        });
        const plans = await generatePlans(longWindowMovieRichIntent);
        const activitySteps = plans[0].steps.filter((step) => step.stepType === "activity");
        expect(activitySteps).toHaveLength(1);
        expect(activitySteps[0]?.targetId).toBe("activity_couple_movie_cinema");
        expect(activitySteps[0]?.durationMinutes).toBe(120);
        expect(plans[0].notes.some((note) => note.includes("stable mainline preferred"))).toBe(false);
    });
    it("falls back to a base mainline when the planner output misses the explicit primary activity", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                plans: [
                    {
                        title: "偏离主活动的方案",
                        steps: [
                            {
                                stepType: "activity",
                                targetId: "activity_couple_art_cafe",
                                startTime: "13:00",
                                endTime: "14:30",
                                notes: ["not the requested anchor"],
                            },
                            {
                                stepType: "meal",
                                targetId: "restaurant_couple_bistro",
                                startTime: "15:00",
                                endTime: "16:20",
                                notes: ["dinner"],
                            },
                        ],
                        notes: ["should be replaced by base fallback"],
                    },
                ],
            }),
            stopReason: "end_turn",
            content: [{ type: "text", text: JSON.stringify({ plans: [{ title: "偏离主活动的方案", steps: [{ stepType: "activity", targetId: "activity_couple_art_cafe", startTime: "13:00", endTime: "14:30", notes: ["not the requested anchor"] }, { stepType: "meal", targetId: "restaurant_couple_bistro", startTime: "15:00", endTime: "16:20", notes: ["dinner"] }], notes: ["should be replaced by base fallback"] }] }), citations: null }],
        });
        const plans = await generatePlans(longWindowMovieRichIntent);
        expect(plans).toHaveLength(1);
        expect(plans[0].steps.find((step) => step.stepType === "activity")?.targetId).toBe("activity_couple_movie_cinema");
        expect(plans[0].notes.some((note) => note.includes("local base mainline") || note.includes("planner base fallback"))).toBe(true);
    });
    it("can synthesize a movie-plus-meal base plan locally without relying on llm drafts", async () => {
        mockedCallLlm.mockReset();
        const plans = await generatePlans(longWindowMovieRichIntent);
        expect(mockedCallLlm).not.toHaveBeenCalled();
        expect(plans.length).toBeGreaterThan(0);
        expect(plans[0].steps.find((step) => step.stepType === "activity")?.targetId).toBe("activity_couple_movie_cinema");
        expect(plans[0].steps[0]?.startTime).toBe("13:00");
        expect(plans[0].steps.some((step) => step.stepType === "add_on")).toBe(false);
    });
    it("keeps movie as the primary anchor even when the request text contains plaza-style location words", () => {
        const intent = parsedIntentSchema.parse({
            ...longWindowMovieRichIntent,
            request: {
                ...longWindowMovieRichIntent.request,
                rawText: "今天下午我想和女朋友去人民广场看电影和吃饭",
                activityCategories: [],
            },
            keywords: ["人民广场", "看电影"],
        });
        expect(resolvePrimaryAnchorPreferences(intent)).toEqual(["movie"]);
    });
    it("keeps ktv as the primary anchor even when the location text itself contains plaza words", () => {
        const intent = parsedIntentSchema.parse({
            ...friendsIntent,
            request: {
                ...friendsIntent.request,
                rawText: "今天下午我想和朋友去吴泾宝龙广场先去KTV再吃饭",
                activityCategories: [],
            },
            keywords: ["吴泾宝龙广场", "KTV"],
        });
        expect(resolvePrimaryAnchorPreferences(intent)).toEqual(["ktv"]);
    });
});
