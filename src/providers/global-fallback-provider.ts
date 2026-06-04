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
import { inferRestaurantMealCategories, isQuickSipVenue } from "../agent/meal-preference.js";
import { getVenueProviderConfig } from "../config/env.js";
import { fetchJson } from "../lib/http.js";
import { formatLngLat, haversineDistanceKm, roundDistanceKm } from "../lib/geo.js";
import type { ActivityQuery, AddOnMerchant, AddOnMerchantQuery, LocationResolutionQuery, OutingProvider, RestaurantQuery } from "./types.js";

type NominatimResult = {
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: Record<string, string>;
};

type OverpassElement = {
  id: number;
  type: string;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

function getPoint(element: OverpassElement): { lat: number; lng: number } | undefined {
  if (typeof element.lat === "number" && typeof element.lon === "number") {
    return { lat: element.lat, lng: element.lon };
  }

  if (element.center) {
    return { lat: element.center.lat, lng: element.center.lon };
  }

  return undefined;
}

function dedupeById<T extends { providerMetadata?: { sourceId: string } }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.providerMetadata?.sourceId;
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function guessActivityType(tags: Record<string, string>): string {
  return tags.tourism ?? tags.leisure ?? tags.amenity ?? "activity";
}

function guessRestaurantCuisine(tags: Record<string, string>): string {
  return tags.cuisine ?? tags.amenity ?? "restaurant";
}

function buildActivityTags(tags: Record<string, string>): string[] {
  const base = ["family", "friends", "mixed_group", "budget-medium"];
  const joined = `${tags.tourism ?? ""} ${tags.leisure ?? ""} ${tags.amenity ?? ""} ${tags.name ?? ""}`.toLowerCase();
  if (/(museum|gallery|theatre|cinema|arts_centre|mall|library)/u.test(joined)) {
    base.push("indoor", "date-night", "couple");
  }
  if (/(park|playground|garden|zoo|aquarium|theme_park|sports_centre)/u.test(joined)) {
    base.push("outdoor", "child-friendly");
  }
  if (/(playground|zoo|aquarium|theme_park)/u.test(joined)) {
    base.push("young-child-friendly");
  }
  if (/(mall|library|arts_centre)/u.test(joined)) {
    base.push("accessible", "stroller-friendly", "elder-friendly");
  }
  if (/(park|garden|playground)/u.test(joined)) {
    base.push("budget-low");
  }
  if (!base.includes("indoor") && !base.includes("outdoor")) {
    base.push("flexible");
  }
  return Array.from(new Set(base));
}

function buildRestaurantTags(tags: Record<string, string>): string[] {
  const base = ["family-friendly", "friends", "mixed-group-friendly", "couple-friendly", "budget-medium"];
  const joined = `${tags.amenity ?? ""} ${tags.cuisine ?? ""} ${tags.name ?? ""}`.toLowerCase();
  if (/(cafe|coffee|tea)/u.test(joined)) {
    base.push("dieting-friendly", "date-night", "quiet", "indoor-friendly", "coffee");
  }
  if (/(restaurant|bistro|french|italian|mediterranean)/u.test(joined)) {
    base.push("celebration", "date-night", "indoor-friendly");
  }
  if (/(fast_food|food_court)/u.test(joined)) {
    base.push("budget-low", "quick-meal", "indoor-friendly", "snack");
  }
  if (/(bbq|barbecue|grill)/u.test(joined)) {
    base.push("bbq");
  }
  if (/(hotpot)/u.test(joined)) {
    base.push("hotpot");
  }
  if (/(dessert|bakery|cake)/u.test(joined)) {
    base.push("dessert");
  }
  if (/(mall|hotel|accessible)/u.test(joined)) {
    base.push("accessible", "elder-friendly", "stroller-friendly", "indoor-friendly");
  }
  return Array.from(new Set(base));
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
  if (youngestChild !== undefined && youngestChild <= 10 && (activity.ageSuitabilityTags.includes("young-child-friendly") || activity.suitableFor.includes("child-friendly"))) {
    score += 8;
  }
  return score;
}

function scoreRestaurant(query: RestaurantQuery, restaurant: RestaurantOption): number {
  let score = 100 - restaurant.distanceKm * 8 - restaurant.queueMinutes;
  const mealCategories = inferRestaurantMealCategories(restaurant);
  const requestedCategories = (query.mealCategories ?? []).filter((category) => category !== "unspecified");

  if (query.groupType === "family" && restaurant.dietaryTags.includes("family-friendly")) {
    score += 14;
  }
  if (query.groupType === "couple" && restaurant.dietaryTags.includes("date-night")) {
    score += 14;
  }
  if (query.groupType === "mixed_group" && restaurant.dietaryTags.includes("mixed-group-friendly")) {
    score += 12;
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
  if (query.queueTolerance === "low" && restaurant.queueMinutes > 15) {
    score -= 16;
  }
  for (const need of query.mobilityNeeds) {
    score += restaurant.dietaryTags.includes(need) ? 8 : -10;
  }
  if (query.pacePreference === "relaxed" && restaurant.dietaryTags.includes("quiet")) {
    score += 6;
  }

  if (requestedCategories.length > 0) {
    score += requestedCategories.some((category) => mealCategories.includes(category)) ? 24 : -36;
  }

  if (requestedCategories.some((category) => ["bbq", "hotpot", "western", "chinese", "japanese", "korean", "seafood", "buffet"].includes(category))) {
    score += isQuickSipVenue(restaurant) ? -28 : 10;
  }

  return score;
}

function buildOverpassQuery(anchor: ResolvedLocation, radiusMeters: number, clauses: string[]): string {
  return [
    "[out:json][timeout:25];",
    "(",
    ...clauses.flatMap((clause) => [clause, ""]),
    ");",
    "out center tags 40;",
  ].join("\n").replaceAll("{{lat}}", String(anchor.coordinates.lat)).replaceAll("{{lng}}", String(anchor.coordinates.lng)).replaceAll("{{radius}}", String(radiusMeters));
}

export class GlobalFallbackOutingProvider implements OutingProvider {
  private activityCache = new Map<string, ActivityOption>();

  private restaurantCache = new Map<string, RestaurantOption>();

  async resolveLocation(query: LocationResolutionQuery): Promise<ResolvedLocation | undefined> {
    const config = getVenueProviderConfig();
    const response = await fetchJson(`${config.nominatimBaseUrl}/search`, {
      query: {
        format: "jsonv2",
        limit: 1,
        addressdetails: 1,
        q: query.queryText,
      },
      headers: {
        "User-Agent": "outing-plan-exec/0.1",
        Accept: "application/json",
      },
      timeoutMs: 12000,
    });

    const [first] = Array.isArray(response) ? (response as NominatimResult[]) : [];
    if (!first?.lat || !first.lon) {
      return undefined;
    }

    return {
      queryText: query.queryText,
      displayName: first.display_name ?? query.queryText,
      city: first.address?.city ?? first.address?.town ?? first.address?.county,
      district: first.address?.suburb ?? first.address?.city_district ?? first.address?.county,
      province: first.address?.state,
      country: first.address?.country,
      coordinates: {
        lat: Number(first.lat),
        lng: Number(first.lon),
      },
      provider: "nominatim",
      confidence: 0.8,
      searchRadiusKm: config.defaultSearchRadiusKm,
      source: "geocoded",
    };
  }

  async listActivities(query: ActivityQuery): Promise<ActivityOption[]> {
    const config = getVenueProviderConfig();
    const radiusMeters = Math.round(query.maxDistanceKm * 1000);
    const response = await fetchJson(config.overpassBaseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "outing-plan-exec/0.1",
      },
      body: new URLSearchParams({
        data: buildOverpassQuery(query.anchor, radiusMeters, [
          'node["tourism"~"museum|gallery|aquarium|zoo|attraction"](around:{{radius}},{{lat}},{{lng}});',
          'way["tourism"~"museum|gallery|aquarium|zoo|attraction"](around:{{radius}},{{lat}},{{lng}});',
          'relation["tourism"~"museum|gallery|aquarium|zoo|attraction"](around:{{radius}},{{lat}},{{lng}});',
          'node["leisure"~"park|playground|sports_centre|fitness_centre|water_park"](around:{{radius}},{{lat}},{{lng}});',
          'way["leisure"~"park|playground|sports_centre|fitness_centre|water_park"](around:{{radius}},{{lat}},{{lng}});',
          'relation["leisure"~"park|playground|sports_centre|fitness_centre|water_park"](around:{{radius}},{{lat}},{{lng}});',
          'node["amenity"~"cinema|arts_centre|theatre"](around:{{radius}},{{lat}},{{lng}});',
          'way["amenity"~"cinema|arts_centre|theatre"](around:{{radius}},{{lat}},{{lng}});',
          'relation["amenity"~"cinema|arts_centre|theatre"](around:{{radius}},{{lat}},{{lng}});',
        ]),
      }).toString(),
      timeoutMs: 20000,
    });

    const elements = Array.isArray((response as { elements?: unknown[] }).elements)
      ? ((response as { elements: OverpassElement[] }).elements)
      : [];

    const results = dedupeById(elements.flatMap((element) => {
      const point = getPoint(element);
      const tags = element.tags ?? {};
      const name = tags.name;
      if (!point || !name) {
        return [];
      }

      const activity: ActivityOption = {
        activityId: `osm-activity-${element.type}-${element.id}`,
        name,
        type: guessActivityType(tags),
        suitableFor: buildActivityTags(tags),
        durationMinutes: inferActivityDurationMinutes({
          name,
          type: guessActivityType(tags),
          tags: buildActivityTags(tags),
          ambienceTags: [tags.tourism, tags.leisure, tags.amenity].filter(Boolean) as string[],
          sourceText: `${tags.tourism ?? ""} ${tags.leisure ?? ""} ${tags.amenity ?? ""} ${tags.name ?? ""}`,
        }),
        distanceKm: roundDistanceKm(haversineDistanceKm(query.anchor.coordinates, point)),
        coordinates: point,
        address: tags["addr:street"] ?? query.anchor.displayName,
        city: query.anchor.city,
        district: query.anchor.district,
        country: query.anchor.country,
        bookingRequired: /museum|gallery|cinema|theatre/u.test(guessActivityType(tags)),
        ambienceTags: [tags.tourism, tags.leisure, tags.amenity].filter(Boolean) as string[],
        ageSuitabilityTags: tags.leisure === "playground" ? ["young-child-friendly"] : ["adult-focused"],
        backupTargetIds: [],
        providerMetadata: {
          provider: "overpass",
          sourceId: `activity-${element.type}-${element.id}`,
          sourceType: element.type,
        },
      };

      return activity.distanceKm <= query.maxDistanceKm ? [activity] : [];
    }))
      .sort((left, right) => scoreActivity(query, right) - scoreActivity(query, left))
      .slice(0, 12);

    for (const activity of results) {
      this.activityCache.set(activity.activityId, activity);
    }

    return results;
  }

  async getActivity(activityId: string): Promise<ActivityOption | undefined> {
    return this.activityCache.get(activityId);
  }

  async listRestaurants(query: RestaurantQuery): Promise<RestaurantOption[]> {
    const config = getVenueProviderConfig();
    const radiusMeters = Math.round(query.maxDistanceKm * 1000);
    const response = await fetchJson(config.overpassBaseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "outing-plan-exec/0.1",
      },
      body: new URLSearchParams({
        data: buildOverpassQuery(query.anchor, radiusMeters, [
          'node["amenity"~"restaurant|cafe|fast_food|food_court"](around:{{radius}},{{lat}},{{lng}});',
          'way["amenity"~"restaurant|cafe|fast_food|food_court"](around:{{radius}},{{lat}},{{lng}});',
          'relation["amenity"~"restaurant|cafe|fast_food|food_court"](around:{{radius}},{{lat}},{{lng}});',
        ]),
      }).toString(),
      timeoutMs: 20000,
    });

    const elements = Array.isArray((response as { elements?: unknown[] }).elements)
      ? ((response as { elements: OverpassElement[] }).elements)
      : [];

    const results = dedupeById(elements.flatMap((element) => {
      const point = getPoint(element);
      const tags = element.tags ?? {};
      const name = tags.name;
      if (!point || !name) {
        return [];
      }

      const restaurant: RestaurantOption = {
        restaurantId: `osm-restaurant-${element.type}-${element.id}`,
        name,
        cuisine: guessRestaurantCuisine(tags),
        dietaryTags: buildRestaurantTags(tags),
        capacityState: "available",
        queueMinutes: 0,
        distanceKm: roundDistanceKm(haversineDistanceKm(query.anchor.coordinates, point)),
        coordinates: point,
        address: tags["addr:street"] ?? query.anchor.displayName,
        city: query.anchor.city,
        district: query.anchor.district,
        country: query.anchor.country,
        ambienceTags: [tags.amenity, tags.cuisine].filter(Boolean) as string[],
        backupTargetIds: [],
        partySizeLimit: undefined,
        providerMetadata: {
          provider: "overpass",
          sourceId: `restaurant-${element.type}-${element.id}`,
          sourceType: element.type,
        },
      };

      return restaurant.distanceKm <= query.maxDistanceKm ? [restaurant] : [];
    }))
      .sort((left, right) => scoreRestaurant(query, right) - scoreRestaurant(query, left))
      .slice(0, 12);

    for (const restaurant of results) {
      this.restaurantCache.set(restaurant.restaurantId, restaurant);
    }

    return results;
  }

  async getRestaurant(restaurantId: string): Promise<RestaurantOption | undefined> {
    return this.restaurantCache.get(restaurantId);
  }

  async findAddOnMerchant(query: AddOnMerchantQuery): Promise<AddOnMerchant | undefined> {
    const config = getVenueProviderConfig();
    const radiusMeters = Math.round((query.maxDistanceKm ?? 3) * 1000);
    const clauses = query.addon === "flowers"
      ? [
          'node["shop"="florist"](around:{{radius}},{{lat}},{{lng}});',
          'way["shop"="florist"](around:{{radius}},{{lat}},{{lng}});',
          'relation["shop"="florist"](around:{{radius}},{{lat}},{{lng}});',
        ]
      : [
          'node["shop"~"bakery|pastry"](around:{{radius}},{{lat}},{{lng}});',
          'way["shop"~"bakery|pastry"](around:{{radius}},{{lat}},{{lng}});',
          'relation["shop"~"bakery|pastry"](around:{{radius}},{{lat}},{{lng}});',
          'node["amenity"="cafe"]["cuisine"~"cake|dessert"](around:{{radius}},{{lat}},{{lng}});',
          'way["amenity"="cafe"]["cuisine"~"cake|dessert"](around:{{radius}},{{lat}},{{lng}});',
          'relation["amenity"="cafe"]["cuisine"~"cake|dessert"](around:{{radius}},{{lat}},{{lng}});',
        ];

    const response = await fetchJson(config.overpassBaseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "outing-plan-exec/0.1",
      },
      body: new URLSearchParams({
        data: buildOverpassQuery(query.anchor, radiusMeters, clauses),
      }).toString(),
      timeoutMs: 20000,
    }).catch(() => ({ elements: [] }));

    const elements = Array.isArray((response as { elements?: unknown[] }).elements)
      ? ((response as { elements: OverpassElement[] }).elements)
      : [];
    const candidate = elements.find((element) => getPoint(element) && element.tags?.name);
    if (!candidate) {
      return undefined;
    }

    const point = getPoint(candidate)!;
    const tags = candidate.tags ?? {};
    return {
      addon: query.addon,
      merchantId: `osm-addon-${candidate.type}-${candidate.id}`,
      name: tags.name!,
      distanceKm: roundDistanceKm(haversineDistanceKm(query.anchor.coordinates, point)),
      address: tags["addr:street"] ?? query.anchor.displayName,
      city: query.anchor.city,
      district: query.anchor.district,
      country: query.anchor.country,
      providerMetadata: {
        provider: "overpass",
        sourceId: `addon-${candidate.type}-${candidate.id}`,
        sourceType: tags.shop ?? tags.amenity ?? (query.addon === "flowers" ? "florist" : "cake_shop"),
      } satisfies ProviderMetadata,
    };
  }

  async getActivityAvailability(activityId: string): Promise<ActivityAvailability | undefined> {
    return this.activityCache.has(activityId)
      ? { available: true, queueMinutes: 0, slots: 12, holdSupported: false, holdExpiresInMinutes: 0 }
      : undefined;
  }

  async getRestaurantAvailability(restaurantId: string): Promise<RestaurantAvailability | undefined> {
    return this.restaurantCache.has(restaurantId)
      ? { available: true, queueRequired: false, referenceId: `osm-${restaurantId}`, queueVolatility: "low", arrivalGraceMinutes: 15 }
      : undefined;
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

export function getGlobalFallbackOutingProvider(): OutingProvider {
  return new GlobalFallbackOutingProvider();
}
