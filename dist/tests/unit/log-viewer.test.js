import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildLogReport } from "../../src/agent/log-viewer.js";
import { getEventLogPath, logEvent } from "../../src/agent/logger.js";
const storeSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const storePath = resolve(process.cwd(), ".claude", "tmp", `outing-plan-store${storeSuffix}.json`);
const logPath = getEventLogPath();
beforeEach(() => {
    if (existsSync(storePath)) {
        rmSync(storePath, { force: true });
    }
    if (existsSync(logPath)) {
        rmSync(logPath, { force: true });
    }
});
describe("buildLogReport", () => {
    it("groups events by requestId and supports filters", () => {
        logEvent({
            component: "cli",
            eventType: "cli.command",
            requestId: "req-1",
            payload: { command: "plan" },
        });
        logEvent({
            component: "provider",
            eventType: "provider.call",
            requestId: "req-1",
            planId: "plan-1",
            payload: { methodName: "getActivity" },
        });
        logEvent({
            component: "executor",
            eventType: "execution.summary",
            requestId: "req-1",
            planId: "plan-1",
            payload: { actionTypes: ["reserve_restaurant"] },
        });
        logEvent({
            component: "cli",
            eventType: "cli.command",
            requestId: "req-2",
            payload: { command: "status" },
        });
        const report = buildLogReport();
        expect(report.totalEvents).toBe(4);
        expect(report.matchedEvents).toBe(4);
        expect(report.requests).toHaveLength(2);
        expect(report.requests[0]?.requestId).toBe("req-1");
        expect(report.requests[0]?.eventCount).toBe(3);
        expect(report.requests[0]?.planIds).toEqual(["plan-1"]);
        expect(report.requests[0]?.components).toContain("provider");
        expect(report.requests[0]?.eventTypes).toContain("execution.summary");
        const requestOnly = buildLogReport({ requestId: "req-1" });
        expect(requestOnly.matchedEvents).toBe(3);
        expect(requestOnly.requests).toHaveLength(1);
        expect(requestOnly.requests[0]?.requestId).toBe("req-1");
        const providerOnly = buildLogReport({ component: "provider" });
        expect(providerOnly.matchedEvents).toBe(1);
        expect(providerOnly.requests[0]?.events[0]?.eventType).toBe("provider.call");
        const limited = buildLogReport({ limit: 2 });
        expect(limited.matchedEvents).toBe(2);
        expect(limited.requests.map((group) => group.requestId)).toEqual(["req-1", "req-2"]);
    });
    it("returns empty report when no log file exists", () => {
        const report = buildLogReport({ requestId: "missing" });
        expect(report.totalEvents).toBe(0);
        expect(report.matchedEvents).toBe(0);
        expect(report.requests).toEqual([]);
        expect(report.unscopedEvents).toEqual([]);
    });
});
