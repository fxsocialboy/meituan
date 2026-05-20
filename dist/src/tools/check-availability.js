import { getOutingProvider } from "../providers/index.js";
export async function checkActivityAvailability(activityId) {
    return getOutingProvider().getActivityAvailability(activityId);
}
export async function checkRestaurantAvailability(restaurantId) {
    return getOutingProvider().getRestaurantAvailability(restaurantId);
}
