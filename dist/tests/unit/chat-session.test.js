import { describe, expect, it } from "vitest";
import { clearPendingClarification, createChatSessionState, resetChatSession, setPendingClarification, setPresentedPlans, } from "../../src/chat/session.js";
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
        setPresentedPlans(session, "req-1", ["plan-1", "plan-2"]);
        expect(session.mode).toBe("plans_shown");
        expect(session.pendingClarification).toBeUndefined();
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
});
