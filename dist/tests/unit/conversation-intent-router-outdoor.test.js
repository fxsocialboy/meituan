import { describe, expect, it } from "vitest";
import { routeConversationIntent } from "../../src/agent/conversation-intent-router.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
function makeIntent() {
    return parsedIntentSchema.parse({
        request: {
            requestId: "req-router-outdoor",
            rawText: "明天下午两点到七点想和女朋友去上海市人民广场玩，看电影和吃饭",
            scenarioHint: "couple",
            locationText: "上海市人民广场",
            preferredStartTime: "14:00",
            durationHours: 5,
            maxDistanceKm: 5,
            budgetLevel: "medium",
            weatherPreference: "flexible",
            celebrationType: "none",
            mobilityNeeds: [],
            mealCategories: ["unspecified"],
            activityCategories: ["movie"],
            planStructurePreference: "either",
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
        keywords: ["电影", "吃饭"],
        optionalAddOns: [],
        needsReview: false,
    });
}
describe("routeConversationIntent outdoor follow-up", () => {
    it("treats outdoor activity preference as a plan revision and inherits context", () => {
        const result = routeConversationIntent("我想选户外活动", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("plan_revision");
        if (result.kind === "plan_revision") {
            expect(result.mergedRequest).toContain("location:");
            expect(result.mergedRequest).toContain("group:");
            expect(result.mergedRequest).toContain("start_time:");
            expect(result.mergedRequest).toContain("duration:");
            expect(result.revisionSummary.length).toBeGreaterThan(0);
        }
    });
});
