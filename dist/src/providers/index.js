import { getVenueProviderConfig } from "./../config/env.js";
import { getAmapOutingProvider } from "./amap-provider.js";
import { getCompositeOutingProvider } from "./composite-provider.js";
import { getMockOutingProvider } from "./mock-provider.js";
import { logEvent } from "../agent/logger.js";
function createLoggedProvider(baseProvider) {
    return {
        async resolveLocation(query) {
            return logProviderCall(baseProvider, "resolveLocation", [query]);
        },
        async listActivities(query) {
            return logProviderCall(baseProvider, "listActivities", [query]);
        },
        async getActivity(activityId) {
            return logProviderCall(baseProvider, "getActivity", [activityId]);
        },
        async listRestaurants(query) {
            return logProviderCall(baseProvider, "listRestaurants", [query]);
        },
        async getRestaurant(restaurantId) {
            return logProviderCall(baseProvider, "getRestaurant", [restaurantId]);
        },
        async findAddOnMerchant(query) {
            return logProviderCall(baseProvider, "findAddOnMerchant", [query]);
        },
        async getActivityAvailability(activityId) {
            return logProviderCall(baseProvider, "getActivityAvailability", [activityId]);
        },
        async getRestaurantAvailability(restaurantId) {
            return logProviderCall(baseProvider, "getRestaurantAvailability", [restaurantId]);
        },
        async getExecutionConfig(actionKey) {
            return logProviderCall(baseProvider, "getExecutionConfig", [actionKey]);
        },
    };
}
async function logProviderCall(provider, methodName, args) {
    const startedAt = Date.now();
    logEvent({
        component: "provider",
        eventType: "provider.call",
        payload: {
            methodName,
            args,
        },
    });
    try {
        const result = await provider[methodName](...args);
        logEvent({
            component: "provider",
            eventType: "provider.result",
            payload: {
                methodName,
                args,
                durationMs: Date.now() - startedAt,
                result,
            },
        });
        return result;
    }
    catch (error) {
        logEvent({
            component: "provider",
            eventType: "provider.error",
            payload: {
                methodName,
                args,
                durationMs: Date.now() - startedAt,
                error,
            },
        });
        throw error;
    }
}
function buildProvider() {
    const config = getVenueProviderConfig();
    switch (config.mode) {
        case "mock":
            return getMockOutingProvider();
        case "amap":
            return getAmapOutingProvider();
        case "composite":
        default:
            return getCompositeOutingProvider();
    }
}
const outingProvider = createLoggedProvider(buildProvider());
export function getOutingProvider() {
    return outingProvider;
}
