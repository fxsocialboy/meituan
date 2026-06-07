import { type ParsedIntent } from "../domain/intent.js";
import { type ActivityOption, type RestaurantOption } from "../domain/itinerary.js";
import {
  getRequestedMealCategories,
  isQuickSipVenue,
  restaurantMatchesRequestedMeals,
  wantsSubstantiveMeal,
} from "../agent/meal-preference.js";

export type FitCheckResult = {
  passed: boolean;
  reasons: string[];
};

function activityHasTag(activity: ActivityOption, tag: string): boolean {
  return activity.suitableFor.includes(tag);
}

function restaurantHasTag(restaurant: RestaurantOption, tag: string): boolean {
  return restaurant.dietaryTags.includes(tag);
}

function isHardMobilityNeed(need: string): boolean {
  return need === "elder-friendly" || need === "accessible";
}

export function checkActivityFit(intent: ParsedIntent, activity: ActivityOption): FitCheckResult {
  const reasons: string[] = [];
  const groupSize = intent.groupProfile.adults + intent.groupProfile.children;
  const youngestChild = intent.groupProfile.childAges.length ? Math.min(...intent.groupProfile.childAges) : undefined;

  if (!intent.request.location) {
    return { passed: false, reasons: ["location must be resolved before checking nearby activity fit"] };
  }

  if (activity.distanceKm > intent.request.maxDistanceKm) {
    return { passed: false, reasons: ["activity is too far away"] };
  }

  if (!activityHasTag(activity, intent.groupProfile.groupType) && !activityHasTag(activity, intent.outingMode)) {
    return { passed: false, reasons: ["activity does not match group type"] };
  }

  if (intent.request.weatherPreference === "indoor" && !activityHasTag(activity, "indoor")) {
    return { passed: false, reasons: ["activity is not suitable for an indoor plan"] };
  }

  if (intent.request.weatherPreference === "outdoor" && !activityHasTag(activity, "outdoor")) {
    return { passed: false, reasons: ["activity is not suitable for an outdoor plan"] };
  }

  if (!activityHasTag(activity, `budget-${intent.request.budgetLevel}`) && intent.request.budgetLevel !== "high") {
    return { passed: false, reasons: ["activity does not fit the budget"] };
  }

  for (const need of intent.request.mobilityNeeds) {
    if (isHardMobilityNeed(need) && !activityHasTag(activity, need)) {
      return { passed: false, reasons: [`activity does not support ${need}`] };
    }
  }

  if (intent.groupProfile.groupType === "family" && !activityHasTag(activity, "child-friendly")) {
    return { passed: false, reasons: ["activity is not child-friendly"] };
  }

  if (intent.groupProfile.groupType === "couple" && !activityHasTag(activity, "date-night")) {
    return { passed: false, reasons: ["activity does not fit a date outing"] };
  }

  if (youngestChild !== undefined && youngestChild <= 3 && !activity.ageSuitabilityTags.includes("toddler-friendly")) {
    return { passed: false, reasons: ["activity is not suitable for toddlers"] };
  }

  if (youngestChild !== undefined && youngestChild >= 4 && youngestChild <= 10) {
    if (!activity.ageSuitabilityTags.includes("young-child-friendly") && !activityHasTag(activity, "child-friendly")) {
      return { passed: false, reasons: ["activity is not a strong fit for young children"] };
    }
  }

  if (intent.groupProfile.groupType === "mixed_group") {
    const needsSharedAccessibility = intent.request.mobilityNeeds.includes("elder-friendly") || intent.request.mobilityNeeds.includes("accessible");
    if (needsSharedAccessibility && !activity.ageSuitabilityTags.includes("elder-friendly") && !activityHasTag(activity, "elder-friendly")) {
      return { passed: false, reasons: ["activity does not work well for a mixed group with elder needs"] };
    }
  }

  reasons.push(`${activity.type} matches ${intent.groupProfile.groupType} outing`);

  if (intent.groupProfile.groupType === "family") {
    reasons.push(
      youngestChild !== undefined && youngestChild <= 5 ? `comfortable for a ${youngestChild}-year-old child` : "family-friendly pacing for kids",
    );
    if (intent.request.mobilityNeeds.includes("stroller-friendly")) {
      reasons.push(
        activityHasTag(activity, "stroller-friendly")
          ? "stroller access is supported"
          : "stroller access is not fully confirmed",
      );
    }
  }

  if (intent.groupProfile.groupType === "friends") {
    reasons.push(`works for a ${groupSize}-person social group`);
  }

  if (intent.groupProfile.groupType === "couple") {
    reasons.push(activity.ambienceTags.includes("romantic") ? "supports a romantic date atmosphere" : "supports a relaxed date atmosphere");
  }

  if (intent.groupProfile.groupType === "mixed_group") {
    reasons.push("works for adults, kids, and elders together");
  }

  if (intent.request.weatherPreference !== "flexible") {
    reasons.push(`${intent.request.weatherPreference} preference is satisfied`);
  }

  if (activity.bookingRequired) {
    reasons.push("can be locked in before leaving home");
  }

  reasons.push(`${intent.request.budgetLevel} budget fit`);

  return { passed: true, reasons };
}

export function checkRestaurantFit(intent: ParsedIntent, restaurant: RestaurantOption): FitCheckResult {
  const reasons: string[] = [];
  const groupSize = intent.groupProfile.adults + intent.groupProfile.children;
  const youngestChild = intent.groupProfile.childAges.length ? Math.min(...intent.groupProfile.childAges) : undefined;
  const requestedMealCategories = getRequestedMealCategories(intent);

  if (!intent.request.location) {
    return { passed: false, reasons: ["location must be resolved before checking nearby restaurant fit"] };
  }

  if (restaurant.distanceKm > intent.request.maxDistanceKm) {
    return { passed: false, reasons: ["restaurant is too far away"] };
  }

  if (restaurant.partySizeLimit && groupSize > restaurant.partySizeLimit) {
    return { passed: false, reasons: ["restaurant cannot seat this group size"] };
  }

  if (intent.groupProfile.groupType === "family" && !restaurantHasTag(restaurant, "family-friendly")) {
    return { passed: false, reasons: ["restaurant is not family-friendly"] };
  }

  if (intent.groupProfile.groupType === "friends" && !restaurantHasTag(restaurant, "friends")) {
    return { passed: false, reasons: ["restaurant does not fit a friend gathering"] };
  }

  if (intent.groupProfile.groupType === "couple" && !restaurantHasTag(restaurant, "couple-friendly")) {
    return { passed: false, reasons: ["restaurant does not fit a couple outing"] };
  }

  if (intent.groupProfile.groupType === "mixed_group" && !restaurantHasTag(restaurant, "mixed-group-friendly")) {
    return { passed: false, reasons: ["restaurant does not fit a mixed-group outing"] };
  }

  if (!restaurantHasTag(restaurant, `budget-${intent.request.budgetLevel}`) && intent.request.budgetLevel !== "high") {
    return { passed: false, reasons: ["restaurant does not fit the budget"] };
  }

  if (requestedMealCategories.length > 0 && !restaurantMatchesRequestedMeals(intent, restaurant)) {
    return { passed: false, reasons: ["restaurant does not match the requested meal style"] };
  }

  for (const need of intent.request.mobilityNeeds) {
    if (isHardMobilityNeed(need) && !restaurantHasTag(restaurant, need)) {
      return { passed: false, reasons: [`restaurant does not support ${need}`] };
    }
  }

  if (intent.groupProfile.dietaryNotes.includes("dieting-friendly")) {
    if (!restaurantHasTag(restaurant, "dieting-friendly")) {
      return { passed: false, reasons: ["restaurant does not support dieting-friendly options"] };
    }

    reasons.push("supports dieting-friendly dishes");
  }

  if (intent.request.celebrationType !== "none") {
    if (!restaurantHasTag(restaurant, "celebration")) {
      return { passed: false, reasons: ["restaurant is not suitable for celebration requests"] };
    }

    reasons.push(`${intent.request.celebrationType} friendly`);
  }

  if (intent.request.weatherPreference === "indoor" && !restaurantHasTag(restaurant, "indoor-friendly")) {
    reasons.push("restaurant may be less convenient for an indoor-first outing");
  }

  if (intent.request.queueTolerance === "low" && restaurant.queueMinutes > 15) {
    return { passed: false, reasons: ["restaurant queue is too long for a low-tolerance outing"] };
  }

  if (youngestChild !== undefined && youngestChild <= 5 && restaurant.queueMinutes > 20) {
    return { passed: false, reasons: ["restaurant queue is too long for a young child"] };
  }

  if (wantsSubstantiveMeal(intent) && isQuickSipVenue(restaurant)) {
    return { passed: false, reasons: ["restaurant is too light for the requested main meal"] };
  }

  if (intent.groupProfile.groupType === "family") {
    reasons.push(youngestChild !== undefined ? `easy to handle with a ${youngestChild}-year-old child` : "family-friendly seating and pacing");
    if (intent.request.mobilityNeeds.includes("stroller-friendly")) {
      reasons.push(
        restaurantHasTag(restaurant, "stroller-friendly")
          ? "stroller access is supported"
          : "stroller access is not fully confirmed",
      );
    }
  }

  if (intent.groupProfile.groupType === "couple") {
    reasons.push(restaurant.ambienceTags.includes("romantic") ? "fits a romantic date-night meal" : "fits a date-night meal");
  }

  if (intent.groupProfile.groupType === "friends") {
    reasons.push(`works for a ${groupSize}-person social dinner`);
  }

  if (intent.groupProfile.groupType === "mixed_group") {
    reasons.push("comfortable for different ages and preferences");
  }

  if (restaurant.queueMinutes <= 10) {
    reasons.push("low-friction arrival with short queue pressure");
  }

  if (requestedMealCategories.length > 0) {
    reasons.push(`matches requested meal style: ${requestedMealCategories.join(", ")}`);
  }

  if (wantsSubstantiveMeal(intent) && !isQuickSipVenue(restaurant)) {
    reasons.push("supports a substantive sit-down meal");
  }

  reasons.push(`${restaurant.cuisine} option matches the group`);
  reasons.push(`${intent.request.budgetLevel} budget fit`);
  return { passed: true, reasons };
}
