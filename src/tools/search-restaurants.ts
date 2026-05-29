import { type ParsedIntent } from "../domain/intent.js";
import { type RestaurantOption } from "../domain/itinerary.js";
import { getOutingProvider } from "../providers/index.js";

export async function searchRestaurants(intent: ParsedIntent): Promise<RestaurantOption[]> {
  if (!intent.request.location) {
    throw new Error("Location must be resolved before searching nearby restaurants.");
  }

  return getOutingProvider().listRestaurants({
    anchor: intent.request.location,
    maxDistanceKm: intent.request.maxDistanceKm,
    groupType: intent.groupProfile.groupType,
    outingMode: intent.outingMode,
    dietaryNotes: intent.groupProfile.dietaryNotes,
    budgetLevel: intent.request.budgetLevel,
    weatherPreference: intent.request.weatherPreference,
    mobilityNeeds: intent.request.mobilityNeeds,
    celebrationType: intent.request.celebrationType,
    keywords: intent.keywords,
    groupSize: intent.groupProfile.adults + intent.groupProfile.children,
    childAges: intent.groupProfile.childAges,
    queueTolerance: intent.request.queueTolerance,
    mustEndBy: intent.request.preferredStartTime,
    pacePreference: intent.groupProfile.children > 0 ? "relaxed" : "balanced",
    mealCategories: intent.request.mealCategories,
  });
}
