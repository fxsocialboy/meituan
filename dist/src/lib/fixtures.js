import availabilityData from "../../fixtures/availability.json" with { type: "json" };
import activitiesData from "../../fixtures/activities.json" with { type: "json" };
import restaurantsData from "../../fixtures/restaurants.json" with { type: "json" };
import { activityAvailabilitySchema, activityOptionSchema, executionConfigSchema, restaurantAvailabilitySchema, restaurantOptionSchema, } from "../domain/itinerary.js";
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
export const availability = {
    activities: Object.fromEntries(activityAvailabilityEntries),
    restaurants: Object.fromEntries(restaurantAvailabilityEntries),
    executions: Object.fromEntries(executionConfigEntries),
};
export function getActivityAvailability(activityId) {
    return availability.activities[activityId];
}
export function getRestaurantAvailability(restaurantId) {
    return availability.restaurants[restaurantId];
}
export function getExecutionConfig(actionKey) {
    return availability.executions[actionKey];
}
