import { hasAmapApiKey } from "../config/env.js";
import { looksChineseLocation } from "../lib/geo.js";
import { getAmapOutingProvider } from "./amap-provider.js";
import { getGlobalFallbackOutingProvider } from "./global-fallback-provider.js";
export class CompositeOutingProvider {
    amapProvider = hasAmapApiKey() ? getAmapOutingProvider() : undefined;
    fallbackProvider = getGlobalFallbackOutingProvider();
    async resolveLocation(query) {
        if (this.amapProvider && looksChineseLocation(query.queryText)) {
            const resolved = await this.amapProvider.resolveLocation(query).catch(() => undefined);
            if (resolved) {
                return resolved;
            }
        }
        const fallback = await this.fallbackProvider.resolveLocation(query).catch(() => undefined);
        if (fallback) {
            return fallback;
        }
        if (this.amapProvider) {
            return this.amapProvider.resolveLocation(query).catch(() => undefined);
        }
        return undefined;
    }
    providerForAnchor(anchor) {
        if (!this.amapProvider) {
            return this.fallbackProvider;
        }
        const locationHints = [
            anchor.provider,
            anchor.queryText,
            anchor.displayName,
            anchor.city,
            anchor.district,
            anchor.province,
            anchor.country,
        ].filter((value) => Boolean(value));
        if (anchor.provider === "amap" || locationHints.some((value) => looksChineseLocation(value)) || anchor.country === "中国") {
            return this.amapProvider;
        }
        return this.fallbackProvider;
    }
    async listActivities(query) {
        return this.providerForAnchor(query.anchor).listActivities(query);
    }
    async getActivity(activityId) {
        return (await this.fallbackProvider.getActivity(activityId)) ?? (this.amapProvider ? this.amapProvider.getActivity(activityId) : undefined);
    }
    async listRestaurants(query) {
        return this.providerForAnchor(query.anchor).listRestaurants(query);
    }
    async getRestaurant(restaurantId) {
        return (await this.fallbackProvider.getRestaurant(restaurantId)) ?? (this.amapProvider ? this.amapProvider.getRestaurant(restaurantId) : undefined);
    }
    async findAddOnMerchant(query) {
        return this.providerForAnchor(query.anchor).findAddOnMerchant(query);
    }
    async getActivityAvailability(activityId) {
        return (await this.fallbackProvider.getActivityAvailability(activityId)) ?? (this.amapProvider ? this.amapProvider.getActivityAvailability(activityId) : undefined);
    }
    async getRestaurantAvailability(restaurantId) {
        return (await this.fallbackProvider.getRestaurantAvailability(restaurantId)) ?? (this.amapProvider ? this.amapProvider.getRestaurantAvailability(restaurantId) : undefined);
    }
    async getExecutionConfig(actionKey) {
        return (await this.fallbackProvider.getExecutionConfig(actionKey)) ?? (this.amapProvider ? this.amapProvider.getExecutionConfig(actionKey) : undefined);
    }
}
export function getCompositeOutingProvider() {
    return new CompositeOutingProvider();
}
