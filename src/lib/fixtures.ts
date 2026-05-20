import availabilityData from "../../fixtures/availability.json" with { type: "json" };
import activitiesData from "../../fixtures/activities.json" with { type: "json" };
import restaurantsData from "../../fixtures/restaurants.json" with { type: "json" };

import {
  activityAvailabilitySchema,
  activityOptionSchema,
  executionConfigSchema,
  restaurantAvailabilitySchema,
  restaurantOptionSchema,
  type ActivityAvailability,
  type ExecutionConfig,
  type RestaurantAvailability,
} from "../domain/itinerary.js";

const activityAvailabilityEntries = Object.entries(availabilityData.activities).map(([key, value]) => [
  key,
  activityAvailabilitySchema.parse(value),
]);
const restaurantAvailabilityEntries = Object.entries(availabilityData.restaurants).map(([key, value]) => [
  key,
  restaurantAvailabilitySchema.parse(value),
]);
const executionConfigEntries = Object.entries(availabilityData.executions).map(([key, value]) => [
  key,
  executionConfigSchema.parse(value),
]);

export const activities = activitiesData.map((item) => activityOptionSchema.parse(item));
export const restaurants = restaurantsData.map((item) => restaurantOptionSchema.parse(item));
export const availability: {
  activities: Record<string, ActivityAvailability>;
  restaurants: Record<string, RestaurantAvailability>;
  executions: Record<string, ExecutionConfig>;
} = {
  activities: Object.fromEntries(activityAvailabilityEntries) as Record<string, ActivityAvailability>,
  restaurants: Object.fromEntries(restaurantAvailabilityEntries) as Record<string, RestaurantAvailability>,
  executions: Object.fromEntries(executionConfigEntries) as Record<string, ExecutionConfig>,
};

export function getActivityAvailability(activityId: string): ActivityAvailability | undefined {
  return availability.activities[activityId];
}

export function getRestaurantAvailability(restaurantId: string): RestaurantAvailability | undefined {
  return availability.restaurants[restaurantId];
}

export function getExecutionConfig(actionKey: string): ExecutionConfig | undefined {
  return availability.executions[actionKey];
}
