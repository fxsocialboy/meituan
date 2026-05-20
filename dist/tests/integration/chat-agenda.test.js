import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/agenda-service.js", () => ({
    getTodayAgenda: vi.fn(),
}));
vi.mock("../../src/tools/parse-intent.js", () => ({
    parseIntent: vi.fn(),
}));
import { getTodayAgenda } from "../../src/agent/agenda-service.js";
import { handleChatTurn } from "../../src/chat/router.js";
import { createChatSessionState } from "../../src/chat/session.js";
import { parseIntent } from "../../src/tools/parse-intent.js";
const mockedGetTodayAgenda = vi.mocked(getTodayAgenda);
const mockedParseIntent = vi.mocked(parseIntent);
describe("chat agenda integration", () => {
    it("returns agenda output instead of entering the planning flow", async () => {
        mockedGetTodayAgenda.mockResolvedValueOnce({
            generatedAt: "2026-05-17T08:00:00.000Z",
            localItems: [
                {
                    itemId: "req-1",
                    title: "展览 + 聚餐",
                    startTimeLabel: "14:00",
                    endTimeLabel: "17:30",
                    statusLabel: "已确认待执行",
                    source: "local_outing",
                    requestId: "req-1",
                    planId: "plan-1",
                    notes: [],
                },
            ],
            externalItems: [],
            externalSourceConfigured: false,
            externalSourceHealthy: false,
            userContext: {
                todayAgendaSourceAvailable: false,
            },
            notes: ["当前仅能读取本系统内今天有更新或仍在进行中的 outing 安排，尚未接入个人日历。"],
        });
        const reply = await handleChatTurn("今天有什么安排", createChatSessionState());
        expect(reply.text).toContain("本地出游安排");
        expect(reply.text).toContain("展览 + 聚餐");
        expect(reply.text).toContain("尚未接入个人日历");
        expect(mockedParseIntent).not.toHaveBeenCalled();
    });
});
