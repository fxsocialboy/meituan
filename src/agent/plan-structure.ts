import { inferActivityDurationProfile, type ActivityDurationKind } from "./activity-duration.js";
import { type ParsedIntent } from "../domain/intent.js";
import { type ActivityOption } from "../domain/itinerary.js";

export type PlanStructureTemplate =
  | "single_activity_then_meal"
  | "long_activity_then_meal"
  | "two_activities_then_meal"
  | "activity_meal_activity";

export type PlanStructureDecision = {
  template: PlanStructureTemplate;
  reason: string;
  wantsMultipleActivities: boolean;
  primaryActivityKind?: ActivityDurationKind;
  primaryActivityStrategy: "fixed" | "stretch" | "pair_with_second_activity";
};

function includesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function buildPreferenceText(intent: ParsedIntent): string {
  return [
    intent.request.rawText,
    ...intent.request.softPreferences,
    ...intent.request.hardConstraints,
    ...intent.keywords,
  ]
    .join(" ")
    .toLowerCase();
}

export function detectMultipleActivitiesPreference(intent: ParsedIntent): boolean {
  const text = buildPreferenceText(intent);

  return includesAny(text, [
    /多安排几个活动/u,
    /行程丰富一点/u,
    /不要太单一/u,
    /多逛几个地方/u,
    /多玩一会/u,
    /吃完饭后再/u,
    /饭后再/u,
    /再逛一下/u,
    /再去/u,
    /another stop/iu,
    /multiple activities/iu,
    /more than one activity/iu,
  ]);
}

function detectStrongMultipleActivitiesPreference(intent: ParsedIntent): boolean {
  const text = buildPreferenceText(intent);

  return includesAny(text, [
    /多安排几个活动/u,
    /多逛几个地方/u,
    /multiple activities/iu,
    /more than one activity/iu,
    /another stop/iu,
  ]);
}

function prefersPostMealActivity(intent: ParsedIntent): boolean {
  const text = buildPreferenceText(intent);
  return includesAny(text, [/吃完饭后再/u, /饭后再/u, /吃饭之后再/u, /after.*meal.*again/iu]);
}

function getPrimaryActivityKind(intent: ParsedIntent, activities: ActivityOption[]): ActivityDurationKind | undefined {
  const explicit = intent.request.activityCategories.find((category) => category !== "unspecified");

  if (explicit) {
    switch (explicit) {
      case "movie":
        return "movie";
      case "ktv":
        return "ktv";
      case "museum":
      case "exhibition":
        return "museum_exhibition";
      case "walk":
      case "citywalk":
      case "outdoor_sightseeing":
        return "citywalk";
      case "mall":
      case "shopping":
      case "arcade":
        return "arcade_mall_entertainment";
      case "park":
        return "park";
      case "tea_house":
        return "tea_house";
      case "performance":
        return "performance";
      case "sports":
        return "sports";
      case "playground":
      case "indoor_play":
        return "playground_theme_park";
      default:
        break;
    }
  }

  const topCandidate = activities[0];
  if (!topCandidate) {
    return undefined;
  }

  return inferActivityDurationProfile({
    name: topCandidate.name,
    type: topCandidate.type,
    suitableFor: topCandidate.suitableFor,
    ambienceTags: topCandidate.ambienceTags,
    sourceText: `${topCandidate.type} ${topCandidate.name}`,
  }).kind;
}

function isRigidKind(kind?: ActivityDurationKind): boolean {
  return kind === "movie" || kind === "performance";
}

function isHighElasticKind(kind?: ActivityDurationKind): boolean {
  return kind === "ktv" || kind === "citywalk" || kind === "park" || kind === "arcade_mall_entertainment";
}

function isStretchFriendlyKind(kind?: ActivityDurationKind): boolean {
  return isHighElasticKind(kind) || kind === "museum_exhibition" || kind === "workshop" || kind === "tea_house";
}

export function selectPlanStructure(intent: ParsedIntent, activities: ActivityOption[]): PlanStructureDecision {
  const durationHours = intent.request.durationHours ?? 5;
  const wantsMultipleActivities = detectMultipleActivitiesPreference(intent);
  const strongMultipleActivities = detectStrongMultipleActivitiesPreference(intent);
  const primaryActivityKind = getPrimaryActivityKind(intent, activities);
  const postMealActivity = prefersPostMealActivity(intent);
  const rigidKind = isRigidKind(primaryActivityKind);
  const stretchFriendlyKind = isStretchFriendlyKind(primaryActivityKind);
  const highElasticKind = isHighElasticKind(primaryActivityKind);

  if (postMealActivity && strongMultipleActivities && durationHours >= 6.5) {
    return {
      template: "activity_meal_activity",
      reason: "Only a long outing window plus an explicit strong follow-up request should expand into a post-meal activity structure.",
      wantsMultipleActivities,
      primaryActivityKind,
      primaryActivityStrategy: rigidKind ? "pair_with_second_activity" : "stretch",
    };
  }

  if (durationHours <= 4) {
    return {
      template: "single_activity_then_meal",
      reason: "Short outing window should stay on a compact single-activity structure.",
      wantsMultipleActivities,
      primaryActivityKind,
      primaryActivityStrategy: rigidKind ? "fixed" : "stretch",
    };
  }

  if (durationHours <= 6) {
    if (rigidKind) {
      return {
        template: "single_activity_then_meal",
        reason: "A rigid main activity should stay as the stable mainline in a medium outing window.",
        wantsMultipleActivities,
        primaryActivityKind,
        primaryActivityStrategy: "fixed",
      };
    }

    if (stretchFriendlyKind) {
      return {
        template: "long_activity_then_meal",
        reason: wantsMultipleActivities
          ? "Even with a richer preference, a medium outing window should first stabilize around one stretch-friendly main activity."
          : "The core activity can absorb a medium outing window as a longer main stop.",
        wantsMultipleActivities,
        primaryActivityKind,
        primaryActivityStrategy: "stretch",
      };
    }

    return {
      template: "single_activity_then_meal",
      reason: "A medium outing window should default to one main activity plus one main meal before considering richer structures.",
      wantsMultipleActivities,
      primaryActivityKind,
      primaryActivityStrategy: "fixed",
    };
  }

  if (strongMultipleActivities && durationHours >= 6.5 && !rigidKind) {
    return {
      template: postMealActivity ? "activity_meal_activity" : "two_activities_then_meal",
      reason: "Only a long outing window plus a strong multi-activity request should expand into a richer structure.",
      wantsMultipleActivities,
      primaryActivityKind,
      primaryActivityStrategy: "stretch",
    };
  }

  if (highElasticKind) {
    return {
      template: "long_activity_then_meal",
      reason: "Long outing window and a highly elastic core activity favor a long-activity structure.",
      wantsMultipleActivities,
      primaryActivityKind,
      primaryActivityStrategy: "stretch",
    };
  }

  if (rigidKind) {
    return {
      template: "single_activity_then_meal",
      reason: "Even in a longer outing window, a rigid core activity should stay on a stable single-mainline structure first.",
      wantsMultipleActivities,
      primaryActivityKind,
      primaryActivityStrategy: "fixed",
    };
  }

  return {
    template: "long_activity_then_meal",
    reason: "Default long-window strategy is to center the outing on one longer primary activity.",
    wantsMultipleActivities,
    primaryActivityKind,
    primaryActivityStrategy: stretchFriendlyKind ? "stretch" : "fixed",
  };
}
