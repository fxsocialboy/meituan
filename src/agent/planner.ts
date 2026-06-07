import { getRelevantHistory } from "./history-query.js";
import { applyWeatherActivityBias } from "./activity-weather-ranking.js";
import { inferActivityDurationProfile } from "./activity-duration.js";
import { selectPlanStructure, type PlanStructureDecision } from "./plan-structure.js";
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
  activities: ActivityOption[];
  restaurants: RestaurantOption[];
  activitiesById: Map<string, ActivityOption>;
  restaurantsById: Map<string, RestaurantOption>;
};

type CoreDraftStep = DraftPlanStep & {
  stepType: "activity" | "meal";
};

type DraftPlanCandidate = {
  title: string;
  steps: DraftPlanStep[];
  notes: string[];
  shareMessage?: string;
  reservationNeeded?: boolean;
  suitabilityScore?: number;
};

type BaseMainlineMode = "movie_meal" | "ktv_meal" | "exhibition_meal" | "walk_meal" | "generic";

const PRIMARY_ACTIVITY_PREFERENCE_PRIORITY: Record<string, number> = {
  movie: 100,
  ktv: 100,
  performance: 95,
  museum: 90,
  exhibition: 90,
  sports: 85,
  playground: 80,
  indoor_play: 80,
  tea_house: 75,
  arcade: 70,
  walk: 60,
  citywalk: 60,
  outdoor_sightseeing: 60,
  mall: 45,
  shopping: 45,
  park: 40,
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

function extractExplicitPrimaryActivityPreferences(intent: ParsedIntent): string[] {
  const explicit = intent.request.activityCategories.filter((category) => category !== "unspecified");
  const text = [intent.request.rawText, ...intent.keywords, ...intent.request.softPreferences, ...intent.request.hardConstraints]
    .join(" ")
    .toLowerCase();
  const inferred = new Set<string>(explicit);

  if (/movie|cinema|影院|影城|电影/u.test(text)) {
    inferred.add("movie");
  }
  if (/ktv|karaoke|唱歌/u.test(text)) {
    inferred.add("ktv");
  }
  if (/museum|gallery|exhibition|博物馆|美术馆|展览/u.test(text)) {
    inferred.add("museum");
  }
  if (/walk|citywalk|散步|步行|逛街/u.test(text)) {
    inferred.add("walk");
  }
  if (/shopping mall|mall\b|shopping\b|逛商场|去商场|商场里逛/u.test(text)) {
    inferred.add("mall");
  }
  if (/park\b|去公园|逛公园|公园走走/u.test(text)) {
    inferred.add("park");
  }

  return Array.from(inferred);
}

export function resolvePrimaryAnchorPreferences(intent: ParsedIntent): string[] {
  const explicitPrefs = extractExplicitPrimaryActivityPreferences(intent);

  if (explicitPrefs.length === 0) {
    return [];
  }

  const highestPriority = Math.max(
    ...explicitPrefs.map((preference) => PRIMARY_ACTIVITY_PREFERENCE_PRIORITY[preference] ?? 10),
  );

  return explicitPrefs.filter((preference) => (PRIMARY_ACTIVITY_PREFERENCE_PRIORITY[preference] ?? 10) === highestPriority);
}

function matchesExplicitPrimaryActivityPreference(activity: ActivityOption, preferences: string[]): boolean {
  if (preferences.length === 0) {
    return true;
  }

  const text = [activity.name, activity.type, activity.suitableFor.join(" "), activity.ambienceTags.join(" ")]
    .join(" ")
    .toLowerCase();

  const patterns: Record<string, RegExp[]> = {
    movie: [/movie|cinema|影院|影城|电影/iu],
    ktv: [/ktv|karaoke|唱歌/iu],
    walk: [/walk|citywalk|散步|步行/iu],
    citywalk: [/citywalk|walk|散步|街区/iu],
    shopping: [/shopping|mall|商场|广场/iu],
    mall: [/mall|shopping|商场|广场/iu],
    park: [/park|公园/iu],
    museum: [/museum|gallery|展览|博物馆|美术馆/iu],
    exhibition: [/exhibition|gallery|展览|博物馆|美术馆/iu],
    tea_house: [/tea|teahouse|茶馆|茶室/iu],
    performance: [/performance|theatre|theater|剧场|演出/iu],
    sports: [/sports|fitness|运动|体育/iu],
    arcade: [/arcade|电玩|游戏/iu],
    playground: [/playground|乐园|亲子|游乐/iu],
    indoor_play: [/indoor|playground|乐园|游乐/iu],
    outdoor_sightseeing: [/outdoor|park|citywalk|散步|景点|公园/iu],
  };

  return preferences.some((preference) => patterns[preference]?.some((pattern) => pattern.test(text)));
}

function resolveBaseMainlineMode(intent: ParsedIntent): BaseMainlineMode {
  const explicitPrefs = resolvePrimaryAnchorPreferences(intent);

  if (explicitPrefs.includes("movie")) {
    return "movie_meal";
  }
  if (explicitPrefs.includes("ktv")) {
    return "ktv_meal";
  }
  if (explicitPrefs.includes("museum") || explicitPrefs.includes("exhibition")) {
    return "exhibition_meal";
  }
  if (
    explicitPrefs.includes("walk")
    || explicitPrefs.includes("citywalk")
    || explicitPrefs.includes("park")
    || explicitPrefs.includes("mall")
    || explicitPrefs.includes("shopping")
  ) {
    return "walk_meal";
  }

  return "generic";
}

function shouldUseLocalMainlinePlanning(intent: ParsedIntent): boolean {
  return resolveBaseMainlineMode(intent) !== "generic";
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

function estimateTransitBetweenPoints(
  intent: ParsedIntent,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): number {
  const base = estimateTravelMinutesBetweenPoints(from, to, intent.request.transitPreference);
  const groupAdjustment = intent.groupProfile.children > 0 ? 4 : 0;
  const mobilityAdjustment = intent.request.mobilityNeeds.length ? 4 : 0;

  return clamp(base + groupAdjustment + mobilityAdjustment, 8, 45);
}

function getActivityProfile(activity: ActivityOption) {
  return inferActivityDurationProfile({
    name: activity.name,
    type: activity.type,
    suitableFor: activity.suitableFor,
    ambienceTags: activity.ambienceTags,
    sourceText: `${activity.type} ${activity.name}`,
  });
}

function resolveActivityDurationMinutes(
  intent: ParsedIntent,
  activity: ActivityOption,
  restaurant: RestaurantOption,
  queue: ReturnType<typeof checkQueue>,
): number {
  const profile = getActivityProfile(activity);

  if (!profile.stretchable) {
    return profile.defaultDurationMinutes;
  }

  const targetPlanMinutes = (intent.request.durationHours ?? 5) * 60;
  const mealDurationMinutes = getSuggestedMealDurationMinutes(intent, restaurant);
  const transitMinutes = estimateTransitMinutes(intent, activity, restaurant);
  const queueAllowance =
    intent.request.queueTolerance === "low" ? 10 : intent.request.queueTolerance === "high" ? 30 : 20;
  const queueBufferMinutes = queue.queueRequired ? Math.min(queue.queueMinutes, queueAllowance) : 0;
  const fixedOverheadMinutes =
    intent.request.mealBufferMinutes +
    transitMinutes +
    intent.request.arrivalBufferMinutes +
    queueBufferMinutes +
    mealDurationMinutes;
  const targetActivityMinutes = targetPlanMinutes - fixedOverheadMinutes;

  return clamp(targetActivityMinutes, profile.minDurationMinutes, profile.maxDurationMinutes);
}

function getCoreDraftSteps(draftSteps: DraftPlanStep[]): CoreDraftStep[] {
  return draftSteps.filter((step): step is CoreDraftStep => step.stepType === "activity" || step.stepType === "meal");
}

function resolveQueueBufferMinutes(intent: ParsedIntent, queue: ReturnType<typeof checkQueue>): number {
  const queueAllowance =
    intent.request.queueTolerance === "low" ? 10 : intent.request.queueTolerance === "high" ? 30 : 20;
  return queue.queueRequired ? Math.min(queue.queueMinutes, queueAllowance) : 0;
}

function allocateActivityDurations(
  availableMinutes: number,
  profiles: Array<ReturnType<typeof getActivityProfile>>,
  strategy: PlanStructureDecision["primaryActivityStrategy"],
): number[] {
  const mins = profiles.map((profile) => profile.minDurationMinutes);
  const defaults = profiles.map((profile) => profile.defaultDurationMinutes);
  const maxes = profiles.map((profile) => profile.maxDurationMinutes);
  const minTotal = mins.reduce((sum, value) => sum + value, 0);
  const defaultTotal = defaults.reduce((sum, value) => sum + value, 0);

  if (profiles.length === 1) {
    if (!profiles[0]?.stretchable) {
      return [profiles[0]?.defaultDurationMinutes ?? defaults[0] ?? 0];
    }

    return [clamp(availableMinutes, mins[0] ?? 0, maxes[0] ?? 0)];
  }

  if (availableMinutes <= minTotal) {
    return mins;
  }

  if (availableMinutes < defaultTotal) {
    const durations = [...defaults];
    let deficit = defaultTotal - availableMinutes;
    const shrinkOrder = strategy === "pair_with_second_activity" ? [1, 0] : [0, 1];

    for (const index of shrinkOrder) {
      const shrinkable = Math.max(0, durations[index] - mins[index]);
      const reduction = Math.min(deficit, shrinkable);
      durations[index] -= reduction;
      deficit -= reduction;
      if (deficit <= 0) {
        break;
      }
    }

    return durations.map((duration, index) => clamp(duration, mins[index], maxes[index]));
  }

  const durations = [...defaults];
  let surplus = availableMinutes - defaultTotal;
  const expandOrder = strategy === "pair_with_second_activity" ? [1, 0] : [0, 1];

  for (const index of expandOrder) {
    const expandable = Math.max(0, maxes[index] - durations[index]);
    const addition = Math.min(surplus, expandable);
    durations[index] += addition;
    surplus -= addition;
    if (surplus <= 0) {
      break;
    }
  }

  return durations.map((duration, index) => clamp(duration, mins[index], maxes[index]));
}

async function normalizeSteps(
  intent: ParsedIntent,
  draftSteps: DraftPlanStep[],
  structureDecision?: PlanStructureDecision,
): Promise<PlanStep[]> {
  const activityDrafts = draftSteps.filter((step): step is DraftPlanStep & { stepType: "activity" } => step.stepType === "activity");
  const mealDraft = draftSteps.find((step): step is DraftPlanStep & { stepType: "meal" } => step.stepType === "meal");
  const addOnDraft = draftSteps.find((step) => step.stepType === "add_on");

  if (activityDrafts.length === 0 || !mealDraft) {
    throw new Error("Planner output must include both activity and meal steps.");
  }

  const coreDraftSteps = getCoreDraftSteps(draftSteps);
  const coreSequence =
    coreDraftSteps.length >= 2 && coreDraftSteps.some((step) => step.stepType === "meal")
      ? coreDraftSteps
      : ([activityDrafts[0], mealDraft] satisfies CoreDraftStep[]);

  const activityIds = unique(coreSequence.filter((step) => step.stepType === "activity").map((step) => step.targetId));
  const activitiesById = new Map(
    (await Promise.all(activityIds.map(async (activityId) => [activityId, await getActivity(activityId)] as const))),
  );
  const restaurant = await getRestaurant(mealDraft.targetId);
  const restaurantAvailability = await checkRestaurantAvailability(restaurant.restaurantId);
  const queue = checkQueue(restaurant.queueMinutes, restaurantAvailability?.queueRequired);
  const queueBufferMinutes = resolveQueueBufferMinutes(intent, queue);
  const mealDurationMinutes = getSuggestedMealDurationMinutes(intent, restaurant);
  const planStart = activityDrafts[0]?.startTime && activityDrafts[0].startTime !== "00:00"
    ? activityDrafts[0].startTime
    : intent.request.preferredStartTime ?? "14:00";
  const targetPlanMinutes = (intent.request.durationHours ?? 5) * 60;
  const activityProfiles = coreSequence
    .filter((step): step is DraftPlanStep & { stepType: "activity" } => step.stepType === "activity")
    .map((step) => getActivityProfile(activitiesById.get(step.targetId)!));

  let fixedOverheadMinutes = mealDurationMinutes;
  for (let index = 1; index < coreSequence.length; index += 1) {
    const previous = coreSequence[index - 1];
    const current = coreSequence[index];

    if (previous.stepType === "activity" && current.stepType === "activity") {
      const from = activitiesById.get(previous.targetId)!;
      const to = activitiesById.get(current.targetId)!;
      fixedOverheadMinutes += 10 + estimateTransitBetweenPoints(intent, from.coordinates, to.coordinates);
      continue;
    }

    if (previous.stepType === "activity" && current.stepType === "meal") {
      const from = activitiesById.get(previous.targetId)!;
      fixedOverheadMinutes +=
        intent.request.mealBufferMinutes +
        estimateTransitBetweenPoints(intent, from.coordinates, restaurant.coordinates) +
        intent.request.arrivalBufferMinutes +
        queueBufferMinutes;
      continue;
    }

    if (previous.stepType === "meal" && current.stepType === "activity") {
      const to = activitiesById.get(current.targetId)!;
      fixedOverheadMinutes += 15 + estimateTransitBetweenPoints(intent, restaurant.coordinates, to.coordinates);
    }
  }

  const availableActivityMinutes = Math.max(0, targetPlanMinutes - fixedOverheadMinutes);
  const activityDurations = allocateActivityDurations(
    availableActivityMinutes,
    activityProfiles,
    structureDecision?.primaryActivityStrategy ?? "stretch",
  );

  const steps: PlanStep[] = [];
  let activityIndex = 0;
  let previousCoreStep: CoreDraftStep | undefined;
  let previousCoreEnd: string | undefined;

  for (const coreStep of coreSequence) {
    if (coreStep.stepType === "activity") {
      const activity = activitiesById.get(coreStep.targetId)!;
      const startTime = (() => {
        if (!previousCoreStep || !previousCoreEnd) {
          return planStart;
        }

        if (previousCoreStep.stepType === "activity") {
          const previousActivity = activitiesById.get(previousCoreStep.targetId)!;
          const transitMinutes = estimateTransitBetweenPoints(intent, previousActivity.coordinates, activity.coordinates);
          const transitStart = addMinutes(previousCoreEnd, 10);
          const transitEnd = addMinutes(transitStart, transitMinutes);
          steps.push({
            stepId: `step-transit-${steps.filter((step) => step.stepType === "transit").length + 1}`,
            stepType: "transit",
            targetId: `transit_${previousActivity.activityId}_${activity.activityId}`,
            targetName: `Transit to ${activity.name}`,
            startTime: transitStart,
            endTime: transitEnd,
            durationMinutes: transitMinutes,
            travelMinutesFromPrevious: transitMinutes,
            dependencyStepId: `step-activity-${activityIndex}`,
            executionPolicy: "recommended",
            failureImpact: "degrade",
            notes: unique([
              `${transitMinutes} minute transfer`,
              intent.request.transitPreference === "walk"
                ? "walking-friendly handoff"
                : intent.request.transitPreference === "taxi"
                  ? "taxi-first handoff"
                  : "flexible transfer mode",
            ]),
          });
          return transitEnd;
        }

        const transitMinutes = estimateTransitBetweenPoints(intent, restaurant.coordinates, activity.coordinates);
        const transitStart = addMinutes(previousCoreEnd, 15);
        const transitEnd = addMinutes(transitStart, transitMinutes);
        steps.push({
          stepId: `step-transit-${steps.filter((step) => step.stepType === "transit").length + 1}`,
          stepType: "transit",
          targetId: `transit_${restaurant.restaurantId}_${activity.activityId}`,
          targetName: `Transit to ${activity.name}`,
          startTime: transitStart,
          endTime: transitEnd,
          durationMinutes: transitMinutes,
          travelMinutesFromPrevious: transitMinutes,
          dependencyStepId: normalizeStepId("meal"),
          executionPolicy: "recommended",
          failureImpact: "degrade",
          notes: unique([
            `${transitMinutes} minute transfer`,
            intent.request.transitPreference === "walk"
              ? "walking-friendly handoff"
              : intent.request.transitPreference === "taxi"
                ? "taxi-first handoff"
                : "flexible transfer mode",
          ]),
        });
        return transitEnd;
      })();

      const durationMinutes = activityDurations[activityIndex] ?? getActivityProfile(activity).defaultDurationMinutes;
      const endTime = addMinutes(startTime, durationMinutes);
      const nextCoreStep = coreSequence[coreSequence.indexOf(coreStep) + 1];
      const bufferAfterMinutes = !nextCoreStep
        ? 0
        : nextCoreStep.stepType === "meal"
          ? intent.request.mealBufferMinutes
          : 10;

      steps.push({
        stepId: `step-activity-${activityIndex + 1}`,
        stepType: "activity",
        targetId: activity.activityId,
        targetName: activity.name,
        startTime,
        endTime,
        durationMinutes,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes,
        dependencyStepId:
          previousCoreStep?.stepType === "meal"
            ? normalizeStepId("meal")
            : previousCoreStep?.stepType === "activity"
              ? `step-transit-${steps.filter((step) => step.stepType === "transit").length}`
              : undefined,
        executionPolicy: activity.bookingRequired ? "required" : "recommended",
        failureImpact: activity.bookingRequired ? "blocker" : "degrade",
        notes: unique([
          `${activity.type}`,
          `${durationMinutes} minute activity block`,
          activity.bookingRequired ? "booking recommended before departure" : "walk-in friendly",
          ...coreStep.notes,
        ]),
      });
      previousCoreStep = coreStep;
      previousCoreEnd = endTime;
      activityIndex += 1;
      continue;
    }

    const startTime = (() => {
      if (!previousCoreStep || !previousCoreEnd || previousCoreStep.stepType !== "activity") {
        return addMinutes(planStart, intent.request.arrivalBufferMinutes + queueBufferMinutes);
      }

      const previousActivity = activitiesById.get(previousCoreStep.targetId)!;
      const transitMinutes = estimateTransitBetweenPoints(intent, previousActivity.coordinates, restaurant.coordinates);
      const transitStart = addMinutes(previousCoreEnd, intent.request.mealBufferMinutes);
      const transitEnd = addMinutes(transitStart, transitMinutes);
      steps.push({
        stepId: `step-transit-${steps.filter((step) => step.stepType === "transit").length + 1}`,
        stepType: "transit",
        targetId: `transit_${previousActivity.activityId}_${restaurant.restaurantId}`,
        targetName: `Transit to ${restaurant.name}`,
        startTime: transitStart,
        endTime: transitEnd,
        durationMinutes: transitMinutes,
        travelMinutesFromPrevious: transitMinutes,
        dependencyStepId: `step-activity-${activityIndex}`,
        executionPolicy: "recommended",
        failureImpact: "degrade",
        notes: unique([
          `${transitMinutes} minute transfer`,
          intent.request.transitPreference === "walk"
            ? "walking-friendly handoff"
            : intent.request.transitPreference === "taxi"
              ? "taxi-first handoff"
              : "flexible transfer mode",
        ]),
      });
      return addMinutes(transitEnd, intent.request.arrivalBufferMinutes + queueBufferMinutes);
    })();

    const endTime = addMinutes(startTime, mealDurationMinutes);
    steps.push({
      stepId: normalizeStepId("meal"),
      stepType: "meal",
      targetId: restaurant.restaurantId,
      targetName: restaurant.name,
      startTime,
      endTime,
      durationMinutes: mealDurationMinutes,
      bufferBeforeMinutes: intent.request.arrivalBufferMinutes + queueBufferMinutes,
      dependencyStepId: steps.filter((step) => step.stepType === "transit").at(-1)?.stepId,
      executionPolicy: "required",
      failureImpact: "blocker",
      notes: unique([
        `${restaurant.cuisine}`,
        `queue about ${queue.queueMinutes} minutes`,
        queue.queueRequired ? "advance queue recommended" : "no advance queue needed",
        ...coreStep.notes,
      ]),
    });
    previousCoreStep = coreStep;
    previousCoreEnd = endTime;
  }

  const extraActivity = addOnDraft ? await getActivity(addOnDraft.targetId).catch(() => undefined) : undefined;
  const extraTarget = extraActivity
    ? { targetId: extraActivity.activityId, targetName: extraActivity.name }
    : pickDefaultExtraActivity(intent);
  const lastStepEnd = steps.at(-1)?.endTime ?? previousCoreEnd ?? planStart;
  const targetEnd = addMinutes(planStart, targetPlanMinutes);
  const extraStart = addMinutes(lastStepEnd, 15);
  const remainingMinutes = diffMinutes(extraStart, targetEnd);
  const shouldAppendExtraAddOn =
    Boolean(addOnDraft)
    && activityDrafts.length === 1
    && coreSequence.at(-1)?.stepType === "meal"
    && remainingMinutes >= 45;

  if (shouldAppendExtraAddOn) {
    steps.push({
      stepId: normalizeStepId("add_on"),
      stepType: "add_on",
      targetId: extraTarget.targetId,
      targetName: extraTarget.targetName,
      startTime: extraStart,
      endTime: addMinutes(extraStart, Math.min(75, remainingMinutes)),
      durationMinutes: Math.min(75, remainingMinutes),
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
  structureDecision?: PlanStructureDecision,
): Promise<EvaluatedDraftPlan> {
  const steps = await normalizeSteps(intent, plan.steps, structureDecision);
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
    activities,
    restaurants,
    activitiesById: new Map(activities.map((activity) => [activity.activityId, activity])),
    restaurantsById: new Map(restaurants.map((restaurant) => [restaurant.restaurantId, restaurant])),
  };
}

function buildSyntheticActivityDraft(
  targetId: string,
  notes: string[],
): DraftPlanStep {
  return {
    stepType: "activity",
    targetId,
    startTime: "00:00",
    endTime: "00:00",
    notes,
  };
}

function pickPrimaryActivityDraft(
  intent: ParsedIntent,
  activityDrafts: Array<DraftPlanStep & { stepType: "activity" }>,
  catalog: CandidateCatalog,
): DraftPlanStep & { stepType: "activity" } {
  const explicitPrefs = resolvePrimaryAnchorPreferences(intent);

  if (explicitPrefs.length === 0) {
    return activityDrafts[0];
  }

  for (const draft of activityDrafts) {
    const activity = catalog.activitiesById.get(draft.targetId);
    if (activity && matchesExplicitPrimaryActivityPreference(activity, explicitPrefs)) {
      return draft;
    }
  }

  return activityDrafts[0];
}

function buildBaseFallbackDraftPlan(intent: ParsedIntent, catalog: CandidateCatalog): DraftPlanCandidate | undefined {
  const explicitPrefs = resolvePrimaryAnchorPreferences(intent);
  const activity =
    catalog.activities.find((item) => matchesExplicitPrimaryActivityPreference(item, explicitPrefs))
    ?? catalog.activities[0];
  const restaurant = catalog.restaurants[0];

  if (!activity || !restaurant) {
    return undefined;
  }

  return {
    title: `${activity.name} + ${restaurant.name}`,
    steps: [
      buildSyntheticActivityDraft(activity.activityId, ["base mainline fallback around the requested primary activity"]),
      {
        stepType: "meal",
        targetId: restaurant.restaurantId,
        startTime: "00:00",
        endTime: "00:00",
        notes: ["base mainline fallback meal"],
      },
    ],
    notes: ["planner base fallback synthesized from nearby primary activity and meal candidates"],
  };
}

function buildLocalMainlineTitle(intent: ParsedIntent, activity: ActivityOption, restaurant: RestaurantOption): string {
  const groupLabel =
    intent.groupProfile.groupType === "couple"
      ? "约会"
      : intent.groupProfile.groupType === "friends"
        ? "朋友出游"
        : intent.groupProfile.groupType === "family"
          ? "家庭出游"
          : "附近出游";

  return `${groupLabel}｜${activity.name} + ${restaurant.name}`;
}

function rankActivitiesForBaseMainline(intent: ParsedIntent, activities: ActivityOption[]): ActivityOption[] {
  const explicitPrefs = resolvePrimaryAnchorPreferences(intent);
  const matchedActivities = explicitPrefs.length > 0
    ? activities.filter((activity) => matchesExplicitPrimaryActivityPreference(activity, explicitPrefs))
    : [];
  const pool = matchedActivities.length > 0 ? matchedActivities : activities;

  return pool
    .filter((activity) => checkActivityFit(intent, activity).passed)
    .sort((left, right) => {
      const leftHit = matchesExplicitPrimaryActivityPreference(left, explicitPrefs);
      const rightHit = matchesExplicitPrimaryActivityPreference(right, explicitPrefs);

      if (leftHit !== rightHit) {
        return leftHit ? -1 : 1;
      }

      const leftProfile = getActivityProfile(left);
      const rightProfile = getActivityProfile(right);
      const leftRigid = leftProfile.stretchable ? 0 : 1;
      const rightRigid = rightProfile.stretchable ? 0 : 1;
      if (leftRigid !== rightRigid) {
        return rightRigid - leftRigid;
      }

      return left.distanceKm - right.distanceKm;
    });
}

function rankRestaurantsForBaseMainline(intent: ParsedIntent, restaurants: RestaurantOption[]): RestaurantOption[] {
  const substantiveRequested = wantsSubstantiveMeal(intent);

  return restaurants
    .filter((restaurant) => checkRestaurantFit(intent, restaurant).passed)
    .sort((left, right) => {
      const leftQuick = isQuickSipVenue(left);
      const rightQuick = isQuickSipVenue(right);

      if (substantiveRequested && leftQuick !== rightQuick) {
        return leftQuick ? 1 : -1;
      }

      if (left.queueMinutes !== right.queueMinutes) {
        return left.queueMinutes - right.queueMinutes;
      }

      return left.distanceKm - right.distanceKm;
    });
}

function buildLocalBaseMainlineDrafts(
  intent: ParsedIntent,
  catalog: CandidateCatalog,
): DraftPlanCandidate[] {
  const activities = rankActivitiesForBaseMainline(intent, catalog.activities);
  const restaurants = rankRestaurantsForBaseMainline(intent, catalog.restaurants);

  if (!activities.length || !restaurants.length) {
    return [];
  }

  const drafts: DraftPlanCandidate[] = [];
  const seenKeys = new Set<string>();
  for (const activity of activities.slice(0, 2)) {
    for (const restaurant of restaurants.slice(0, 3)) {
      const key = `${activity.activityId}::${restaurant.restaurantId}`;
      if (seenKeys.has(key)) {
        continue;
      }
      seenKeys.add(key);
      drafts.push({
        title: buildLocalMainlineTitle(intent, activity, restaurant),
        steps: [
          buildSyntheticActivityDraft(activity.activityId, ["local base mainline activity anchor"]),
          {
            stepType: "meal",
            targetId: restaurant.restaurantId,
            startTime: "00:00",
            endTime: "00:00",
            notes: ["local base mainline meal anchor"],
          },
        ],
        notes: ["local base mainline synthesized before llm expansion"],
      });
      if (drafts.length >= 2) {
        return drafts;
      }
    }
  }

  return drafts;
}

function assessPlanMainlinePriority(steps: PlanStep[]): number {
  const activityCount = steps.filter((step) => step.stepType === "activity").length;
  const optionalCount = steps.filter((step) => step.stepType === "add_on").length;
  const transitCount = steps.filter((step) => step.stepType === "transit").length;

  return 100 - (activityCount - 1) * 20 - optionalCount * 15 - Math.max(0, transitCount - 1) * 5;
}

function pickSecondaryActivity(
  intent: ParsedIntent,
  primaryActivityId: string,
  catalog: CandidateCatalog,
  placement: "before_meal" | "after_meal",
): ActivityOption | undefined {
  const preferredKinds =
    placement === "after_meal"
      ? ["tea_house", "park", "citywalk", "arcade_mall_entertainment", "generic_indoor", "generic_outdoor"]
      : ["museum_exhibition", "arcade_mall_entertainment", "citywalk", "park", "tea_house", "generic_indoor", "generic_outdoor"];

  const candidates = catalog.activities.filter((activity) => activity.activityId !== primaryActivityId);

  const preferred = candidates.find((activity) => {
    const profile = getActivityProfile(activity);
    return preferredKinds.includes(profile.kind) && activity.distanceKm <= intent.request.maxDistanceKm;
  });

  return preferred ?? candidates[0];
}

function alignPlanToStructure(
  plan: DraftPlanCandidate,
  structureDecision: PlanStructureDecision,
  catalog: CandidateCatalog,
  intent: ParsedIntent,
): DraftPlanCandidate {
  const activityDrafts = plan.steps.filter((step): step is DraftPlanStep & { stepType: "activity" } => step.stepType === "activity");
  const mealDraft = plan.steps.find((step): step is DraftPlanStep & { stepType: "meal" } => step.stepType === "meal");
  const addOnDraft = plan.steps.find((step) => step.stepType === "add_on");

  if (!activityDrafts.length || !mealDraft) {
    return plan;
  }

  const primaryActivityDraft = pickPrimaryActivityDraft(intent, activityDrafts, catalog);
  const remainingActivityDrafts = activityDrafts.filter((step) => step !== primaryActivityDraft);
  const secondBeforeMeal = activityDrafts[1];
  const secondAfterMeal = remainingActivityDrafts.find((step) => plan.steps.indexOf(step) > plan.steps.indexOf(mealDraft));

  if (structureDecision.template === "two_activities_then_meal") {
    const syntheticSecondary = pickSecondaryActivity(intent, primaryActivityDraft.targetId, catalog, "before_meal");
    const secondary =
      secondBeforeMeal ??
      (syntheticSecondary
        ? buildSyntheticActivityDraft(
            syntheticSecondary.activityId,
            ["secondary activity inserted to satisfy richer plan structure"],
          )
        : undefined);

    if (!secondary) {
      return { ...plan, steps: [primaryActivityDraft, mealDraft], notes: unique([...plan.notes, "structure fallback: secondary activity unavailable"]) };
    }

    return {
      ...plan,
      steps: [primaryActivityDraft, secondary, mealDraft],
      notes: unique([...plan.notes, "structure materialized: two_activities_then_meal"]),
    };
  }

  if (structureDecision.template === "activity_meal_activity") {
    const syntheticSecondary = pickSecondaryActivity(intent, primaryActivityDraft.targetId, catalog, "after_meal");
    const secondary =
      secondAfterMeal ??
      (syntheticSecondary
        ? buildSyntheticActivityDraft(
            syntheticSecondary.activityId,
            ["post-meal activity inserted to satisfy richer plan structure"],
          )
        : undefined);

    if (!secondary) {
      return { ...plan, steps: [primaryActivityDraft, mealDraft], notes: unique([...plan.notes, "structure fallback: post-meal activity unavailable"]) };
    }

    return {
      ...plan,
      steps: [primaryActivityDraft, mealDraft, secondary],
      notes: unique([...plan.notes, "structure materialized: activity_meal_activity"]),
    };
  }

  if (structureDecision.template === "single_activity_then_meal" || structureDecision.template === "long_activity_then_meal") {
    return {
      ...plan,
      steps: [primaryActivityDraft, mealDraft],
      notes: addOnDraft
        ? unique([...plan.notes, "stable mainline preferred: optional follow-up is kept out of the base structure"])
        : plan.notes,
    };
  }

  return plan;
}

async function validateDraftPlanCandidates(
  intent: ParsedIntent,
  plan: DraftPlanCandidate,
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

  const hasCore = sanitizedSteps.some((step) => step.stepType === "activity") && sanitizedSteps.some((step) => step.stepType === "meal");
  if (!hasCore) {
    return {
      valid: false,
      invalidReasons,
      sanitizedSteps,
    };
  }

  const explicitPrefs = extractExplicitPrimaryActivityPreferences(intent);
  if (explicitPrefs.length > 0) {
    const anchorPrefs = resolvePrimaryAnchorPreferences(intent);
    const hasFeasibleAnchorCandidate = catalog.activities.some((activity) => {
      if (!matchesExplicitPrimaryActivityPreference(activity, anchorPrefs)) {
        return false;
      }

      return checkActivityFit(intent, activity).passed;
    });
    const primaryActivityDraft = sanitizedSteps.find((step): step is DraftPlanStep & { stepType: "activity" } => step.stepType === "activity");
    const primaryActivity = primaryActivityDraft
      ? (catalog.activitiesById.get(primaryActivityDraft.targetId)
        ?? await getOutingProvider().getActivity(primaryActivityDraft.targetId).catch(() => undefined))
      : undefined;

    if (hasFeasibleAnchorCandidate && (!primaryActivity || !matchesExplicitPrimaryActivityPreference(primaryActivity, anchorPrefs))) {
      invalidReasons.push("explicit_primary_activity_preference_missed");
      return {
        valid: false,
        invalidReasons,
        sanitizedSteps,
      };
    }
  }

  return {
    valid: true,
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
  const structureDecision = selectPlanStructure(effectiveIntent, activityCandidates);
  const candidateCatalog = buildCandidateCatalog(activityCandidates, restaurantCandidates);
  const localBaseDrafts = buildLocalBaseMainlineDrafts(effectiveIntent, candidateCatalog);
  const shouldPreferLocalPlanning = shouldUseLocalMainlinePlanning(effectiveIntent) && localBaseDrafts.length > 0;
  const result = shouldPreferLocalPlanning
    ? { plans: [] }
    : await runPlanningAgent(effectiveIntent, preferenceSummary, {
      ...options,
      weatherContext,
      activityPlanningBias,
      structureDecision,
    });
  const validatedPlans = (
    await Promise.all([...localBaseDrafts, ...result.plans].slice(0, 4).map(async (rawPlan) => {
      const alignedPlan = alignPlanToStructure(rawPlan, structureDecision, candidateCatalog, effectiveIntent);
      const validation = await validateDraftPlanCandidates(effectiveIntent, alignedPlan, candidateCatalog);
      return {
        ...alignedPlan,
        steps: validation.sanitizedSteps,
        notes: unique([
          ...alignedPlan.notes,
          ...validation.invalidReasons,
          `structure template: ${structureDecision.template}`,
          `structure reason: ${structureDecision.reason}`,
        ]),
        valid: validation.valid,
      };
    }))
  )
    .filter((plan) => plan.valid)
    .map(({ valid: _valid, ...plan }) => plan);
  if (!validatedPlans.length) {
    const fallbackPlan = buildBaseFallbackDraftPlan(effectiveIntent, candidateCatalog);
    if (fallbackPlan) {
      validatedPlans.push(fallbackPlan);
    }
  }
  const evaluated = await Promise.all(
    validatedPlans.map((plan) => evaluateDraftPlan(effectiveIntent, plan, weatherContext, structureDecision)),
  );

  const plans = evaluated
    .sort((left, right) => {
      const leftPrimary = left.steps.find((step) => step.stepType === "activity");
      const rightPrimary = right.steps.find((step) => step.stepType === "activity");
      const explicitPrefs = resolvePrimaryAnchorPreferences(effectiveIntent);
      const leftActivity = leftPrimary ? candidateCatalog.activitiesById.get(leftPrimary.targetId) : undefined;
      const rightActivity = rightPrimary ? candidateCatalog.activitiesById.get(rightPrimary.targetId) : undefined;
      const leftHit = leftActivity && matchesExplicitPrimaryActivityPreference(leftActivity, explicitPrefs);
      const rightHit = rightActivity && matchesExplicitPrimaryActivityPreference(rightActivity, explicitPrefs);

      if (leftHit !== rightHit) {
        return leftHit ? -1 : 1;
      }

      const mainlineDelta = assessPlanMainlinePriority(right.steps) - assessPlanMainlinePriority(left.steps);
      if (mainlineDelta !== 0) {
        return mainlineDelta;
      }

      return right.score - left.score;
    })
    .filter((plan, index, all) => all.findIndex((candidate) => {
      const candidateActivity = candidate.steps.find((step) => step.stepType === "activity")?.targetId ?? "";
      const candidateMeal = candidate.steps.find((step) => step.stepType === "meal")?.targetId ?? "";
      const planActivity = plan.steps.find((step) => step.stepType === "activity")?.targetId ?? "";
      const planMeal = plan.steps.find((step) => step.stepType === "meal")?.targetId ?? "";
      return candidateActivity === planActivity && candidateMeal === planMeal;
    }) === index)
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
