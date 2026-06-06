import { type ParsedIntent } from "../domain/intent.js";
import {
  type ActivityOption,
  type PlanCandidate,
  type PlanStep,
  type RestaurantOption,
} from "../domain/itinerary.js";
import {
  preJudgeEvidenceSchema,
  type PreJudgeDurationFit,
  type PreJudgeEvidence,
  type PreJudgeFallbackCoverage,
  type PreJudgeFitBand,
  type PreJudgeRiskLevel,
} from "../domain/plan-prejudge.js";
import { estimateTravelMinutesBetweenPoints } from "../lib/geo.js";
import { getOutingProvider } from "../providers/index.js";
import { checkActivityAvailability, checkRestaurantAvailability } from "../tools/check-availability.js";
import { checkActivityFit, checkRestaurantFit } from "../tools/check-fit.js";
import { checkQueue } from "../tools/check-queue.js";
import { resolveRequestedTimeBudget } from "./time-budget.js";

function getGroupSize(intent: ParsedIntent): number {
  return intent.groupProfile.adults + intent.groupProfile.children;
}

function findStep(plan: PlanCandidate, stepType: PlanStep["stepType"]): PlanStep | undefined {
  return plan.steps.find((step) => step.stepType === stepType);
}

async function getActivityForPlan(plan: PlanCandidate): Promise<ActivityOption | undefined> {
  const step = findStep(plan, "activity");
  if (!step) {
    return undefined;
  }

  return getOutingProvider().getActivity(step.targetId).catch(() => undefined);
}

async function getRestaurantForPlan(plan: PlanCandidate): Promise<RestaurantOption | undefined> {
  const step = findStep(plan, "meal");
  if (!step) {
    return undefined;
  }

  return getOutingProvider().getRestaurant(step.targetId).catch(() => undefined);
}

function resolveMissingCoreSteps(plan: PlanCandidate): boolean {
  return !findStep(plan, "activity") || !findStep(plan, "meal");
}

function resolveDurationFit(intent: ParsedIntent, plan: PlanCandidate): PreJudgeDurationFit {
  const budget = resolveRequestedTimeBudget(intent);
  const firstStep = plan.steps[0];
  const lastStep = plan.steps.at(-1);

  if (!budget.targetMinutes || !firstStep || !lastStep) {
    return "unknown";
  }

  const start = firstStep.startTime.split(":").map(Number);
  const end = lastStep.endTime.split(":").map(Number);
  const actualMinutes = (end[0] * 60 + end[1]) - (start[0] * 60 + start[1]);
  const targetMinutes = budget.targetMinutes;
  const lowerBound = budget.minAcceptableMinutes ?? targetMinutes;
  const upperBound = budget.maxAcceptableMinutes ?? targetMinutes;

  if (actualMinutes >= lowerBound && actualMinutes <= upperBound) {
    return "good";
  }

  const delta = actualMinutes - targetMinutes;

  if (delta < -45) {
    return "short";
  }

  if (delta > 45) {
    return "long";
  }

  return "good";
}

function resolveQueueRiskLevel(intent: ParsedIntent, restaurant: RestaurantOption, queueRequired?: boolean): PreJudgeRiskLevel {
  const queue = checkQueue(restaurant.queueMinutes, queueRequired);

  if (!queue.queueRequired || queue.queueMinutes <= 5) {
    return "low";
  }

  if (intent.request.queueTolerance === "low") {
    return queue.queueMinutes > 15 ? "high" : "medium";
  }

  if (intent.groupProfile.children > 0 && queue.queueMinutes > 20) {
    return "high";
  }

  if (queue.queueMinutes > 25) {
    return "high";
  }

  if (queue.queueMinutes > 10) {
    return "medium";
  }

  return "low";
}

function resolveTransferRiskLevel(intent: ParsedIntent, activity: ActivityOption, restaurant: RestaurantOption): PreJudgeRiskLevel {
  const transferMinutes = estimateTravelMinutesBetweenPoints(
    activity.coordinates,
    restaurant.coordinates,
    intent.request.transitPreference,
  ) + (intent.groupProfile.children > 0 ? 4 : 0) + (intent.request.mobilityNeeds.length ? 4 : 0);

  if (transferMinutes > 24) {
    return "high";
  }

  if (transferMinutes > 16) {
    return "medium";
  }

  return "low";
}

function resolveDistanceFit(intent: ParsedIntent, activity?: ActivityOption, restaurant?: RestaurantOption): PreJudgeFitBand {
  if (!activity || !restaurant) {
    return "unknown";
  }

  const maxDistance = Math.max(activity.distanceKm, restaurant.distanceKm);

  if (maxDistance > intent.request.maxDistanceKm) {
    return "bad";
  }

  if (maxDistance > intent.request.maxDistanceKm * 0.8) {
    return "borderline";
  }

  return "good";
}

function resolveChildFit(intent: ParsedIntent, activity?: ActivityOption): PreJudgeFitBand {
  if (intent.groupProfile.children === 0) {
    return "unknown";
  }

  if (!activity) {
    return "unknown";
  }

  const youngestChild = intent.groupProfile.childAges.length ? Math.min(...intent.groupProfile.childAges) : undefined;

  if (youngestChild !== undefined && youngestChild <= 3) {
    return activity.ageSuitabilityTags.includes("toddler-friendly") ? "good" : "bad";
  }

  if (youngestChild !== undefined && youngestChild <= 10) {
    return activity.ageSuitabilityTags.includes("young-child-friendly") || activity.suitableFor.includes("child-friendly")
      ? "good"
      : "borderline";
  }

  return activity.suitableFor.includes("child-friendly") ? "good" : "borderline";
}

function resolveDietaryFit(intent: ParsedIntent, restaurant?: RestaurantOption): PreJudgeFitBand {
  if (!intent.groupProfile.dietaryNotes.length) {
    return "unknown";
  }

  if (!restaurant) {
    return "unknown";
  }

  if (intent.groupProfile.dietaryNotes.includes("dieting-friendly")) {
    return restaurant.dietaryTags.includes("dieting-friendly") ? "good" : "bad";
  }

  return "borderline";
}

function resolveSocialFit(intent: ParsedIntent, activity?: ActivityOption, restaurant?: RestaurantOption): PreJudgeFitBand {
  if (!activity || !restaurant) {
    return "unknown";
  }

  const activityFit = checkActivityFit(intent, activity).passed;
  const restaurantFit = checkRestaurantFit(intent, restaurant).passed;

  if (activityFit && restaurantFit) {
    return "good";
  }

  if (activityFit || restaurantFit) {
    return "borderline";
  }

  return "bad";
}

function resolveFallbackCoverage(
  plan: PlanCandidate,
  activity?: ActivityOption,
  restaurant?: RestaurantOption,
): PreJudgeFallbackCoverage {
  const fallbackSignals = [
    plan.fallbackStrategySummary.length > 0,
    Boolean(activity?.backupTargetIds.length),
    Boolean(restaurant?.backupTargetIds.length),
  ].filter(Boolean).length;

  if (fallbackSignals >= 2) {
    return "good";
  }

  if (fallbackSignals === 1) {
    return "weak";
  }

  return "none";
}

function collectHardConstraintViolations(
  intent: ParsedIntent,
  plan: PlanCandidate,
  activity?: ActivityOption,
  restaurant?: RestaurantOption,
): string[] {
  const violations: string[] = [];

  if (resolveMissingCoreSteps(plan)) {
    violations.push("missing_core_steps");
  }

  if (activity && !checkActivityFit(intent, activity).passed) {
    violations.push("activity_fit_failed");
  }

  if (restaurant && !checkRestaurantFit(intent, restaurant).passed) {
    violations.push("restaurant_fit_failed");
  }

  if (resolveDistanceFit(intent, activity, restaurant) === "bad") {
    violations.push("distance_constraint_failed");
  }

  if (resolveChildFit(intent, activity) === "bad") {
    violations.push("child_fit_failed");
  }

  if (resolveDietaryFit(intent, restaurant) === "bad") {
    violations.push("dietary_fit_failed");
  }

  return violations;
}

export async function buildPreJudgeEvidence(intent: ParsedIntent, plan: PlanCandidate): Promise<PreJudgeEvidence> {
  const [activity, restaurant] = await Promise.all([getActivityForPlan(plan), getRestaurantForPlan(plan)]);
  const missingCoreSteps = resolveMissingCoreSteps(plan);

  const [activityAvailability, restaurantAvailability] = await Promise.all([
    activity ? checkActivityAvailability(activity.activityId).catch(() => undefined) : Promise.resolve(undefined),
    restaurant ? checkRestaurantAvailability(restaurant.restaurantId).catch(() => undefined) : Promise.resolve(undefined),
  ]);

  const hardConstraintViolations = collectHardConstraintViolations(intent, plan, activity, restaurant);

  return preJudgeEvidenceSchema.parse({
    planId: plan.planId,
    hardConstraintViolations,
    missingCoreSteps,
    activityAvailable: Boolean(activityAvailability?.available),
    restaurantAvailable: Boolean(restaurantAvailability?.available),
    queueRiskLevel: restaurant ? resolveQueueRiskLevel(intent, restaurant, restaurantAvailability?.queueRequired) : "high",
    transferRiskLevel: activity && restaurant ? resolveTransferRiskLevel(intent, activity, restaurant) : "high",
    durationFit: resolveDurationFit(intent, plan),
    distanceFit: resolveDistanceFit(intent, activity, restaurant),
    childFit: resolveChildFit(intent, activity),
    dietaryFit: resolveDietaryFit(intent, restaurant),
    socialFit: resolveSocialFit(intent, activity, restaurant),
    fallbackCoverage: resolveFallbackCoverage(plan, activity, restaurant),
  });
}

export async function buildPreJudgeEvidenceBatch(intent: ParsedIntent, plans: PlanCandidate[]): Promise<PreJudgeEvidence[]> {
  return Promise.all(plans.map((plan) => buildPreJudgeEvidence(intent, plan)));
}

export const __planPrejudgeInternals = {
  collectHardConstraintViolations,
  getGroupSize,
  resolveChildFit,
  resolveDietaryFit,
  resolveDistanceFit,
  resolveDurationFit,
  resolveFallbackCoverage,
  resolveMissingCoreSteps,
  resolveQueueRiskLevel,
  resolveSocialFit,
  resolveTransferRiskLevel,
};
