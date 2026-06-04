import { describe, expect, it } from "vitest";
import { getMockOutingProvider } from "../../src/providers/mock-provider.js";
describe("MockOutingProvider", () => {
    it("resolves known locations", async () => {
        const provider = getMockOutingProvider();
        const location = await provider.resolveLocation({ queryText: "北京海淀" });
        expect(location?.displayName).toBe("北京市海淀区");
        expect(location?.coordinates).toEqual({ lat: 39.9854, lng: 116.3055 });
    });
    it("filters couple indoor activities by budget and weather", async () => {
        const provider = getMockOutingProvider();
        const anchor = await provider.resolveLocation({ queryText: "海淀黄庄" });
        const activities = await provider.listActivities({
            anchor: anchor,
            groupType: "couple",
            outingMode: "couple",
            maxDistanceKm: 5,
            budgetLevel: "medium",
            weatherPreference: "indoor",
            mobilityNeeds: [],
            keywords: ["约会"],
        });
        expect(activities.map((activity) => activity.activityId)).toEqual([
            "activity_couple_art_cafe",
            "activity_couple_movie_cinema",
        ]);
        expect(activities[0]?.distanceKm).toBeLessThanOrEqual(5);
    });
    it("filters mixed-group restaurants by mobility and budget", async () => {
        const provider = getMockOutingProvider();
        const anchor = await provider.resolveLocation({ queryText: "北京海淀" });
        const restaurants = await provider.listRestaurants({
            anchor: anchor,
            maxDistanceKm: 5,
            groupType: "mixed_group",
            outingMode: "mixed_group",
            dietaryNotes: [],
            budgetLevel: "low",
            weatherPreference: "flexible",
            mobilityNeeds: ["accessible"],
            celebrationType: "none",
            keywords: [],
        });
        expect(restaurants.map((restaurant) => restaurant.restaurantId)).toEqual(["restaurant_mixed_group_dimsum"]);
    });
    it("filters restaurants by explicit meal category such as bbq", async () => {
        const provider = getMockOutingProvider();
        const anchor = await provider.resolveLocation({ queryText: "北京国贸" });
        const restaurants = await provider.listRestaurants({
            anchor: anchor,
            maxDistanceKm: 10,
            groupType: "friends",
            outingMode: "friends",
            dietaryNotes: [],
            budgetLevel: "medium",
            weatherPreference: "flexible",
            mobilityNeeds: [],
            celebrationType: "none",
            keywords: ["烧烤", "夜宵"],
            mealCategories: ["bbq"],
        });
        expect(restaurants.map((restaurant) => restaurant.restaurantId)).toEqual(["restaurant_friends_bbq"]);
    });
    it("finds a nearby florist or cake shop for addon ordering", async () => {
        const provider = getMockOutingProvider();
        const anchor = await provider.resolveLocation({ queryText: "北京海淀" });
        const florist = await provider.findAddOnMerchant({
            anchor: anchor,
            addon: "flowers",
        });
        const cakeShop = await provider.findAddOnMerchant({
            anchor: anchor,
            addon: "cake",
        });
        expect(florist?.addon).toBe("flowers");
        expect(florist?.name).toBeTruthy();
        expect(florist?.distanceKm).toBeGreaterThanOrEqual(0);
        expect(cakeShop?.addon).toBe("cake");
        expect(cakeShop?.name).toBeTruthy();
    });
    it("keeps activity retrieval compatible when ktv intent is present in keywords", async () => {
        const provider = getMockOutingProvider();
        const anchor = await provider.resolveLocation({ queryText: "海淀黄庄" });
        const activities = await provider.listActivities({
            anchor: anchor,
            groupType: "friends",
            outingMode: "friends",
            maxDistanceKm: 5,
            budgetLevel: "medium",
            weatherPreference: "indoor",
            mobilityNeeds: [],
            keywords: ["ktv", "唱歌"],
        });
        expect(Array.isArray(activities)).toBe(true);
    });
});
