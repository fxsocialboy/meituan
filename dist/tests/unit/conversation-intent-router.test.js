import { describe, expect, it } from "vitest";
import { routeConversationIntent } from "../../src/agent/conversation-intent-router.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
function makeIntent() {
    return parsedIntentSchema.parse({
        request: {
            requestId: "req-router",
            rawText: "今天下午想和朋友在阜新市解放广场附近玩4小时，下午两点开始，四个人，预算中等，想去ktv再吃烧烤",
            scenarioHint: "friends",
            locationText: "阜新市解放广场附近",
            preferredStartTime: "14:00",
            durationHours: 4,
            maxDistanceKm: 5,
            budgetLevel: "medium",
            weatherPreference: "flexible",
            celebrationType: "none",
            mobilityNeeds: [],
            mealCategories: ["bbq"],
            activityCategories: ["arcade"],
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
            socialNotes: [],
        },
        keywords: ["ktv", "烧烤"],
        optionalAddOns: [],
        needsReview: false,
    });
}
describe("routeConversationIntent", () => {
    it("treats restaurant changes as plan revision", () => {
        const result = routeConversationIntent("不要这个餐厅，换清淡一点的", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("plan_revision");
        if (result.kind === "plan_revision") {
            expect(result.mergedRequest).toContain("修改要求：不要这个餐厅，换清淡一点的");
            expect(result.mergedRequest).toContain("location: 阜新市解放广场附近");
            expect(result.revisionSummary).toContain("用餐偏好");
        }
    });
    it("inherits time and group fields when only the location changes", () => {
        const result = routeConversationIntent("我改主意了，现在想去阜新市万达广场附近逛街和吃饭", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("plan_revision");
        if (result.kind === "plan_revision") {
            expect(result.mergedRequest).toContain("location: 阜新市万达广场");
            expect(result.mergedRequest).toContain("group: 和朋友一起，4个人");
            expect(result.mergedRequest).toContain("start_time: 14:00开始");
            expect(result.mergedRequest).toContain("duration: 4小时");
            expect(result.mergedRequest).not.toContain("location: 阜新市解放广场附近");
        }
    });
    it("inherits referenced fields when the user says time and group stay the same", () => {
        const result = routeConversationIntent("我改主意了，现在想去阜新市万达广场附近逛街和吃饭，时间、人数和之前一样", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("plan_revision");
        if (result.kind === "plan_revision") {
            expect(result.mergedRequest).toContain("location: 阜新市万达广场");
            expect(result.mergedRequest).toContain("group: 和朋友一起，4个人");
            expect(result.mergedRequest).toContain("start_time: 14:00开始");
            expect(result.mergedRequest).toContain("duration: 4小时");
        }
    });
    it("treats weak preference-only follow-up as plan revision", () => {
        const result = routeConversationIntent("我想去ktv和吃烧烤", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("plan_revision");
        if (result.kind === "plan_revision") {
            expect(result.mergedRequest).toContain("修改要求：我想去ktv和吃烧烤");
            expect(result.mergedRequest).toContain("location: 阜新市解放广场附近");
            expect(result.mergedRequest).toContain("start_time: 14:00开始");
        }
    });
    it("treats a short group-size change as plan revision", () => {
        const result = routeConversationIntent("改成三个人", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("plan_revision");
        if (result.kind === "plan_revision") {
            expect(result.mergedRequest).toContain("修改要求：改成三个人");
            expect(result.mergedRequest).toContain("location: 阜新市解放广场附近");
            expect(result.mergedRequest).toContain("start_time: 14:00开始");
            expect(result.revisionSummary).toContain("同行人信息");
        }
    });
    it("treats a short time-window change as plan revision", () => {
        const result = routeConversationIntent("改成下午三点到六点", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("plan_revision");
        if (result.kind === "plan_revision") {
            expect(result.mergedRequest).toContain("修改要求：改成下午三点到六点");
            expect(result.mergedRequest).toContain("location: 阜新市解放广场附近");
            expect(result.mergedRequest).toContain("group: 和朋友一起，4个人");
            expect(result.revisionSummary).toContain("时间安排");
        }
    });
    it("treats a generic outing opener as a new request instead of inheriting the old plan", () => {
        const result = routeConversationIntent("我今天要出去玩", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("new_request");
    });
    it("treats a generic partial outing request as a new request instead of a revision", () => {
        const result = routeConversationIntent("今天想和朋友出去玩", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("new_request");
    });
    it("treats explicit restart as new request", () => {
        const result = routeConversationIntent("重新来一个明天下午和朋友在朝阳公园附近玩的方案", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("new_request");
    });
    it("treats a fresh full request as new request even if a previous plan exists", () => {
        const result = routeConversationIntent("今天晚上想和女朋友在上海交通大学闵行校区思源门附近散步和吃夜宵，19:00开始，玩2小时", makeIntent(), makeIntent().request.rawText);
        expect(result.kind).toBe("new_request");
    });
});
