import { describe, expect, it } from "vitest";
import { getSuggestedMealDurationMinutes, isQuickSipVenue } from "./meal-preference.js";
function buildIntent(groupType) {
    return {
        groupProfile: {
            groupType,
            adults: 2,
            children: 0,
            childAges: [],
            dietaryNotes: [],
            socialNotes: [],
        },
        request: {
            requestId: "test-request",
            rawText: "test",
            outingMode: groupType,
            budgetLevel: "medium",
            weatherPreference: "flexible",
            celebrationType: "none",
            mobilityNeeds: [],
            queueTolerance: "medium",
            transitPreference: "flexible",
            mealCategories: [],
            activityCategories: [],
            optionalAddOns: [],
            hardConstraints: [],
            softPreferences: [],
            planStructurePreference: "either",
            maxDistanceKm: 5,
            keywords: [],
            arrivalBufferMinutes: 15,
            mealBufferMinutes: 20,
        },
    };
}
function buildRestaurant(partial) {
    return {
        restaurantId: "r1",
        name: "Test Restaurant",
        cuisine: "restaurant",
        dietaryTags: [],
        capacityState: "available",
        queueMinutes: 0,
        distanceKm: 0.5,
        coordinates: { lat: 0, lng: 0 },
        ambienceTags: [],
        backupTargetIds: [],
        ...partial,
    };
}
describe("getSuggestedMealDurationMinutes", () => {
    it("keeps hotpot and bbq as long-form meals", () => {
        const intent = buildIntent("friends");
        const hotpot = buildRestaurant({ cuisine: "hotpot", dietaryTags: ["hotpot"] });
        expect(getSuggestedMealDurationMinutes(intent, hotpot)).toBe(95);
    });
    it("keeps coffee and dessert meaningfully shorter than full meals", () => {
        const intent = buildIntent("couple");
        const coffee = buildRestaurant({ cuisine: "cafe", dietaryTags: ["coffee"], ambienceTags: ["quiet"] });
        const dinner = buildRestaurant({ cuisine: "chinese restaurant" });
        expect(getSuggestedMealDurationMinutes(intent, coffee)).toBe(40);
        expect(getSuggestedMealDurationMinutes(intent, dinner)).toBeGreaterThan(getSuggestedMealDurationMinutes(intent, coffee));
    });
    it("keeps quick meals shorter than standard meals", () => {
        const intent = buildIntent("family");
        const quick = buildRestaurant({ cuisine: "food_court", dietaryTags: ["quick-meal"] });
        const standard = buildRestaurant({ cuisine: "chinese restaurant" });
        expect(getSuggestedMealDurationMinutes(intent, quick)).toBe(50);
        expect(getSuggestedMealDurationMinutes(intent, standard)).toBe(75);
    });
    it("does not treat hotpot venues as quick meals even if provider tags include quick-meal", () => {
        const hotpot = buildRestaurant({
            cuisine: "hotpot",
            dietaryTags: ["quick-meal", "hotpot"],
            name: "Hotpot Mall Branch",
        });
        expect(isQuickSipVenue(hotpot)).toBe(false);
    });
    it("keeps the people's square xiabu venue out of quick-meal handling", () => {
        const xiabu = buildRestaurant({
            restaurantId: "amap-restaurant-B00155QNA9",
            cuisine: "fast_food",
            dietaryTags: ["quick-meal"],
            name: "Xiabu Xiabu Dimei",
        });
        expect(isQuickSipVenue(xiabu)).toBe(false);
    });
});
