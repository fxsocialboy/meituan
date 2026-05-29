import type { BudgetLevel, MealCategory, OutingMode, QueueTolerance, ResolvedLocation, WeatherPreference } from "../domain/intent.js";
import type {
  ActivityAvailability,
  ActivityOption,
  ExecutionConfig,
  RestaurantAvailability,
  RestaurantOption,
} from "../domain/itinerary.js";

export type LocationResolutionQuery = {
  queryText: string;
};

export type ActivityQuery = {
  anchor: ResolvedLocation;
  groupType: string;
  outingMode: OutingMode;
  maxDistanceKm: number;
  budgetLevel: BudgetLevel;
  weatherPreference: WeatherPreference;
  mobilityNeeds: string[];
  keywords: string[];
  groupSize?: number;
  childAges?: number[];
  queueTolerance?: QueueTolerance;
  mustEndBy?: string;
  pacePreference?: "relaxed" | "balanced" | "packed";
};

export type RestaurantQuery = {
  anchor: ResolvedLocation;
  maxDistanceKm: number;
  groupType: string;
  outingMode: OutingMode;
  dietaryNotes: string[];
  budgetLevel: BudgetLevel;
  weatherPreference: WeatherPreference;
  mobilityNeeds: string[];
  celebrationType: string;
  keywords: string[];
  groupSize?: number;
  childAges?: number[];
  queueTolerance?: QueueTolerance;
  mustEndBy?: string;
  pacePreference?: "relaxed" | "balanced" | "packed";
  mealCategories?: MealCategory[];
};

export interface OutingProvider {
  resolveLocation(query: LocationResolutionQuery): Promise<ResolvedLocation | undefined>;
  listActivities(query: ActivityQuery): Promise<ActivityOption[]>;
  getActivity(activityId: string): Promise<ActivityOption | undefined>;
  listRestaurants(query: RestaurantQuery): Promise<RestaurantOption[]>;
  getRestaurant(restaurantId: string): Promise<RestaurantOption | undefined>;
  getActivityAvailability(activityId: string): Promise<ActivityAvailability | undefined>;
  getRestaurantAvailability(restaurantId: string): Promise<RestaurantAvailability | undefined>;
  getExecutionConfig(actionKey: string): Promise<ExecutionConfig | undefined>;
}
