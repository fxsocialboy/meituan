import { describe, expect, it } from "vitest";
import { routeConversationIntent } from "../../src/agent/conversation-intent-router.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
function makeIntent() {
    return parsedIntentSchema.parse({
        request: {
            requestId: "req-router",
            rawText: "今天下午想和老婆孩子在海淀附近玩 4 小时",
            scenarioHint: "family",
            locationText: "海淀",
            preferredStartTime: "14:00",
            durationHours: 4,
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
        keywords: ["亲子"],
        optionalAddOns: [],
        needsReview: false,
    });
}
describe("routeConversationIntent", () => {
    it("treats restaurant changes as plan revision", () => {
        const result = routeConversationIntent("不要这个餐厅，换清淡一点的", makeIntent(), "今天下午想和老婆孩子在海淀附近玩 4 小时");
        expect(result.kind).toBe("plan_revision");
        if (result.kind === "plan_revision") {
            expect(result.mergedRequest).toContain("修改要求");
            expect(result.revisionSummary).toContain("用餐偏好");
        }
    });
    it("treats explicit restart as new request", () => {
        const result = routeConversationIntent("重新来一个明天下午和朋友在朝阳玩的", makeIntent(), "今天下午想和老婆孩子在海淀附近玩 4 小时");
        expect(result.kind).toBe("new_request");
    });
    it("treats a fresh full request as new request even if a previous plan exists", () => {
        const result = routeConversationIntent("今天下午想和老婆孩子在北京海淀附近玩4到5小时，先玩再吃饭，室内一点，孩子5岁", makeIntent(), "今天下午想和老婆孩子在海淀附近玩 4 小时");
        expect(result.kind).toBe("new_request");
    });
});
