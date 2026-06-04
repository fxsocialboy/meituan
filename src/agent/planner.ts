import { getRelevantHistory } from "./history-query.js";
import { applyWeatherActivityBias } from "./activity-weather-ranking.js";
import { getSuggestedMealDurationMinutes, hasExplicitMealPreference, isQuickSipVenue, wantsSubstantiveMeal } from "./meal-preference.js";
import { savePlans, savePreferenceSnapshot } from "./plan-store.js";
import { applyPreferenceDefaults, buildPreferenceSummary } from "./preference-engine.js";
import { buildShareMessage } from "./share-message.js";
import { resolveActivityPlanningBias } from "./weather-activity-bias.js";
import { buildWeatherQueryWindow } from "./weather-query-window.js";
import { runPlanningAgent } from "./planning-agent.js";
import { type PlannerFeedback } from "../domain/plan-judgement.js";
import { getWeatherPlanningContext, resolveEffectiveWeatherPreference, type WeatherPlanningContext } from "../tools/get-weather.js";
import { type ClarificationField, type ParsedIntent } from "../domain/intent.js";
import {
  planCandidateSchema,
  type ActivityOption,
  type OperationalRiskLevel,
  type PlanCandidate,
  type PlanStep,
  type RestaurantOption,
} from "../domain/itinerary.js";
import { estimateTravelMinutesBetweenPoints, haversineDistanceKm, roundDistanceKm } from "../lib/geo.js";
import { getOutingProvider } from "../providers/index.js";
import { checkActivityAvailability, checkRestaurantAvailability } from "../tools/check-availability.js";
import { checkActivityFit, checkRestaurantFit } from "../tools/check-fit.js";
import { checkQueue } from "../tools/check-queue.js";
import { searchActivities } from "../tools/search-activities.js";
import { searchRestaurants } from "../tools/search-restaurants.js";

type DraftPlanStep = {
  stepType: "activity" | "meal" | "add_on";
  targetId: string;
  startTime: string;
  endTime: string;
  notes: string[];
};

type EvaluatedDraftPlan = {
  title: string;
  steps: PlanStep[];
  score: number;
  reservationNeeded: boolean;
  rationale: string;
  fitSummary: string[];
  recommendedAddOns: Array<"cake" | "flowers" | "balloons" | "gift">;
  executionPreview: string[];
  executionReminders: string[];
  shareMessage: string;
  notes: string[];
  pressureNotes: string[];
  operationalRiskLevel: OperationalRiskLevel;
  fallbackStrategySummary: string[];
  readyToGoChecklist: string[];
  executionPolicySummary: string[];
};

type PlanTimeline = {
  activityStart: string;
  activityEnd: string;
  transitStart: string;
  transitEnd: string;
  mealStart: string;
  mealEnd: string;
  extraStart?: string;
  extraEnd?: string;
  transitMinutes: number;
  queueBufferMinutes: number;
};

type OperationalSignals = {
  activity: ActivityOption;
  restaurant: RestaurantOption;
  activityAvailability: Awaited<ReturnType<typeof checkActivityAvailability>>;
  restaurantAvailability: Awaited<ReturnType<typeof checkRestaurantAvailability>>;
  queue: ReturnType<typeof checkQueue>;
  transitMinutes: number;
  handoffMinutes: number;
  totalPlanMinutes: number;
  targetPlanMinutes: number;
  pressureNotes: string[];
  penalty: number;
  operationalRiskLevel: OperationalRiskLevel;
};

type CandidateCatalog = {
  activitiesById: Map<string, ActivityOption>;
  restaurantsById: Map<string, RestaurantOption>;
};

function parseClock(value: string): number {
  const [hours, minutes] = value.split(":").map((part) => Number(part));
  return hours * 60 + minutes;
}

function formatClock(totalMinutes: number): string {
  const minutesInDay = 24 * 60;
  const normalized = ((totalMinutes % minutesInDay) + minutesInDay) % minutesInDay;
  const hours = Math.floor(normalized / 60)
    .toString()
    .padStart(2, "0");
  const minutes = (normalized % 60).toString().padStart(2, "0");
  return `${hours}:${minutes}`;
}

function addMinutes(clock: string, minutes: number): string {
  return formatClock(parseClock(clock) + minutes);
}

function diffMinutes(start: string, end: string): number {
  return parseClock(end) - parseClock(start);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

function getGroupSize(intent: ParsedIntent): number {
  return intent.groupProfile.adults + intent.groupProfile.children;
}

async function getActivity(activityId: string): Promise<ActivityOption> {
  const activity = await getOutingProvider().getActivity(activityId);

  if (!activity) {
    throw new Error(`Planner selected an unknown activity: ${activityId}`);
  }

  return activity;
}

async function getRestaurant(restaurantId: string): Promise<RestaurantOption> {
  const restaurant = await getOutingProvider().getRestaurant(restaurantId);

  if (!restaurant) {
    throw new Error(`Planner selected an unknown restaurant: ${restaurantId}`);
  }

  return restaurant;
}

function normalizeStepId(stepType: PlanStep["stepType"]): string {
  return `step-${stepType}`;
}

function ensurePlanRequirements(steps: PlanStep[]): void {
  if (!steps.some((step) => step.stepType === "activity")) {
    throw new Error("Planner output must include an activity step.");
  }

  if (!steps.some((step) => step.stepType === "meal")) {
    throw new Error("Planner output must include a meal step.");
  }
}

function pickDefaultExtraActivity(intent: ParsedIntent): { targetId: string; targetName: string } {
  switch (intent.groupProfile.groupType) {
    case "family":
      return { targetId: "activity_shared_park", targetName: "Riverside Leisure Park" };
    case "couple":
      return { targetId: "activity_mixed_group_teahouse", targetName: "Garden Tea Courtyard" };
    case "mixed_group":
      return { targetId: "activity_shared_park", targetName: "Riverside Leisure Park" };
    case "friends":
      return { targetId: "activity_friends_citywalk", targetName: "Old Street Citywalk Snack Route" };
  }
}

function estimateTransitMinutes(intent: ParsedIntent, activity: ActivityOption, restaurant: RestaurantOption): number {
  const base = estimateTravelMinutesBetweenPoints(activity.coordinates, restaurant.coordinates, intent.request.transitPreference);
  const groupAdjustment = intent.groupProfile.children > 0 ? 4 : 0;
  const mobilityAdjustment = intent.request.mobilityNeeds.length ? 4 : 0;

  return clamp(base + groupAdjustment + mobilityAdjustment, 8, 45);
}

function buildPlanTimeline(
  intent: ParsedIntent,
  activity: ActivityOption,
  restaurant: RestaurantOption,
  queue: ReturnType<typeof checkQueue>,
  draftSteps: DraftPlanStep[],
): PlanTimeline {
  const activityDraft = draftSteps.find((step) => step.stepType === "activity");
  const planStart = activityDraft?.startTime ?? intent.request.preferredStartTime ?? "14:00";
  const targetDurationHours = intent.request.durationHours ?? 5;
  const transitMinutes = estimateTransitMinutes(intent, activity, restaurant);
  const queueAllowance =
    intent.request.queueTolerance === "low" ? 10 : intent.request.queueTolerance === "high" ? 30 : 20;
  const queueBufferMinutes = queue.queueRequired ? Math.min(queue.queueMinutes, queueAllowance) : 0;
  const activityEnd = addMinutes(planStart, activity.durationMinutes);
  const transitStart = addMinutes(activityEnd, intent.request.mealBufferMinutes);
  const transitEnd = addMinutes(transitStart, transitMinutes);
  const mealStart = addMinutes(transitEnd, intent.request.arrivalBufferMinutes + queueBufferMinutes);
  const mealEnd = addMinutes(mealStart, getSuggestedMealDurationMinutes(intent, restaurant));
  const targetEnd = addMinutes(planStart, targetDurationHours * 60);
  const extraStart = addMinutes(mealEnd, 15);
  const remainingMinutes = diffMinutes(extraStart, targetEnd);

  return {
    activityStart: planStart,
    activityEnd,
    transitStart,
    transitEnd,
    mealStart,
    mealEnd,
    extraStart: remainingMinutes >= 45 ? extraStart : undefined,
    extraEnd: remainingMinutes >= 45 ? addMinutes(extraStart, Math.min(75, remainingMinutes)) : undefined,
    transitMinutes,
    queueBufferMinutes,
  };
}

async function normalizeSteps(intent: ParsedIntent, draftSteps: DraftPlanStep[]): Promise<PlanStep[]> {
  const activityDraft = draftSteps.find((step) => step.stepType === "activity");
  const mealDraft = draftSteps.find((step) => step.stepType === "meal");
  const addOnDraft = draftSteps.find((step) => step.stepType === "add_on");

  if (!activityDraft || !mealDraft) {
    throw new Error("Planner output must include both activity and meal steps.");
  }

  const [activity, restaurant] = await Promise.all([getActivity(activityDraft.targetId), getRestaurant(mealDraft.targetId)]);
  const restaurantAvailability = await checkRestaurantAvailability(restaurant.restaurantId);
  const queue = checkQueue(restaurant.queueMinutes, restaurantAvailability?.queueRequired);
  const timeline = buildPlanTimeline(intent, activity, restaurant, queue, draftSteps);

  const steps: PlanStep[] = [
    {
      stepId: normalizeStepId("activity"),
      stepType: "activity",
      targetId: activity.activityId,
      targetName: activity.name,
      startTime: timeline.activityStart,
      endTime: timeline.activityEnd,
      durationMinutes: activity.durationMinutes,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: intent.request.mealBufferMinutes,
      executionPolicy: activity.bookingRequired ? "required" : "recommended",
      failureImpact: activity.bookingRequired ? "blocker" : "degrade",
      notes: unique([
        `${activity.type}`,
        `${activity.durationMinutes} minute activity block`,
        activity.bookingRequired ? "booking recommended before departure" : "walk-in friendly",
        ...activityDraft.notes,
      ]),
    },
    {
      stepId: normalizeStepId("transit"),
      stepType: "transit",
      targetId: `transit_${activity.activityId}_${restaurant.restaurantId}`,
      targetName: `Transit to ${restaurant.name}`,
      startTime: timeline.transitStart,
      endTime: timeline.transitEnd,
      durationMinutes: timeline.transitMinutes,
      travelMinutesFromPrevious: timeline.transitMinutes,
      dependencyStepId: normalizeStepId("activity"),
      executionPolicy: "recommended",
      failureImpact: "degrade",
      notes: unique([
        `${timeline.transitMinutes} minute transfer`,
        intent.request.transitPreference === "walk"
          ? "walking-friendly handoff"
          : intent.request.transitPreference === "taxi"
            ? "taxi-first handoff"
            : "flexible transfer mode",
      ]),
    },
    {
      stepId: normalizeStepId("meal"),
      stepType: "meal",
      targetId: restaurant.restaurantId,
      targetName: restaurant.name,
      startTime: timeline.mealStart,
      endTime: timeline.mealEnd,
      durationMinutes: getSuggestedMealDurationMinutes(intent, restaurant),
      bufferBeforeMinutes: intent.request.arrivalBufferMinutes + timeline.queueBufferMinutes,
      dependencyStepId: normalizeStepId("transit"),
      executionPolicy: "required",
      failureImpact: "blocker",
      notes: unique([
        `${restaurant.cuisine}`,
        `queue about ${queue.queueMinutes} minutes`,
        queue.queueRequired ? "advance queue recommended" : "no advance queue needed",
        ...mealDraft.notes,
      ]),
    },
  ];

  const extraActivity = addOnDraft ? await getActivity(addOnDraft.targetId).catch(() => undefined) : undefined;
  const extraTarget = extraActivity
    ? { targetId: extraActivity.activityId, targetName: extraActivity.name }
    : pickDefaultExtraActivity(intent);

  if (timeline.extraStart && timeline.extraEnd) {
    steps.push({
      stepId: normalizeStepId("add_on"),
      stepType: "add_on",
      targetId: extraTarget.targetId,
      targetName: extraTarget.targetName,
      startTime: timeline.extraStart,
      endTime: timeline.extraEnd,
      durationMinutes: diffMinutes(timeline.extraStart, timeline.extraEnd),
      dependencyStepId: normalizeStepId("meal"),
      executionPolicy: "optional",
      failureImpact: "cosmetic",
      notes: unique([
        "optional follow-up activity",
        ...(extraActivity ? [`${extraActivity.type}`] : []),
        ...(addOnDraft?.notes ?? []),
      ]),
    });
  }

  ensurePlanRequirements(steps);
  return steps;
}

async function collectOperationalSignals(intent: ParsedIntent, steps: PlanStep[]): Promise<OperationalSignals> {
  const activityStep = steps.find((step) => step.stepType === "activity");
  const mealStep = steps.find((step) => step.stepType === "meal");
  const transitStep = steps.find((step) => step.stepType === "transit");

  if (!activityStep || !mealStep) {
    throw new Error("Planner output must include both activity and meal steps.");
  }

  const [activity, restaurant, activityAvailability, restaurantAvailability] = await Promise.all([
    getActivity(activityStep.targetId),
    getRestaurant(mealStep.targetId),
    checkActivityAvailability(activityStep.targetId),
    checkRestaurantAvailability(mealStep.targetId),
  ]);
  const queue = checkQueue(restaurant.queueMinutes, restaurantAvailability?.queueRequired);
  const targetPlanMinutes = (intent.request.durationHours ?? 5) * 60;
  const totalPlanMinutes = diffMinutes(steps[0].startTime, steps.at(-1)?.endTime ?? mealStep.endTime);
  const handoffMinutes = diffMinutes(activityStep.endTime, mealStep.startTime);
  const transitMinutes = transitStep?.durationMinutes ?? 0;
  const groupSize = getGroupSize(intent);

  let penalty = 0;
  const pressureNotes: string[] = [];

  if (!activityAvailability?.available) {
    penalty += 40;
    pressureNotes.push("activity availability is limited right now");
  } else if ((activityAvailability.slots ?? 0) <= 4) {
    penalty += 14;
    pressureNotes.push("activity slots are almost gone");
  } else if ((activityAvailability.slots ?? 0) <= 8) {
    penalty += 8;
    pressureNotes.push("activity slots are tightening");
  }

  if (activity.bookingRequired) {
    penalty += 6;
    pressureNotes.push("activity requires advance booking");
  }

  if (activityAvailability?.holdSupported && activityAvailability.holdExpiresInMinutes <= 20) {
    penalty += 4;
    pressureNotes.push(`activity hold only lasts about ${activityAvailability.holdExpiresInMinutes} minutes`);
  }

  if (!restaurantAvailability?.available) {
    penalty += 35;
    pressureNotes.push("restaurant has no immediate table availability");
  }

  if (queue.queueRequired) {
    const queuePenalty =
      intent.request.queueTolerance === "low"
        ? Math.min(26, 12 + Math.floor(queue.queueMinutes / 2))
        : intent.request.queueTolerance === "high"
          ? Math.min(12, 4 + Math.floor(queue.queueMinutes / 6))
          : Math.min(18, 6 + Math.floor(queue.queueMinutes / 4));
    penalty += queuePenalty;
    pressureNotes.push(`restaurant queue may take about ${queue.queueMinutes} minutes`);
  }

  if (restaurantAvailability?.queueVolatility === "high") {
    penalty += 8;
    pressureNotes.push("restaurant queue is volatile");
  } else if (restaurantAvailability?.queueVolatility === "medium") {
    penalty += 3;
  }

  if (restaurant.partySizeLimit && groupSize >= restaurant.partySizeLimit) {
    penalty += 6;
    pressureNotes.push("party size is right at the restaurant limit");
  }

  if (intent.groupProfile.children > 0 && restaurant.ambienceTags.some((tag) => tag === "busy" || tag === "noisy")) {
    penalty += 8;
    pressureNotes.push("restaurant may feel hectic for children");
  }

  if (intent.request.weatherPreference === "indoor" && !restaurant.dietaryTags.includes("indoor-friendly")) {
    penalty += 4;
    pressureNotes.push("restaurant is a weaker indoor follow-up option");
  }

  if (wantsSubstantiveMeal(intent) && isQuickSipVenue(restaurant)) {
    penalty += 28;
    pressureNotes.push("restaurant is too light for the requested meal style");
  }

  if (hasExplicitMealPreference(intent) && isQuickSipVenue(restaurant) && intent.request.mealCategories.some((category) => !["coffee", "tea", "dessert", "drink"].includes(category))) {
    penalty += 12;
    pressureNotes.push("restaurant does not strongly match the requested cuisine");
  }

  if (intent.groupProfile.groupType === "couple" && restaurant.ambienceTags.includes("formal") && intent.groupProfile.dietaryNotes.includes("dieting-friendly")) {
    penalty += 3;
    pressureNotes.push("formal dining may slow down a light evening plan");
  }

  if (transitMinutes > 24) {
    penalty += 10;
    pressureNotes.push("transfer between activity and meal is a bit long");
  } else if (transitMinutes > 16) {
    penalty += 5;
    pressureNotes.push("transfer is noticeable");
  }

  if (handoffMinutes < 25) {
    penalty += 8;
    pressureNotes.push("activity-to-meal handoff is tight");
  }

  if (totalPlanMinutes > targetPlanMinutes) {
    penalty += 10;
    pressureNotes.push("schedule runs longer than the requested outing window");
  }

  return {
    activity,
    restaurant,
    activityAvailability,
    restaurantAvailability,
    queue,
    transitMinutes,
    handoffMinutes,
    totalPlanMinutes,
    targetPlanMinutes,
    pressureNotes,
    penalty,
    operationalRiskLevel: penalty >= 40 ? "high" : penalty >= 18 ? "medium" : "low",
  };
}

function deriveReservationNeeded(signals: OperationalSignals): boolean {
  return signals.activity.bookingRequired || !signals.restaurantAvailability?.available || signals.queue.queueRequired;
}

function deriveScore(
  fitSummary: string[],
  signals: OperationalSignals,
  explicitScore?: number,
): { score: number; pressureNotes: string[]; operationalRiskLevel: OperationalRiskLevel } {
  const baseScore = explicitScore ?? 88;
  const fitBonus = explicitScore === undefined ? Math.min(8, Math.max(3, Math.floor(fitSummary.length / 2))) : 0;

  return {
    score: clamp(baseScore + fitBonus - signals.penalty, 20, 98),
    pressureNotes: signals.pressureNotes,
    operationalRiskLevel: signals.operationalRiskLevel,
  };
}

function recommendAddOns(intent: ParsedIntent): Array<"cake" | "flowers" | "balloons" | "gift"> {
  const recommended = new Set<"cake" | "flowers" | "balloons" | "gift">(intent.optionalAddOns);

  if (intent.request.celebrationType === "birthday") {
    recommended.add("cake");
    recommended.add("balloons");
  }

  if (intent.request.celebrationType === "anniversary") {
    recommended.add("flowers");
    recommended.add("gift");
  }

  if (intent.groupProfile.groupType === "family" && intent.groupProfile.children > 0) {
    recommended.add("cake");
  }

  if (intent.groupProfile.groupType === "couple" && intent.request.celebrationType !== "none") {
    recommended.add("flowers");
  }

  return Array.from(recommended);
}

function buildExecutionPreview(
  steps: PlanStep[],
  signals: OperationalSignals,
  reservationNeeded: boolean,
  recommendedAddOns: Array<"cake" | "flowers" | "balloons" | "gift">,
): string[] {
  const activityStep = steps.find((step) => step.stepType === "activity");
  const mealStep = steps.find((step) => step.stepType === "meal");
  const preview: string[] = [];

  if (mealStep) {
    preview.push(`reserve ${mealStep.targetName}`);
  }

  if (reservationNeeded) {
    preview.push("join queue or hold booking if needed");
  }

  if (activityStep) {
    preview.push(`book ${activityStep.targetName}`);
  }

  if (signals.transitMinutes > 0) {
    preview.push(`leave ${signals.transitMinutes} minutes for the transfer to dinner`);
  }

  if (recommendedAddOns.length) {
    preview.push(`prepare add-ons: ${recommendedAddOns.join(", ")}`);
  }

  if (signals.pressureNotes.some((note) => note.includes("queue"))) {
    preview.push("prepare for restaurant queue handling");
  }

  preview.push("send share message after confirmation");
  return preview;
}

function buildExecutionReminders(
  intent: ParsedIntent,
  signals: OperationalSignals,
  reservationNeeded: boolean,
  recommendedAddOns: Array<"cake" | "flowers" | "balloons" | "gift">,
): string[] {
  const reminders: string[] = [
    intent.request.preferredStartTime
      ? `建议最晚在 ${intent.request.preferredStartTime} 前 30 分钟完成确认。`
      : "建议最晚在预计出发前 30 分钟完成确认。",
  ];

  if (reservationNeeded) {
    reminders.push("确认后尽快执行预订，避免现场排队或名额不足。");
  }

  if (signals.pressureNotes.some((note) => note.includes("queue"))) {
    reminders.push(`${signals.restaurant.name} 可能需要排队，建议先取号再安排后续节奏。`);
  }

  if (signals.pressureNotes.some((note) => note.includes("booking") || note.includes("slots") || note.includes("hold"))) {
    reminders.push("活动侧存在预约压力，建议确认后立即锁定名额。");
  }

  if (signals.transitMinutes > 16) {
    reminders.push(`活动结束后预留约 ${signals.transitMinutes} 分钟转场，避免吃饭时间被压缩。`);
  }

  if (intent.request.weatherPreference === "indoor") {
    reminders.push("本方案按室内节奏设计，临时改户外可能影响整体体验。");
  }

  if (recommendedAddOns.length) {
    reminders.push(`如需仪式感，建议优先准备 ${recommendedAddOns.join("、")}。`);
  }

  return reminders;
}

function buildRationale(
  intent: ParsedIntent,
  fitSummary: string[],
  pressureNotes: string[],
  fallbackLevel: "primary" | "fallback",
  recommendedAddOns: Array<"cake" | "flowers" | "balloons" | "gift">,
  signals: OperationalSignals,
  weatherContext?: WeatherPlanningContext,
): string {
  const segments = [
    `${intent.groupProfile.groupType} outing`,
    `${intent.request.budgetLevel} budget`,
    intent.request.weatherPreference === "flexible" ? "flexible weather plan" : `${intent.request.weatherPreference} preference`,
  ];

  if (weatherContext && intent.request.weatherPreference === "flexible") {
    segments.push(weatherContext.summary);
  }

  if (signals.transitMinutes <= 15) {
    segments.push("short transfer between play and meal");
  }

  if (intent.request.location?.source === "device") {
    segments.push("adapted for a coarse nearby location anchor");
  }

  if (fallbackLevel === "fallback") {
    segments.push(pressureNotes.length ? "backup choice with lower execution risk" : "backup choice with similar fit");
  }

  if (fitSummary.length) {
    segments.push(fitSummary.slice(0, 2).join("; "));
  }

  if (recommendedAddOns.length) {
    segments.push(`suggested add-ons: ${recommendedAddOns.join(", ")}`);
  }

  if (pressureNotes.length) {
    segments.push(pressureNotes[0]);
  }

  return segments.join(" · ");
}

function buildFitSummary(intent: ParsedIntent, activity: ActivityOption, restaurant: RestaurantOption): string[] {
  const activityFit = checkActivityFit(intent, activity);
  const restaurantFit = checkRestaurantFit(intent, restaurant);
  const anchor = intent.request.location;
  const locationSummary = anchor
    ? [
        `${activity.name} 距离${anchor.displayName}约 ${roundDistanceKm(haversineDistanceKm(anchor.coordinates, activity.coordinates))}km`,
        `${restaurant.name} 距离${anchor.displayName}约 ${roundDistanceKm(haversineDistanceKm(anchor.coordinates, restaurant.coordinates))}km`,
        `活动和用餐之间转场约 ${roundDistanceKm(haversineDistanceKm(activity.coordinates, restaurant.coordinates))}km`,
      ]
    : [];
  return unique([...locationSummary, ...activityFit.reasons, ...restaurantFit.reasons]).slice(0, 6);
}

async function buildFallbackStrategySummary(signals: OperationalSignals): Promise<string[]> {
  const [activityBackup, restaurantBackup] = await Promise.all([
    signals.activity.backupTargetIds[0] ? getActivity(signals.activity.backupTargetIds[0]) : Promise.resolve(undefined),
    signals.restaurant.backupTargetIds[0] ? getRestaurant(signals.restaurant.backupTargetIds[0]) : Promise.resolve(undefined),
  ]);
  const strategies: string[] = [];

  if (restaurantBackup && (signals.queue.queueRequired || signals.restaurantAvailability?.queueVolatility === "high")) {
    strategies.push(`If the dinner queue spikes, switch the meal step to ${restaurantBackup.name}.`);
  }

  if (activityBackup && (!signals.activityAvailability?.available || signals.activity.bookingRequired)) {
    strategies.push(`If activity booking pressure rises, pivot the outing step to ${activityBackup.name}.`);
  }

  if (strategies.length === 0 && restaurantBackup) {
    strategies.push(`Keep ${restaurantBackup.name} as the lower-friction backup dinner option.`);
  }

  return strategies;
}

function buildReadyToGoChecklist(
  steps: PlanStep[],
  signals: OperationalSignals,
  recommendedAddOns: Array<"cake" | "flowers" | "balloons" | "gift">,
): string[] {
  const checklist = [
    signals.queue.queueRequired ? `Secure a queue number for ${signals.restaurant.name}.` : `Secure a table for ${signals.restaurant.name}.`,
    signals.activity.bookingRequired
      ? `Lock the activity booking for ${signals.activity.name}.`
      : `Keep ${signals.activity.name} as the confirmed first stop.`,
    `Leave roughly ${signals.transitMinutes + (steps.find((step) => step.stepType === "meal")?.bufferBeforeMinutes ?? 0)} minutes between activity end and being seated for dinner.`,
  ];

  if (recommendedAddOns.length) {
    checklist.push(`Optional extras can be arranged after core bookings: ${recommendedAddOns.join(", ")}.`);
  }

  return checklist;
}

function buildExecutionPolicySummary(
  signals: OperationalSignals,
  recommendedAddOns: Array<"cake" | "flowers" | "balloons" | "gift">,
): string[] {
  const summary = [
    `${signals.restaurant.name} is the primary blocker step for departure readiness.`,
    signals.activity.bookingRequired
      ? `${signals.activity.name} also needs a confirmed booking before leaving.`
      : `${signals.activity.name} is walk-in friendly, so it only degrades the plan if it changes.`,
    `Transit is budgeted at ${signals.transitMinutes} minutes and should be preserved to protect dinner timing.`,
  ];

  if (recommendedAddOns.length) {
    summary.push(`Add-ons are optional: ${recommendedAddOns.join(", ")}.`);
  }

  return summary;
}

async function evaluateDraftPlan(
  intent: ParsedIntent,
  plan: { title: string; steps: DraftPlanStep[]; notes: string[]; shareMessage?: string; reservationNeeded?: boolean; suitabilityScore?: number },
  weatherContext?: WeatherPlanningContext,
): Promise<EvaluatedDraftPlan> {
  const steps = await normalizeSteps(intent, plan.steps);
  const signals = await collectOperationalSignals(intent, steps);
  const fitSummary = buildFitSummary(intent, signals.activity, signals.restaurant);
  const reservationNeeded = plan.reservationNeeded ?? deriveReservationNeeded(signals);
  const { score, pressureNotes, operationalRiskLevel } = deriveScore(fitSummary, signals, plan.suitabilityScore);
  const recommendedAddOns = recommendAddOns(intent);

  return {
    title: plan.title,
    steps,
    score,
    reservationNeeded,
    rationale: buildRationale(intent, fitSummary, pressureNotes, "primary", recommendedAddOns, signals, weatherContext),
    fitSummary,
    recommendedAddOns,
    executionPreview: buildExecutionPreview(steps, signals, reservationNeeded, recommendedAddOns),
    executionReminders: buildExecutionReminders(intent, signals, reservationNeeded, recommendedAddOns),
    shareMessage: plan.shareMessage ?? buildShareMessage(intent, signals.activity.name, signals.restaurant.name),
    notes: unique([...plan.notes, ...fitSummary.slice(0, 3), ...pressureNotes]),
    pressureNotes,
    operationalRiskLevel,
    fallbackStrategySummary: await buildFallbackStrategySummary(signals),
    readyToGoChecklist: buildReadyToGoChecklist(steps, signals, recommendedAddOns),
    executionPolicySummary: buildExecutionPolicySummary(signals, recommendedAddOns),
  };
}

function buildCandidateCatalog(activities: ActivityOption[], restaurants: RestaurantOption[]): CandidateCatalog {
  return {
    activitiesById: new Map(activities.map((activity) => [activity.activityId, activity])),
    restaurantsById: new Map(restaurants.map((restaurant) => [restaurant.restaurantId, restaurant])),
  };
}

async function validateDraftPlanCandidates(
  plan: { title: string; steps: DraftPlanStep[]; notes: string[]; shareMessage?: string; reservationNeeded?: boolean; suitabilityScore?: number },
  catalog: CandidateCatalog,
): Promise<{ valid: boolean; invalidReasons: string[]; sanitizedSteps: DraftPlanStep[] }> {
  const invalidReasons: string[] = [];
  const sanitizedSteps = (
    await Promise.all(plan.steps.map(async (step) => {
    if (step.stepType === "activity") {
      const valid = catalog.activitiesById.has(step.targetId) || Boolean(await getOutingProvider().getActivity(step.targetId).catch(() => undefined));
      if (!valid) {
        invalidReasons.push(`unknown activity candidate: ${step.targetId}`);
      }
      return valid ? step : undefined;
    }

    if (step.stepType === "meal") {
      const valid = catalog.restaurantsById.has(step.targetId) || Boolean(await getOutingProvider().getRestaurant(step.targetId).catch(() => undefined));
      if (!valid) {
        invalidReasons.push(`unknown restaurant candidate: ${step.targetId}`);
      }
      return valid ? step : undefined;
    }

    const valid = catalog.activitiesById.has(step.targetId) || Boolean(await getOutingProvider().getActivity(step.targetId).catch(() => undefined));
    if (!valid) {
      invalidReasons.push(`dropped unknown add-on candidate: ${step.targetId}`);
      return undefined;
    }

    return step;
  }))).filter((step): step is DraftPlanStep => Boolean(step));

  return {
    valid: sanitizedSteps.some((step) => step.stepType === "activity") && sanitizedSteps.some((step) => step.stepType === "meal"),
    invalidReasons,
    sanitizedSteps,
  };
}

function buildPlanId(intent: ParsedIntent, activityId: string, restaurantId: string, fallbackLevel: "primary" | "fallback"): string {
  return `${intent.request.requestId}_${intent.groupProfile.groupType}_${activityId}_${restaurantId}_${fallbackLevel}`;
}

function hasBlockingClarification(intent: ParsedIntent): boolean {
  const missingFields = intent.clarification?.missingFields ?? [];

  return missingFields.some((field) => {
    if (field === "location" || field === "outing_mode") {
      return true;
    }
    if (field === "children_ages") {
      return intent.groupProfile.children > 0;
    }
    if (field === "group_size") {
      return intent.groupProfile.adults + intent.groupProfile.children <= 1;
    }
    return false;
  });
}

export async function generatePlans(
  intent: ParsedIntent,
  options?: {
    feedback?: PlannerFeedback;
    currentRound?: number;
  },
): Promise<PlanCandidate[]> {
  if (hasBlockingClarification(intent)) {
    throw new Error(intent.clarification?.question ?? "This request still needs clarification before planning.");
  }

  if (!intent.request.location) {
    throw new Error("A resolved location is required before generating nearby plans.");
  }

  const history = getRelevantHistory(intent);
  const preferenceSummary = history.length ? buildPreferenceSummary(history) : undefined;
  const baseIntent = applyPreferenceDefaults(intent, preferenceSummary);
  const weatherContext = await getWeatherPlanningContext(baseIntent, buildWeatherQueryWindow(baseIntent));
  const effectiveWeatherPreference = resolveEffectiveWeatherPreference(baseIntent.request.weatherPreference, weatherContext);
  const activityPlanningBias = resolveActivityPlanningBias(baseIntent.request.weatherPreference, weatherContext);
  const effectiveIntent = effectiveWeatherPreference === baseIntent.request.weatherPreference
    ? baseIntent
    : {
      ...baseIntent,
      request: {
        ...baseIntent.request,
        weatherPreference: effectiveWeatherPreference,
      },
    };
  const [rawActivityCandidates, restaurantCandidates] = await Promise.all([
    searchActivities(effectiveIntent),
    searchRestaurants(effectiveIntent),
  ]);
  const activityCandidates = applyWeatherActivityBias(rawActivityCandidates, activityPlanningBias);
  const candidateCatalog = buildCandidateCatalog(activityCandidates, restaurantCandidates);
  const result = await runPlanningAgent(effectiveIntent, preferenceSummary, {
    ...options,
    weatherContext,
    activityPlanningBias,
  });
  const validatedPlans = (
    await Promise.all(result.plans.slice(0, 2).map(async (plan) => {
      const validation = await validateDraftPlanCandidates(plan, candidateCatalog);
      return {
        ...plan,
        steps: validation.sanitizedSteps,
        notes: unique([...plan.notes, ...validation.invalidReasons]),
        valid: validation.valid,
      };
    }))
  )
    .filter((plan) => plan.valid)
    .map(({ valid: _valid, ...plan }) => plan);
  const evaluated = await Promise.all(validatedPlans.map((plan) => evaluateDraftPlan(effectiveIntent, plan, weatherContext)));

  const plans = evaluated
    .sort((left, right) => right.score - left.score)
    .map((plan, index) => {
      const fallbackLevel = index === 0 ? "primary" : "fallback";
      const activityStep = plan.steps.find((step) => step.stepType === "activity");
      const mealStep = plan.steps.find((step) => step.stepType === "meal");

      if (!activityStep || !mealStep) {
        throw new Error("Planner output must include both activity and meal steps.");
      }

      return planCandidateSchema.parse({
        planId: buildPlanId(effectiveIntent, activityStep.targetId, mealStep.targetId, fallbackLevel),
        title: plan.title,
        steps: plan.steps,
        suitabilityScore: plan.score,
        fallbackLevel,
        reservationNeeded: plan.reservationNeeded,
        rationale: fallbackLevel === "primary" ? plan.rationale : `${plan.rationale} · backup choice with lower execution risk`,
        fitSummary: plan.fitSummary,
        recommendedAddOns: plan.recommendedAddOns,
        executionPreview: plan.executionPreview,
        executionReminders: plan.executionReminders,
        operationalRiskLevel: plan.operationalRiskLevel,
        fallbackStrategySummary: plan.fallbackStrategySummary,
        readyToGoChecklist: plan.readyToGoChecklist,
        executionPolicySummary: plan.executionPolicySummary,
        shareMessage: plan.shareMessage,
        notes: plan.notes,
      });
    });

  if (!plans.length) {
    throw new Error("No feasible nearby plan was available after tool-backed planning.");
  }

  savePlans(effectiveIntent, plans);
  if (preferenceSummary) {
    savePreferenceSnapshot(effectiveIntent.request.requestId, preferenceSummary);
  }
  return plans;
}
