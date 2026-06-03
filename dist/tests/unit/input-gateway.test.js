import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/tools/parse-intent.js", () => ({
    parseIntent: vi.fn(),
}));
import { analyzePlanningInput } from "../../src/agent/input-gateway.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { parseIntent } from "../../src/tools/parse-intent.js";
const mockedParseIntent = vi.mocked(parseIntent);
function makeIntent() {
    return parsedIntentSchema.parse({
        request: {
            requestId: "req-1",
            rawText: "今天下午想和老婆孩子在北京海淀附近玩 4 到 5 小时，先玩再吃饭，室内一点",
            scenarioHint: "family",
            locationText: "北京海淀",
            preferredStartTime: "14:00",
            durationHours: 5,
            maxDistanceKm: 5,
            budgetLevel: "medium",
            weatherPreference: "indoor",
            celebrationType: "none",
            mobilityNeeds: [],
            mealCategories: ["unspecified"],
            activityCategories: ["unspecified"],
            planStructurePreference: "either",
            hardConstraints: [],
            softPreferences: [],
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
        keywords: ["亲子"],
        optionalAddOns: [],
        needsReview: false,
    });
}
describe("analyzePlanningInput", () => {
    it("returns ready for a valid outing request", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockResolvedValueOnce(makeIntent());
        const result = await analyzePlanningInput("今天下午想和老婆孩子在北京海淀附近玩 4 到 5 小时，先玩再吃饭，室内一点");
        expect(result.status).toBe("ready");
        if (result.status === "ready") {
            expect(result.intent.outingMode).toBe("family");
        }
    });
    it("returns clarification when parseIntent asks for more information", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockResolvedValueOnce(parsedIntentSchema.parse({
            ...makeIntent(),
            needsReview: true,
            clarification: {
                question: "你想在哪附近，以及这次是谁一起去、几个人？",
                missingFields: ["location", "group_size"],
            },
        }));
        const result = await analyzePlanningInput("今天下午想出去玩一下");
        expect(result.status).toBe("needs_clarification");
        if (result.status === "needs_clarification") {
            expect(result.question).toContain("在哪附近");
            expect(result.missingFields).toContain("location");
        }
    });
    it("downgrades parse failure into a clarification instead of throwing", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockRejectedValueOnce(new Error("Could not parse request"));
        const result = await analyzePlanningInput("今天下午想和老婆孩子在阜新市海州区附近玩4到5小时，先玩再吃饭，室内，孩子5岁");
        expect(result.status).toBe("needs_clarification");
        if (result.status === "needs_clarification") {
            expect(result.reason).toBe("parse_failure");
            expect(result.question.length).toBeGreaterThan(0);
        }
    });
    it("rejects out-of-scope requests before planning", async () => {
        mockedParseIntent.mockReset();
        const result = await analyzePlanningInput("请帮我写一个快速排序并解释时间复杂度");
        expect(result.status).toBe("out_of_scope");
        if (result.status === "out_of_scope") {
            expect(result.message).toContain("出游规划");
            expect(result.suggestions.length).toBeGreaterThan(0);
        }
        expect(mockedParseIntent).not.toHaveBeenCalled();
    });
    it("supports English outing requests", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockResolvedValueOnce(makeIntent());
        const result = await analyzePlanningInput("This afternoon we want a 4 hour indoor family outing near Haidian with dinner after the activity.");
        expect(result.status).toBe("ready");
    });
    it("keeps natural personalized requests in scope and asks only for truly missing time details", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockRejectedValueOnce(new Error("Could not parse request"));
        const result = await analyzePlanningInput("今晚七点到九点，和女朋友在上海交通大学闵行校区附近散步，吃得爽一点，别太贵");
        expect(result.status).toBe("needs_clarification");
        if (result.status === "needs_clarification") {
            expect(result.reason).toBe("parse_failure");
            expect(result.missingFields).not.toContain("location");
            expect(result.missingFields).not.toContain("outing_mode");
        }
    });
    it("keeps english near-location requests in scope instead of treating them as ambiguous", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockRejectedValueOnce(new Error("Could not parse request"));
        const result = await analyzePlanningInput("Tonight at 7pm for 2 hours, couple outing near Shanghai Jiao Tong University Minhang campus, walk first then dinner");
        expect(result.status).toBe("needs_clarification");
        if (result.status === "needs_clarification") {
            expect(result.reason).toBe("parse_failure");
            expect(result.missingFields).not.toContain("location");
        }
    });
    it("returns ready when parseIntent normalizes vague time text into a complete intent", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockResolvedValueOnce(parsedIntentSchema.parse({
            ...makeIntent(),
            request: {
                ...makeIntent().request,
                rawText: "今天下午想和老婆孩子在上海交通大学闵行校区附近玩4小时，孩子5岁，先玩再吃，吃得清淡一点",
                locationText: "上海交通大学闵行校区附近",
                preferredStartTime: "14:00",
                durationHours: 4,
            },
            groupProfile: {
                ...makeIntent().groupProfile,
                childAges: [5],
            },
        }));
        const result = await analyzePlanningInput("今天下午想和老婆孩子在上海交通大学闵行校区附近玩4小时，孩子5岁，先玩再吃，吃得清淡一点");
        expect(result.status).toBe("ready");
        if (result.status === "ready") {
            expect(result.intent.request.preferredStartTime).toBe("14:00");
            expect(result.intent.request.durationHours).toBe(4);
        }
    });
    it("does not ask for duration again when a parsed intent already resolved a chinese time range", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockResolvedValueOnce(parsedIntentSchema.parse({
            ...makeIntent(),
            request: {
                ...makeIntent().request,
                rawText: "今晚七点到九点，和女朋友在上海交通大学闵行校区附近散步，吃得爽一点，别太贵",
                scenarioHint: "couple",
                locationText: "上海交通大学闵行校区附近",
                preferredStartTime: "19:00",
                durationHours: 2,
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
            needsReview: false,
        }));
        const result = await analyzePlanningInput("今晚七点到九点，和女朋友在上海交通大学闵行校区附近散步，吃得爽一点，别太贵");
        expect(result.status).toBe("ready");
    });
    it("downgrades a supposedly ready intent when location is still missing", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockResolvedValueOnce(parsedIntentSchema.parse({
            ...makeIntent(),
            request: {
                ...makeIntent().request,
                rawText: "今天和朋友下午两点开始玩到晚上七点，预算偏低",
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
            clarification: undefined,
        }));
        const result = await analyzePlanningInput("今天和朋友下午两点开始玩到晚上七点，预算偏低");
        expect(result.status).toBe("needs_clarification");
        if (result.status === "needs_clarification") {
            expect(result.missingFields).toContain("location");
        }
    });
    it("uses a single-field location clarification when only location is missing after parse failure", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockRejectedValueOnce(new Error("Could not parse request"));
        const result = await analyzePlanningInput("今天下午和两个朋友出去玩，下午两点开始，玩4小时，想吃烧烤");
        expect(result.status).toBe("needs_clarification");
        if (result.status === "needs_clarification") {
            expect(result.missingFields).toEqual(["location"]);
            expect(result.question).toContain("比如");
        }
    });
    it("uses a single-field outing-mode clarification with examples", async () => {
        mockedParseIntent.mockReset();
        mockedParseIntent.mockResolvedValueOnce(parsedIntentSchema.parse({
            ...makeIntent(),
            request: {
                ...makeIntent().request,
                rawText: "今天下午两点到六点，在上海南京东路附近，2个人，想吃烧烤",
                locationText: "上海南京东路",
                preferredStartTime: "14:00",
                durationHours: 4,
            },
            outingMode: "friends",
            groupProfile: {
                groupType: "mixed_group",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
            },
            needsReview: false,
            clarification: undefined,
        }));
        const result = await analyzePlanningInput("今天下午两点到六点，在上海南京东路附近，2个人，想吃烧烤");
        expect(result.status).toBe("needs_clarification");
        if (result.status === "needs_clarification") {
            expect(result.missingFields).toContain("outing_mode");
            expect(result.question).toContain("朋友");
        }
    });
});
