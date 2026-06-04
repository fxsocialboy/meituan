import type { ResolvedLocation } from "../domain/intent.js";
import type {
  ActivityAvailability,
  ActivityOption,
  ExecutionConfig,
  ProviderMetadata,
  RestaurantAvailability,
  RestaurantOption,
} from "../domain/itinerary.js";
import { inferActivityDurationMinutes } from "../agent/activity-duration.js";
import { getVenueProviderConfig } from "../config/env.js";
import { listLifecycleAggregates } from "../agent/plan-store.js";
import { fetchJson } from "../lib/http.js";
import { formatLngLat, haversineDistanceKm, roundDistanceKm } from "../lib/geo.js";
import type { ActivityQuery, AddOnMerchant, AddOnMerchantQuery, LocationResolutionQuery, OutingProvider, RestaurantQuery } from "./types.js";

type AmapPoi = {
  id?: string;
  name?: string;
  address?: string;
  pname?: string;
  cityname?: string | string[];
  adname?: string;
  location?: string;
  type?: string;
  typecode?: string;
};

type AmapGeocode = {
  formatted_address?: string;
  province?: string;
  city?: string | string[];
  district?: string;
  location?: string;
};

function parseLocation(value?: string): { lat: number; lng: number } | undefined {
  if (!value) {
    return undefined;
  }
  const [lngText, latText] = value.split(",");
  const lng = Number(lngText);
  const lat = Number(latText);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return undefined;
  }
  return { lat, lng };
}

function asString(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildActivityTags(poi: AmapPoi): string[] {
  const joined = `${poi.type ?? ""} ${poi.name ?? ""}`;
  const tags = ["family", "friends", "mixed_group", "budget-medium"];
  if (/(博物馆|美术馆|展览|影院|剧场|艺术|书店|商场)/u.test(joined)) {
    tags.push("indoor", "couple", "date-night");
  }
  if (/(公园|乐园|动物园|海洋馆|游乐|体育|运动|水上)/u.test(joined)) {
    tags.push("child-friendly", "outdoor");
  }
  if (/(亲子|儿童|乐园|游乐|海洋馆|动物园)/u.test(joined)) {
    tags.push("child-friendly", "young-child-friendly");
  }
  if (/(无障碍|综合体|mall|商场)/iu.test(joined)) {
    tags.push("accessible", "stroller-friendly", "elder-friendly");
  }
  if (/(高尔夫|马术|高端|艺术中心)/u.test(joined)) {
    tags.push("budget-high");
  } else if (/(公园|步道|广场|playground)/iu.test(joined)) {
    tags.push("budget-low");
  }
  if (!tags.includes("indoor") && !tags.includes("outdoor")) {
    tags.push("outdoor");
  }
  return Array.from(new Set(tags));
}

function buildRestaurantTags(poi: AmapPoi): string[] {
  const joined = `${poi.type ?? ""} ${poi.name ?? ""}`;
  const tags = ["family-friendly", "friends", "mixed-group-friendly", "couple-friendly", "budget-medium"];
  if (/(咖啡|轻食|沙拉|茶餐)/u.test(joined)) {
    tags.push("dieting-friendly", "date-night", "indoor-friendly");
  }
  if (/(餐厅|西餐|法餐|料理|bistro|brasserie|fine dining|牛排)/iu.test(joined)) {
    tags.push("celebration", "date-night", "budget-high", "indoor-friendly");
  }
  if (/(快餐|小吃|food court|美食广场)/iu.test(joined)) {
    tags.push("budget-low", "quick-meal", "indoor-friendly");
  }
  if (/(亲子|家庭|family)/iu.test(joined)) {
    tags.push("family-friendly", "stroller-friendly");
  }
  if (/(安静|庭院|teahouse|茶舍|咖啡)/iu.test(joined)) {
    tags.push("quiet");
  }
  if (/(商场|mall|综合体|无障碍)/iu.test(joined)) {
    tags.push("accessible", "elder-friendly", "stroller-friendly", "indoor-friendly");
  }
  return Array.from(new Set(tags));
}

function scoreActivity(query: ActivityQuery, activity: ActivityOption): number {
  let score = 100 - activity.distanceKm * 8;

  if (activity.suitableFor.includes(query.groupType) || activity.suitableFor.includes(query.outingMode)) {
    score += 18;
  }

  if (query.groupType === "family" && activity.suitableFor.includes("child-friendly")) {
    score += 16;
  }

  if (query.groupType === "couple" && activity.suitableFor.includes("date-night")) {
    score += 14;
  }

  if (query.weatherPreference === "indoor") {
    score += activity.suitableFor.includes("indoor") ? 14 : -18;
  } else if (query.weatherPreference === "outdoor") {
    score += activity.suitableFor.includes("outdoor") ? 12 : -14;
  }

  if (query.budgetLevel !== "high" && activity.suitableFor.includes(`budget-${query.budgetLevel}`)) {
    score += 8;
  }

  for (const need of query.mobilityNeeds) {
    score += activity.suitableFor.includes(need) ? 8 : -10;
  }

  const youngestChild = query.childAges?.length ? Math.min(...query.childAges) : undefined;
  if (youngestChild !== undefined) {
    if (youngestChild <= 3 && activity.ageSuitabilityTags.includes("toddler-friendly")) {
      score += 10;
    } else if (youngestChild <= 10 && (activity.ageSuitabilityTags.includes("young-child-friendly") || activity.suitableFor.includes("child-friendly"))) {
      score += 8;
    }
  }

  if (query.pacePreference === "relaxed" && activity.durationMinutes <= 90) {
    score += 6;
  }

  return score;
}

function scoreRestaurant(query: RestaurantQuery, restaurant: RestaurantOption): number {
  let score = 100 - restaurant.distanceKm * 8 - restaurant.queueMinutes;

  if (restaurant.dietaryTags.includes(`${query.groupType === "mixed_group" ? "mixed-group-friendly" : query.groupType === "family" ? "family-friendly" : query.groupType === "couple" ? "couple-friendly" : "friends"}`)) {
    score += 14;
  }

  if (query.groupType === "couple" && restaurant.dietaryTags.includes("date-night")) {
    score += 14;
  }

  if (query.groupType === "family" && restaurant.dietaryTags.includes("family-friendly")) {
    score += 14;
  }

  if (query.celebrationType !== "none" && restaurant.dietaryTags.includes("celebration")) {
    score += 12;
  }

  if (query.weatherPreference === "indoor" && restaurant.dietaryTags.includes("indoor-friendly")) {
    score += 8;
  }

  if (query.budgetLevel !== "high" && restaurant.dietaryTags.includes(`budget-${query.budgetLevel}`)) {
    score += 8;
  }

  if (query.queueTolerance === "low") {
    score -= restaurant.queueMinutes > 15 ? 18 : 4;
  }

  for (const need of query.mobilityNeeds) {
    score += restaurant.dietaryTags.includes(need) ? 8 : -10;
  }

  const youngestChild = query.childAges?.length ? Math.min(...query.childAges) : undefined;
  if (youngestChild !== undefined && youngestChild <= 5) {
    score += restaurant.dietaryTags.includes("stroller-friendly") ? 8 : -8;
  }

  if (query.pacePreference === "relaxed" && restaurant.dietaryTags.includes("quiet")) {
    score += 6;
  }

  return score;
}

function storeContainsTarget(targetId: string, stepType: "activity" | "meal"): boolean {
  return listLifecycleAggregates().some((aggregate) =>
    aggregate.plans.some((plan) => plan.steps.some((step) => step.stepType === stepType && step.targetId === targetId)));
}

async function fetchAmap(baseUrl: string, query: Record<string, string | number | undefined>): Promise<unknown> {
  const config = getVenueProviderConfig();
  if (!config.amapApiKey) {
    throw new Error("Missing AMAP_API_KEY. Add it to your local .env before using the AMap provider.");
  }

  return fetchJson(baseUrl, {
    query: {
      ...query,
      key: config.amapApiKey,
      output: "JSON",
    },
    headers: {
      Accept: "application/json",
    },
    timeoutMs: 12000,
  });
}

export class AmapOutingProvider implements OutingProvider {
  private activityCache = new Map<string, ActivityOption>();

  private restaurantCache = new Map<string, RestaurantOption>();

  async resolveLocation(query: LocationResolutionQuery): Promise<ResolvedLocation | undefined> {
    const textSearch = await fetchAmap("https://restapi.amap.com/v5/place/text", {
      keywords: query.queryText,
      page_size: 1,
    }).catch(() => undefined);

    const firstPoi = Array.isArray((textSearch as { pois?: unknown[] } | undefined)?.pois)
      ? ((textSearch as { pois: AmapPoi[] }).pois[0])
      : undefined;
    const poiLocation = parseLocation(firstPoi?.location);
    if (firstPoi && poiLocation) {
      return {
        queryText: query.queryText,
        displayName: firstPoi.name ?? query.queryText,
        city: asString(firstPoi.cityname),
        district: firstPoi.adname,
        province: firstPoi.pname,
        country: "中国",
        coordinates: poiLocation,
        provider: "amap",
        confidence: 0.92,
        searchRadiusKm: getVenueProviderConfig().defaultSearchRadiusKm,
        source: "geocoded",
      };
    }

    const geocodeResponse = await fetchAmap("https://restapi.amap.com/v3/geocode/geo", {
      address: query.queryText,
    }).catch(() => undefined);

    const geocode = Array.isArray((geocodeResponse as { geocodes?: unknown[] } | undefined)?.geocodes)
      ? ((geocodeResponse as { geocodes: AmapGeocode[] }).geocodes[0])
      : undefined;
    const geoLocation = parseLocation(geocode?.location);
    if (!geocode || !geoLocation) {
      return undefined;
    }

    return {
      queryText: query.queryText,
      displayName: geocode.formatted_address ?? query.queryText,
      city: asString(geocode.city),
      district: geocode.district,
      province: geocode.province,
      country: "中国",
      coordinates: geoLocation,
      provider: "amap",
      confidence: 0.88,
      searchRadiusKm: getVenueProviderConfig().defaultSearchRadiusKm,
      source: "geocoded",
    };
  }

  async listActivities(query: ActivityQuery): Promise<ActivityOption[]> {
    const keywords = ["博物馆", "美术馆", "公园", "乐园", "剧场", "影院"];
    if (query.keywords.some((keyword) => /ktv|唱歌|歌城|量贩/i.test(keyword))) {
      keywords.unshift("KTV", "量贩KTV", "歌城");
    }
    if (query.groupType === "family") {
      keywords.unshift("亲子乐园", "海洋馆");
    }
    if (query.groupType === "couple") {
      keywords.unshift("艺术展", "商场");
    }
    if (query.weatherPreference === "indoor") {
      keywords.unshift("商场", "书店");
    }
    const responses = await Promise.all(
      keywords.map((keyword) =>
        fetchAmap("https://restapi.amap.com/v3/place/around", {
          location: formatLngLat(query.anchor.coordinates),
          radius: Math.round(query.maxDistanceKm * 1000),
          keywords: keyword,
          sortrule: "distance",
          offset: 10,
          page: 1,
          extensions: "base",
        }).catch(() => ({ pois: [] }))),
    );

    const pois = responses.flatMap((response) => (Array.isArray((response as { pois?: unknown[] }).pois) ? ((response as { pois: AmapPoi[] }).pois) : []));
    const results = pois.flatMap((poi) => {
      const point = parseLocation(poi.location);
      if (!poi.id || !poi.name || !point) {
        return [];
      }

      const activity: ActivityOption = {
        activityId: `amap-activity-${poi.id}`,
        name: poi.name,
        type: poi.type ?? "activity",
        suitableFor: buildActivityTags(poi),
        durationMinutes: inferActivityDurationMinutes({
          name: poi.name,
          type: poi.type,
          tags: buildActivityTags(poi),
          ambienceTags: [poi.type ?? "activity"],
          sourceText: `${poi.type ?? ""} ${poi.name ?? ""}`,
        }),
        distanceKm: roundDistanceKm(haversineDistanceKm(query.anchor.coordinates, point)),
        coordinates: point,
        address: poi.address,
        city: asString(poi.cityname) ?? query.anchor.city,
        district: poi.adname,
        country: "中国",
        bookingRequired: /博物馆|美术馆|影院|剧场/u.test(poi.type ?? poi.name),
        ambienceTags: [poi.type ?? "activity"],
        ageSuitabilityTags: /乐园|游乐|海洋/u.test(poi.type ?? poi.name) ? ["young-child-friendly"] : ["adult-focused"],
        backupTargetIds: [],
        providerMetadata: {
          provider: "amap",
          sourceId: poi.id,
          sourceType: poi.type,
        },
      };

      return activity.distanceKm <= query.maxDistanceKm ? [activity] : [];
    });

    const unique = Array.from(new Map(results.map((activity) => [activity.activityId, activity])).values())
      .sort((left, right) => scoreActivity(query, right) - scoreActivity(query, left))
      .slice(0, 12);

    for (const activity of unique) {
      this.activityCache.set(activity.activityId, activity);
    }

    return unique;
  }

  async getActivity(activityId: string): Promise<ActivityOption | undefined> {
    return this.activityCache.get(activityId);
  }

  async listRestaurants(query: RestaurantQuery): Promise<RestaurantOption[]> {
    const response = await fetchAmap("https://restapi.amap.com/v3/place/around", {
      location: formatLngLat(query.anchor.coordinates),
      radius: Math.round(query.maxDistanceKm * 1000),
      types: "050000",
      sortrule: "distance",
      offset: 20,
      page: 1,
      extensions: "base",
    });

    const pois = Array.isArray((response as { pois?: unknown[] }).pois) ? ((response as { pois: AmapPoi[] }).pois) : [];
    const results = pois.flatMap((poi) => {
      const point = parseLocation(poi.location);
      if (!poi.id || !poi.name || !point) {
        return [];
      }

      const restaurant: RestaurantOption = {
        restaurantId: `amap-restaurant-${poi.id}`,
        name: poi.name,
        cuisine: poi.type ?? "restaurant",
        dietaryTags: buildRestaurantTags(poi),
        capacityState: "available",
        queueMinutes: 0,
        distanceKm: roundDistanceKm(haversineDistanceKm(query.anchor.coordinates, point)),
        coordinates: point,
        address: poi.address,
        city: asString(poi.cityname) ?? query.anchor.city,
        district: poi.adname,
        country: "中国",
        ambienceTags: [poi.type ?? "restaurant"],
        backupTargetIds: [],
        partySizeLimit: undefined,
        providerMetadata: {
          provider: "amap",
          sourceId: poi.id,
          sourceType: poi.type,
        },
      };

      return restaurant.distanceKm <= query.maxDistanceKm ? [restaurant] : [];
    });

    const unique = Array.from(new Map(results.map((restaurant) => [restaurant.restaurantId, restaurant])).values())
      .sort((left, right) => scoreRestaurant(query, right) - scoreRestaurant(query, left))
      .slice(0, 12);

    for (const restaurant of unique) {
      this.restaurantCache.set(restaurant.restaurantId, restaurant);
    }

    return unique;
  }

  async getRestaurant(restaurantId: string): Promise<RestaurantOption | undefined> {
    return this.restaurantCache.get(restaurantId);
  }

  async findAddOnMerchant(query: AddOnMerchantQuery): Promise<AddOnMerchant | undefined> {
    const keywords = query.addon === "flowers" ? "花店 鲜花 花艺" : "蛋糕店 甜品 烘焙";
    const response = await fetchAmap("https://restapi.amap.com/v3/place/around", {
      location: formatLngLat(query.anchor.coordinates),
      radius: Math.round((query.maxDistanceKm ?? 3) * 1000),
      keywords,
      sortrule: "distance",
      offset: 10,
      page: 1,
      extensions: "base",
    }).catch(() => ({ pois: [] }));

    const pois = Array.isArray((response as { pois?: unknown[] }).pois) ? ((response as { pois: AmapPoi[] }).pois) : [];
    const candidate = pois.find((poi) => poi.id && poi.name && parseLocation(poi.location));
    if (!candidate) {
      return undefined;
    }

    const point = parseLocation(candidate.location)!;
    return {
      addon: query.addon,
      merchantId: `amap-addon-${candidate.id}`,
      name: candidate.name!,
      distanceKm: roundDistanceKm(haversineDistanceKm(query.anchor.coordinates, point)),
      address: candidate.address,
      city: asString(candidate.cityname) ?? query.anchor.city,
      district: candidate.adname,
      country: "中国",
      providerMetadata: {
        provider: "amap",
        sourceId: candidate.id!,
        sourceType: candidate.type ?? (query.addon === "flowers" ? "florist" : "cake_shop"),
      } satisfies ProviderMetadata,
    };
  }

  async getActivityAvailability(activityId: string): Promise<ActivityAvailability | undefined> {
    if (this.activityCache.has(activityId) || storeContainsTarget(activityId, "activity")) {
      return { available: true, queueMinutes: 0, slots: 8, holdSupported: true, holdExpiresInMinutes: 20 };
    }

    return undefined;
  }

  async getRestaurantAvailability(restaurantId: string): Promise<RestaurantAvailability | undefined> {
    if (this.restaurantCache.has(restaurantId) || storeContainsTarget(restaurantId, "meal")) {
      return { available: true, queueRequired: false, referenceId: `amap-${restaurantId}`, queueVolatility: "low", arrivalGraceMinutes: 15 };
    }

    return undefined;
  }

  async getExecutionConfig(actionKey: string): Promise<ExecutionConfig | undefined> {
    const config: Record<string, ExecutionConfig> = {
      reserve_restaurant: { success: true, prefix: "reserve", outcomeCode: "confirmed", retryable: true, blocksReadyToGo: true, degradesPlan: false },
      join_waitlist: { success: true, prefix: "waitlist", outcomeCode: "waitlisted", retryable: true, blocksReadyToGo: false, degradesPlan: true },
      book_activity: { success: true, prefix: "activity", outcomeCode: "confirmed", retryable: true, blocksReadyToGo: true, degradesPlan: false },
      hold_activity_slot: { success: true, prefix: "slot", outcomeCode: "held", retryable: true, blocksReadyToGo: false, degradesPlan: true },
      send_share: { success: true, prefix: "share", outcomeCode: "confirmed", retryable: false, blocksReadyToGo: false, degradesPlan: false },
      "order_addon:cake": { success: true, prefix: "cake", outcomeCode: "confirmed", retryable: false, blocksReadyToGo: false, degradesPlan: false },
      "order_addon:flowers": { success: true, prefix: "flowers", outcomeCode: "confirmed", retryable: false, blocksReadyToGo: false, degradesPlan: false },
      "order_addon:balloons": { success: true, prefix: "balloons", outcomeCode: "confirmed", retryable: false, blocksReadyToGo: false, degradesPlan: false },
      "order_addon:gift": { success: true, prefix: "gift", outcomeCode: "confirmed", retryable: false, blocksReadyToGo: false, degradesPlan: false },
    };

    return config[actionKey];
  }
}

export function getAmapOutingProvider(): OutingProvider {
  return new AmapOutingProvider();
}
