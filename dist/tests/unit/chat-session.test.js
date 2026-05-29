import { describe, expect, it } from "vitest";
import { clearPendingClarification, createChatSessionState, markEditingPlan, resetChatSession, setPendingClarification, setPresentedPlansWithContext, } from "../../src/chat/session.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
function makeIntent() {
    return parsedIntentSchema.parse({
        request: {
            requestId: "req-ctx",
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
describe("chat session", () => {
    it("enters clarifying mode and clears it when plans are shown", () => {
        const session = createChatSessionState();
        setPendingClarification(session, {
            originalUserInput: "今天下午想出去玩一下",
            lastQuestion: "你这次和谁去、几个人？",
            missingFields: ["group_size"],
            turnCount: 1,
            resumeMode: "idle",
        });
        expect(session.mode).toBe("clarifying");
        expect(session.pendingClarification?.missingFields).toEqual(["group_size"]);
        setPresentedPlansWithContext(session, "req-1", ["plan-1", "plan-2"], makeIntent(), "今天下午想和老婆孩子在海淀附近玩 4 小时");
        expect(session.mode).toBe("plans_shown");
        expect(session.pendingClarification).toBeUndefined();
        expect(session.latestIntent?.request.requestId).toBe("req-ctx");
        expect(session.latestPlanningInput).toContain("海淀附近");
    });
    it("resets clarification state on explicit clear and reset", () => {
        const session = createChatSessionState();
        setPendingClarification(session, {
            originalUserInput: "今天下午想出去玩一下",
            lastQuestion: "你这次和谁去、几个人？",
            missingFields: ["group_size"],
            turnCount: 1,
            resumeMode: "idle",
        });
        clearPendingClarification(session);
        expect(session.pendingClarification).toBeUndefined();
        expect(session.mode).toBe("idle");
        setPendingClarification(session, {
            originalUserInput: "今天下午想出去玩一下",
            lastQuestion: "你这次和谁去、几个人？",
            missingFields: ["group_size"],
            turnCount: 1,
            resumeMode: "idle",
        });
        resetChatSession(session);
        expect(session.pendingClarification).toBeUndefined();
        expect(session.mode).toBe("idle");
        expect(session.activeRequestId).toBeUndefined();
    });
    it("enters editing mode while retaining latest planning context", () => {
        const session = createChatSessionState();
        setPresentedPlansWithContext(session, "req-1", ["plan-1"], makeIntent(), "今天下午想和老婆孩子在海淀附近玩 4 小时");
        markEditingPlan(session);
        expect(session.mode).toBe("editing_plan");
        expect(session.latestIntent?.outingMode).toBe("family");
        expect(session.latestPlanningInput).toContain("海淀附近");
    });
});
