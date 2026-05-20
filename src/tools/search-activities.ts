import { type ParsedIntent } from "../domain/intent.js";
import { type ActivityOption } from "../domain/itinerary.js";
import { getOutingProvider } from "../providers/index.js";

export async function searchActivities(intent: ParsedIntent): Promise<ActivityOption[]> {
  if (!intent.request.location) {
    throw new Error("Location must be resolved before searching nearby activities.");
  }

  return getOutingProvider().listActivities({
    anchor: intent.request.location,
    groupType: intent.groupProfile.groupType,
    outingMode: intent.outingMode,
    maxDistanceKm: intent.request.maxDistanceKm,
    budgetLevel: intent.request.budgetLevel,
    weatherPreference: intent.request.weatherPreference,
    mobilityNeeds: intent.request.mobilityNeeds,
    keywords: intent.keywords,
    groupSize: intent.groupProfile.adults + intent.groupProfile.children,
    childAges: intent.groupProfile.childAges,
    queueTolerance: intent.request.queueTolerance,
    mustEndBy: intent.request.preferredStartTime,
    pacePreference: intent.groupProfile.children > 0 ? "relaxed" : "balanced",
  });
}
