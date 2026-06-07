import { describe, expect, it } from "vitest";
import { checkRestaurantFit } from "../../src/tools/check-fit.js";
import { parsedIntentSchema } from "../../src/domain/intent.js";
import { restaurantOptionSchema } from "../../src/domain/itinerary.js";
describe("checkRestaurantFit meal semantics", () => {
    const bbqIntent = parsedIntentSchema.parse({
        request: {
            requestId: "req-bbq",
            rawText: "今晚想吃烧烤",
            scenarioHint: "couple",
            locationText: "上海交大闵行校区",
            location: {
                queryText: "上海交大闵行校区",
                displayName: "上海交通大学闵行校区",
                city: "上海",
                district: "闵行区",
                province: "上海",
                country: "中国",
                coordinates: { lat: 31.0254, lng: 121.4373 },
                provider: "mock",
                confidence: 0.9,
                searchRadiusKm: 5,
                source: "geocoded",
            },
            preferredStartTime: "19:00",
            durationHours: 2,
            maxDistanceKm: 5,
            budgetLevel: "medium",
            weatherPreference: "flexible",
            celebrationType: "none",
            mobilityNeeds: [],
            mealCategories: ["bbq"],
            activityCategories: ["walk"],
            planStructurePreference: "activity_then_meal",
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
        keywords: ["烧烤", "夜宵"],
        optionalAddOns: [],
        needsReview: false,
    });
    it("rejects coffee-like venues when the user explicitly wants bbq", () => {
        const cafe = restaurantOptionSchema.parse({
            restaurantId: "cafe-1",
            name: "Campus Garden Cafe",
            cuisine: "cafe",
            dietaryTags: ["couple-friendly", "coffee", "dieting-friendly", "budget-medium"],
            capacityState: "available",
            queueMinutes: 0,
            distanceKm: 0.4,
            coordinates: { lat: 31.0257, lng: 121.4378 },
            ambienceTags: ["quiet"],
            backupTargetIds: [],
        });
        const result = checkRestaurantFit(bbqIntent, cafe);
        expect(result.passed).toBe(false);
        expect(result.reasons[0]).toContain("requested meal style");
    });
    it("accepts substantive bbq venues for explicit bbq requests", () => {
        const bbq = restaurantOptionSchema.parse({
            restaurantId: "bbq-1",
            name: "Charcoal BBQ House",
            cuisine: "bbq",
            dietaryTags: ["couple-friendly", "friends", "bbq", "budget-medium"],
            capacityState: "available",
            queueMinutes: 5,
            distanceKm: 0.7,
            coordinates: { lat: 31.0262, lng: 121.4381 },
            ambienceTags: ["social"],
            backupTargetIds: [],
        });
        const result = checkRestaurantFit(bbqIntent, bbq);
        expect(result.passed).toBe(true);
        expect(result.reasons.some((reason) => reason.includes("matches requested meal style"))).toBe(true);
    });
});
