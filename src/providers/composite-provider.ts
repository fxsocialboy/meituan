import { hasAmapApiKey } from "../config/env.js";
import { looksChineseLocation } from "../lib/geo.js";
import { getAmapOutingProvider } from "./amap-provider.js";
import { getGlobalFallbackOutingProvider } from "./global-fallback-provider.js";
import type { ActivityQuery, AddOnMerchantQuery, LocationResolutionQuery, OutingProvider, RestaurantQuery } from "./types.js";

export class CompositeOutingProvider implements OutingProvider {
  private readonly amapProvider = hasAmapApiKey() ? getAmapOutingProvider() : undefined;

  private readonly fallbackProvider = getGlobalFallbackOutingProvider();

  async resolveLocation(query: LocationResolutionQuery) {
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

  private providerForAnchor(anchor: ActivityQuery["anchor"] | RestaurantQuery["anchor"]): OutingProvider {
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
    ].filter((value): value is string => Boolean(value));

    if (anchor.provider === "amap" || locationHints.some((value) => looksChineseLocation(value)) || anchor.country === "中国") {
      return this.amapProvider;
    }

    return this.fallbackProvider;
  }

  async listActivities(query: ActivityQuery) {
    return this.providerForAnchor(query.anchor).listActivities(query);
  }

  async getActivity(activityId: string) {
    return (await this.fallbackProvider.getActivity(activityId)) ?? (this.amapProvider ? this.amapProvider.getActivity(activityId) : undefined);
  }

  async listRestaurants(query: RestaurantQuery) {
    return this.providerForAnchor(query.anchor).listRestaurants(query);
  }

  async getRestaurant(restaurantId: string) {
    return (await this.fallbackProvider.getRestaurant(restaurantId)) ?? (this.amapProvider ? this.amapProvider.getRestaurant(restaurantId) : undefined);
  }

  async findAddOnMerchant(query: AddOnMerchantQuery) {
    return this.providerForAnchor(query.anchor).findAddOnMerchant(query);
  }

  async getActivityAvailability(activityId: string) {
    return (await this.fallbackProvider.getActivityAvailability(activityId)) ?? (this.amapProvider ? this.amapProvider.getActivityAvailability(activityId) : undefined);
  }

  async getRestaurantAvailability(restaurantId: string) {
    return (await this.fallbackProvider.getRestaurantAvailability(restaurantId)) ?? (this.amapProvider ? this.amapProvider.getRestaurantAvailability(restaurantId) : undefined);
  }

  async getExecutionConfig(actionKey: string) {
    return (await this.fallbackProvider.getExecutionConfig(actionKey)) ?? (this.amapProvider ? this.amapProvider.getExecutionConfig(actionKey) : undefined);
  }
}

export function getCompositeOutingProvider(): OutingProvider {
  return new CompositeOutingProvider();
}
