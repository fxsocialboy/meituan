import { getOutingProvider } from "../providers/index.js";

export async function checkActivityAvailability(activityId: string) {
  return getOutingProvider().getActivityAvailability(activityId);
}

export async function checkRestaurantAvailability(restaurantId: string) {
  return getOutingProvider().getRestaurantAvailability(restaurantId);
}
