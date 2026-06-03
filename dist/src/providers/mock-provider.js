import { inferRestaurantMealCategories } from "../agent/meal-preference.js";
import { haversineDistanceKm, parseCoordinateQuery, roundDistanceKm } from "../lib/geo.js";
import { mockAddOnMerchants, mockActivities, mockActivityAvailability, mockExecutionConfigs, mockLocationAliases, mockRestaurants, mockRestaurantAvailability, } from "./mock-data.js";
function matchesAnyTag(tags, candidates) {
    return !candidates.length || candidates.some((candidate) => tags.includes(candidate));
}
function matchesBudget(tags, budgetLevel) {
    return tags.includes(`budget-${budgetLevel}`) || !tags.some((tag) => tag.startsWith("budget-"));
}
function matchesWeather(tags, weatherPreference) {
    if (weatherPreference === "flexible") {
        return true;
    }
    return tags.includes(weatherPreference) || !tags.some((tag) => tag === "indoor" || tag === "outdoor");
}
function exceedsPace(durationMinutes, pacePreference) {
    if (pacePreference === "relaxed") {
        return durationMinutes > 105;
    }
    return false;
}
function isHardMobilityNeed(need) {
    return need === "elder-friendly" || need === "accessible";
}
function withDistance(anchor, value) {
    return {
        ...value,
        distanceKm: roundDistanceKm(haversineDistanceKm(anchor.coordinates, value.coordinates)),
    };
}
function withAddOnDistance(anchor, value) {
    const coordinates = mockLocationAliases.find((location) => location.city === value.city && location.district === value.district)?.coordinates ?? anchor.coordinates;
    return {
        ...value,
        distanceKm: roundDistanceKm(haversineDistanceKm(anchor.coordinates, coordinates)),
    };
}
class MockOutingProvider {
    activityCache = new Map();
    restaurantCache = new Map();
    async resolveLocation(query) {
        const coordinate = parseCoordinateQuery(query.queryText);
        if (coordinate) {
            return {
                queryText: query.queryText,
                displayName: `Custom coordinates ${query.queryText}`,
                coordinates: coordinate,
                provider: "mock",
                confidence: 1,
                searchRadiusKm: 5,
                source: "user_input",
            };
        }
        const normalized = query.queryText.trim().toLowerCase();
        return mockLocationAliases.find((location) => normalized.includes(location.queryText.toLowerCase()) || location.displayName.toLowerCase().includes(normalized));
    }
    async listActivities(query) {
        const results = mockActivities
            .map((activity) => withDistance(query.anchor, activity))
            .filter((activity) => {
            if (activity.distanceKm > query.maxDistanceKm) {
                return false;
            }
            if (!activity.suitableFor.includes(query.groupType) && !activity.suitableFor.includes(query.outingMode)) {
                return false;
            }
            if (!matchesBudget(activity.suitableFor, query.budgetLevel)) {
                return false;
            }
            if (!matchesWeather(activity.suitableFor, query.weatherPreference)) {
                return false;
            }
            if (!matchesAnyTag(activity.suitableFor, query.mobilityNeeds.filter(isHardMobilityNeed))) {
                return false;
            }
            if (query.keywords.some((keyword) => keyword.includes("约会")) && !activity.suitableFor.includes("date-night")) {
                return false;
            }
            if (query.childAges?.some((age) => age <= 3) && !activity.ageSuitabilityTags.includes("toddler-friendly")) {
                return false;
            }
            if (query.childAges?.some((age) => age >= 4 && age <= 10)
                && !activity.ageSuitabilityTags.includes("young-child-friendly")
                && !activity.suitableFor.includes("child-friendly")) {
                return false;
            }
            if (query.pacePreference && exceedsPace(activity.durationMinutes, query.pacePreference)) {
                return false;
            }
            return true;
        })
            .sort((left, right) => left.distanceKm - right.distanceKm);
        for (const activity of results) {
            this.activityCache.set(activity.activityId, activity);
        }
        return results;
    }
    async getActivity(activityId) {
        return this.activityCache.get(activityId) ?? mockActivities.find((activity) => activity.activityId === activityId);
    }
    async listRestaurants(query) {
        const results = mockRestaurants
            .map((restaurant) => withDistance(query.anchor, restaurant))
            .filter((restaurant) => {
            if (restaurant.distanceKm > query.maxDistanceKm) {
                return false;
            }
            if (restaurant.partySizeLimit && query.groupSize && query.groupSize > restaurant.partySizeLimit) {
                return false;
            }
            if (query.groupType === "family" && !restaurant.dietaryTags.includes("family-friendly")) {
                return false;
            }
            if (query.groupType === "friends" && !restaurant.dietaryTags.includes("friends")) {
                return false;
            }
            if (query.groupType === "couple" && !restaurant.dietaryTags.includes("couple-friendly")) {
                return false;
            }
            if (query.groupType === "mixed_group" && !restaurant.dietaryTags.includes("mixed-group-friendly")) {
                return false;
            }
            if (query.dietaryNotes.includes("dieting-friendly") && !restaurant.dietaryTags.includes("dieting-friendly")) {
                return false;
            }
            if (!matchesBudget(restaurant.dietaryTags, query.budgetLevel)) {
                return false;
            }
            if (!matchesAnyTag(restaurant.dietaryTags, query.mobilityNeeds.filter(isHardMobilityNeed))) {
                return false;
            }
            if (query.celebrationType !== "none" && !restaurant.dietaryTags.includes("celebration")) {
                return false;
            }
            if (query.keywords.some((keyword) => keyword.includes("约会")) && !restaurant.dietaryTags.includes("date-night")) {
                return false;
            }
            if (query.queueTolerance === "low" && restaurant.queueMinutes > 15) {
                return false;
            }
            if (query.groupType === "family" && query.childAges?.some((age) => age <= 5) && restaurant.queueMinutes > 20) {
                return false;
            }
            if (query.pacePreference === "relaxed" && restaurant.ambienceTags.includes("busy")) {
                return false;
            }
            if (query.mealCategories?.length) {
                const categories = inferRestaurantMealCategories(restaurant);
                const requested = query.mealCategories.filter((category) => category !== "unspecified");
                if (requested.length > 0 && !requested.some((category) => categories.includes(category))) {
                    return false;
                }
            }
            return true;
        })
            .sort((left, right) => left.distanceKm - right.distanceKm);
        for (const restaurant of results) {
            this.restaurantCache.set(restaurant.restaurantId, restaurant);
        }
        return results;
    }
    async getRestaurant(restaurantId) {
        return this.restaurantCache.get(restaurantId) ?? mockRestaurants.find((restaurant) => restaurant.restaurantId === restaurantId);
    }
    async findAddOnMerchant(query) {
        return mockAddOnMerchants
            .filter((merchant) => merchant.addon === query.addon)
            .map((merchant) => withAddOnDistance(query.anchor, merchant))
            .sort((left, right) => left.distanceKm - right.distanceKm)
            .find((merchant) => merchant.distanceKm <= (query.maxDistanceKm ?? 3));
    }
    async getActivityAvailability(activityId) {
        return mockActivityAvailability[activityId] ?? { available: true, queueMinutes: 0, slots: 12, holdSupported: false, holdExpiresInMinutes: 0 };
    }
    async getRestaurantAvailability(restaurantId) {
        return mockRestaurantAvailability[restaurantId]
            ?? { available: true, queueRequired: false, referenceId: `mock-${restaurantId}`, queueVolatility: "low", arrivalGraceMinutes: 15 };
    }
    async getExecutionConfig(actionKey) {
        return mockExecutionConfigs[actionKey];
    }
}
const mockOutingProvider = new MockOutingProvider();
export function getMockOutingProvider() {
    return mockOutingProvider;
}
