import { existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { getCurrentConversation, savePlans } from "../../src/agent/plan-store.js";
import { getEventLogPath } from "../../src/agent/logger.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { persistPlanningReview } from "../helpers/planning-review.js";
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..", "..");
const tsxCliPath = resolve(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
const storeSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const storePath = resolve(repoRoot, ".claude", "tmp", `outing-plan-store${storeSuffix}.json`);
const logPath = getEventLogPath();
function runCli(args) {
    return execFileSync(process.execPath, [tsxCliPath, "src/cli/index.ts", ...args], {
        cwd: repoRoot,
        encoding: "utf-8",
        env: {
            ...process.env,
            VITEST_WORKER_ID: process.env.VITEST_WORKER_ID,
        },
    });
}
function runCliExpectError(args) {
    try {
        runCli(args);
    }
    catch (error) {
        const result = error;
        return result.stderr ?? "";
    }
    throw new Error("Expected CLI command to fail.");
}
const intent = parsedIntentSchema.parse({
    request: {
        requestId: "req-cli-cross-process",
        rawText: "今天下午两点到六点，我想和两个朋友去阜新市解放广场附近散步和吃饭",
        scenarioHint: "friends",
        locationText: "阜新市解放广场附近",
        location: {
            queryText: "阜新市解放广场附近",
            displayName: "阜新市解放广场",
            city: "阜新",
            district: "海州区",
            province: "辽宁",
            country: "中国",
            coordinates: { lat: 42.0218, lng: 121.6701 },
            provider: "mock",
            confidence: 0.92,
            searchRadiusKm: 5,
            source: "geocoded",
        },
        preferredStartTime: "14:00",
        durationHours: 4,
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
        adults: 3,
        children: 0,
        childAges: [],
        dietaryNotes: [],
        socialNotes: [],
    },
    keywords: ["散步", "吃饭"],
    optionalAddOns: [],
    needsReview: false,
});
const plan = planCandidateSchema.parse({
    planId: "req-cli-cross-process_friends_amap-activity-B0GKCKQ6MK_amap-restaurant-B0LAFC1402_primary",
    title: "解放广场周边轻松散步+烧烤晚餐",
    suitabilityScore: 73,
    fallbackLevel: "primary",
    reservationNeeded: false,
    rationale: "short transfer and easy to execute",
    fitSummary: ["short transfer", "easy to execute"],
    recommendedAddOns: [],
    executionPreview: ["reserve dinner", "book activity"],
    executionReminders: ["leave transfer buffer"],
    operationalRiskLevel: "low",
    fallbackStrategySummary: ["switch meal venue if needed"],
    readyToGoChecklist: ["confirm meal stop"],
    executionPolicySummary: ["meal is required"],
    shareMessage: "今天下午咱们先去解放广场附近散步，再找家烧烤店吃饭，路线很顺，适合3个人轻松聚一聚。",
    notes: [],
    steps: [
        {
            stepId: "step-activity",
            stepType: "activity",
            targetId: "amap-activity-B0GKCKQ6MK",
            targetName: "健康主题公园",
            startTime: "14:15",
            endTime: "15:45",
            durationMinutes: 90,
            executionPolicy: "recommended",
            failureImpact: "degrade",
            notes: [],
        },
        {
            stepId: "step-meal",
            stepType: "meal",
            targetId: "amap-restaurant-B0LAFC1402",
            targetName: "四海民谣烧烤酒馆",
            startTime: "16:28",
            endTime: "18:03",
            durationMinutes: 95,
            executionPolicy: "required",
            failureImpact: "blocker",
            notes: [],
        },
    ],
});
beforeEach(() => {
    if (existsSync(storePath)) {
        rmSync(storePath, { force: true });
    }
    if (existsSync(logPath)) {
        rmSync(logPath, { force: true });
    }
});
describe("cli cross-process confirm flow", () => {
    it("persists the active plan so a later process can confirm, inspect status, and inspect logs", () => {
        savePlans(intent, [plan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            approvedPlanId: plan.planId,
            candidatePlanIds: [plan.planId],
        });
        expect(getCurrentConversation()).toMatchObject({
            requestId: intent.request.requestId,
        });
        expect(getCurrentConversation()?.planId).toBeUndefined();
        const confirmOutput = runCli(["confirm", "--plan-id", plan.planId]);
        expect(confirmOutput).toContain(`方案 ID：${plan.planId}`);
        const currentConversation = getCurrentConversation();
        expect(currentConversation).toMatchObject({
            requestId: intent.request.requestId,
            planId: plan.planId,
        });
        const statusOutput = runCli(["status", "--plan-id", plan.planId, "--json"]);
        const statusJson = JSON.parse(statusOutput);
        expect(statusJson.requestId).toBe(intent.request.requestId);
        expect(statusJson.selectedPlanId).toBe(plan.planId);
        expect(statusJson.confirmedPlanId).toBe(plan.planId);
        expect(statusJson.executionSummary?.planId).toBe(plan.planId);
        expect(["ready_to_go", "attention_needed", "failed"]).toContain(statusJson.lifecycleState);
        expect(statusJson.executionSummary?.actions.find((action) => action.actionType === "reserve_restaurant")?.failureReason)
            .not.toBe("Reservation configuration or restaurant availability was missing.");
        expect(statusJson.executionSummary?.actions.find((action) => action.actionType === "book_activity")?.failureReason)
            .not.toBe("Activity booking configuration or availability was missing.");
        const logsOutput = runCli(["logs", "--plan-id", plan.planId, "--limit", "50"]);
        const logsJson = JSON.parse(logsOutput);
        expect(logsJson.requests[0]?.requestId).toBe(intent.request.requestId);
        expect(logsJson.requests[0]?.planIds).toContain(plan.planId);
        expect(logsJson.requests[0]?.eventTypes).toContain("execution.summary");
        expect(logsJson.requests[0]?.eventTypes).toContain("lifecycle.transition");
    });
    it("blocks a later cross-process confirm when the stored plan never passed review", () => {
        savePlans(intent, [plan]);
        persistPlanningReview({
            requestId: intent.request.requestId,
            candidatePlanIds: [plan.planId],
            cycleStatus: "failed_after_max_rounds",
        });
        const stderr = runCliExpectError(["confirm", "--plan-id", plan.planId]);
        expect(stderr).toContain("best-effort");
    });
});
