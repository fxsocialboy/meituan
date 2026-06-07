import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { savePlans } from "../../src/agent/plan-store.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { planCandidateSchema } from "../../src/domain/itinerary.js";
import { getAmapOutingProvider } from "../../src/providers/amap-provider.js";
const storeSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const storePath = resolve(process.cwd(), ".claude", "tmp", `outing-plan-store${storeSuffix}.json`);
const intent = parsedIntentSchema.parse({
    request: {
        requestId: "req-amap-availability",
        rawText: "今天下午和朋友在吴泾宝龙广场附近看电影吃饭",
        scenarioHint: "friends",
        locationText: "吴泾宝龙广场",
        location: {
            queryText: "吴泾宝龙广场",
            displayName: "吴泾宝龙广场",
            city: "上海",
            district: "闵行区",
            province: "上海",
            country: "中国",
            coordinates: { lat: 31.038053, lng: 121.45113 },
            provider: "amap",
            confidence: 0.92,
            searchRadiusKm: 5,
            source: "geocoded",
        },
        preferredStartTime: "14:00",
        durationHours: 4,
        maxDistanceKm: 5,
        budgetLevel: "medium",
        weatherPreference: "indoor",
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
    keywords: ["电影", "吃饭"],
    optionalAddOns: [],
    needsReview: false,
});
const plan = planCandidateSchema.parse({
    planId: "req-amap-availability_friends_amap-activity-B0K3M7PEER_amap-restaurant-B0FFHY9OPB_primary",
    title: "宝龙广场电影+火锅",
    suitabilityScore: 74,
    fallbackLevel: "primary",
    reservationNeeded: true,
    rationale: "same mall",
    fitSummary: [],
    recommendedAddOns: [],
    executionPreview: [],
    executionReminders: [],
    operationalRiskLevel: "medium",
    fallbackStrategySummary: [],
    readyToGoChecklist: [],
    executionPolicySummary: [],
    shareMessage: "share",
    notes: [],
    steps: [
        {
            stepId: "step-activity",
            stepType: "activity",
            targetId: "amap-activity-B0K3M7PEER",
            targetName: "中影映画影院(闵行宝龙广场店)",
            startTime: "14:15",
            endTime: "15:30",
            durationMinutes: 75,
            executionPolicy: "required",
            failureImpact: "blocker",
            notes: [],
        },
        {
            stepId: "step-meal",
            stepType: "meal",
            targetId: "amap-restaurant-B0FFHY9OPB",
            targetName: "潮日鲜潮汕牛肉火锅(宝龙店)",
            startTime: "16:13",
            endTime: "17:48",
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
});
describe("amap provider availability fallback", () => {
    it("returns availability for stored activity and restaurant targets even without in-memory cache", async () => {
        savePlans(intent, [plan]);
        const provider = getAmapOutingProvider();
        const activityAvailability = await provider.getActivityAvailability("amap-activity-B0K3M7PEER");
        const restaurantAvailability = await provider.getRestaurantAvailability("amap-restaurant-B0FFHY9OPB");
        expect(activityAvailability).toMatchObject({
            available: true,
            holdSupported: true,
        });
        expect(restaurantAvailability).toMatchObject({
            available: true,
            queueRequired: false,
        });
    });
    it("keeps returning undefined for unknown targets", async () => {
        const provider = getAmapOutingProvider();
        await expect(provider.getActivityAvailability("amap-activity-unknown")).resolves.toBeUndefined();
        await expect(provider.getRestaurantAvailability("amap-restaurant-unknown")).resolves.toBeUndefined();
    });
});
