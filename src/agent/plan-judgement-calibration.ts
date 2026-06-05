import { type ParsedIntent } from "../domain/intent.js";
import { type PlanCandidate, type PlanStep } from "../domain/itinerary.js";
import { type PlanJudgement, type JudgementDimensionKey, type JudgementIssue, type PlannerFeedback } from "../domain/plan-judgement.js";
import { type PreJudgeEvidence } from "../domain/plan-prejudge.js";

type ExternalJudgeWeatherContext = {
  weatherCondition?: string;
  effectiveWeatherPreference?: string;
  summary?: string;
};

type CalibrationInput = {
  intent: ParsedIntent;
  plan: PlanCandidate;
  evidence: PreJudgeEvidence;
  externalContext?: {
    weather?: ExternalJudgeWeatherContext;
    extraSignals?: Record<string, unknown>;
  };
  judgement: PlanJudgement;
};

function appendUnique(values: string[], value: string) {
  if (value && !values.includes(value)) {
    values.push(value);
  }
}

function cloneJudgement(judgement: PlanJudgement): PlanJudgement {
  return {
    ...judgement,
    dimensionScores: judgement.dimensionScores.map((score) => ({ ...score, reasons: [...score.reasons] })),
    blockingIssues: judgement.blockingIssues.map((issue) => ({ ...issue })),
    warnings: judgement.warnings.map((issue) => ({ ...issue })),
    strengths: [...judgement.strengths],
    plannerFeedback: {
      ...judgement.plannerFeedback,
      instructions: [...judgement.plannerFeedback.instructions],
      keep: [...judgement.plannerFeedback.keep],
      change: [...judgement.plannerFeedback.change],
      avoid: [...judgement.plannerFeedback.avoid],
    },
  };
}

function pushIssue(target: JudgementIssue[], issue: JudgementIssue) {
  if (!target.some((item) => item.code === issue.code && item.message === issue.message)) {
    target.push(issue);
  }
}

function getDimensionIndex(judgement: PlanJudgement, key: JudgementDimensionKey): number {
  return judgement.dimensionScores.findIndex((item) => item.key === key);
}

function updateDimension(
  judgement: PlanJudgement,
  key: JudgementDimensionKey,
  options: { delta?: number; cap?: number; floor?: number; reason?: string; blocking?: boolean },
) {
  const index = getDimensionIndex(judgement, key);
  if (index < 0) {
    return;
  }

  const current = judgement.dimensionScores[index];
  let nextScore = current.score + (options.delta ?? 0);
  if (options.cap !== undefined) {
    nextScore = Math.min(nextScore, options.cap);
  }
  if (options.floor !== undefined) {
    nextScore = Math.max(nextScore, options.floor);
  }
  nextScore = Math.max(0, Math.min(100, Math.round(nextScore)));

  judgement.dimensionScores[index] = {
    ...current,
    score: nextScore,
    weightedScore: Number((nextScore * current.weight).toFixed(2)),
    reasons: options.reason ? [...current.reasons, options.reason] : current.reasons,
    blocking: options.blocking ?? current.blocking,
  };
}

function recomputeTotalScore(judgement: PlanJudgement): PlanJudgement {
  const totalScore = judgement.dimensionScores.reduce((sum, item) => sum + item.weightedScore, 0);
  judgement.totalScore = Math.max(0, Math.min(100, Math.round(totalScore)));
  return judgement;
}

function extractExplicitActivityPreferences(intent: ParsedIntent): string[] {
  return intent.request.activityCategories.filter((category) => category !== "unspecified");
}

function extractExplicitMealPreferences(intent: ParsedIntent): string[] {
  return intent.request.mealCategories.filter((category) => category !== "unspecified");
}

function getPrimaryStep(plan: PlanCandidate, stepType: "activity" | "meal"): PlanStep | undefined {
  return plan.steps.find((step) => step.stepType === stepType);
}

function stepText(step: PlanStep | undefined): string {
  return `${step?.targetName ?? ""} ${step?.targetId ?? ""} ${(step?.notes ?? []).join(" ")}`.toLowerCase();
}

function matchActivityPreference(step: PlanStep | undefined, preferences: string[]): boolean {
  if (!step || preferences.length === 0) {
    return true;
  }

  const text = stepText(step);
  const categoryPatterns: Record<string, RegExp[]> = {
    movie: [/movie|cinema|影城|影院|电影/u],
    ktv: [/ktv|karaoke|唱歌/u],
    walk: [/walk|散步|步行|citywalk/u],
    citywalk: [/citywalk|街区|散步/u],
    shopping: [/shopping|商场|mall|广场/u],
    mall: [/mall|商场|广场/u],
    park: [/park|公园/u],
    playground: [/playground|乐园|儿童/u],
    museum: [/museum|博物馆|美术馆/u],
    exhibition: [/exhibition|展览|展馆/u],
    indoor_play: [/indoor|playground|乐园|游乐/u],
    outdoor_sightseeing: [/outdoor|park|景点|广场|公园/u],
    arcade: [/arcade|电玩|游戏/u],
    performance: [/performance|theatre|剧场|演出/u],
    tea_house: [/tea|茶馆/u],
    sports: [/sports|运动|球/u],
  };

  return preferences.some((preference) => categoryPatterns[preference]?.some((pattern) => pattern.test(text)));
}

function matchMealPreference(step: PlanStep | undefined, preferences: string[]): boolean {
  if (!step || preferences.length === 0) {
    return true;
  }

  const text = stepText(step);
  const categoryPatterns: Record<string, RegExp[]> = {
    hotpot: [/hotpot|火锅/u],
    bbq: [/bbq|barbecue|烧烤/u],
    coffee: [/coffee|咖啡/u],
    tea: [/tea|茶/u],
    dessert: [/dessert|甜品/u],
    snack: [/snack|小吃/u],
    western: [/western|西餐/u],
    chinese: [/chinese|中餐|家常/u],
    japanese: [/japanese|寿司|日料/u],
    korean: [/korean|韩料/u],
    vegetarian: [/vegetarian|素食/u],
    seafood: [/seafood|海鲜/u],
    buffet: [/buffet|自助/u],
    drink: [/drink|bar|酒/u],
  };

  return preferences.some((preference) => categoryPatterns[preference]?.some((pattern) => pattern.test(text)));
}

function stepLooksOutdoor(step: PlanStep | undefined): boolean {
  return /(park|outdoor|walk|citywalk|公园|户外|散步|景点|广场)/u.test(stepText(step));
}

function stepLooksIndoor(step: PlanStep | undefined): boolean {
  return /(indoor|cinema|movie|mall|ktv|museum|影院|影城|商场|ktv|博物馆|室内)/u.test(stepText(step));
}

function appendPlannerFeedback(feedback: PlannerFeedback, kind: "change" | "avoid" | "keep" | "instructions", message: string) {
  appendUnique(feedback[kind], message);
}

function applyExplicitPreferenceCalibration(input: CalibrationInput, judgement: PlanJudgement) {
  const activityPrefs = extractExplicitActivityPreferences(input.intent);
  const mealPrefs = extractExplicitMealPreferences(input.intent);
  const activityStep = getPrimaryStep(input.plan, "activity");
  const mealStep = getPrimaryStep(input.plan, "meal");

  if (activityPrefs.length > 0 && !matchActivityPreference(activityStep, activityPrefs)) {
    updateDimension(judgement, "constraint_satisfaction", {
      delta: -20,
      cap: 74,
      reason: "Primary activity missed an explicit user activity preference.",
      blocking: true,
    });
    updateDimension(judgement, "personalization", {
      delta: -20,
      reason: "The plan does not feel personalized because the requested activity type was missed.",
    });
    pushIssue(judgement.warnings, {
      code: "explicit_activity_preference_missed",
      severity: "warning",
      message: "The main activity does not match the user's explicit requested activity.",
      dimensionKey: "constraint_satisfaction",
      fixHint: "Replace the main activity with one that directly matches the requested activity type.",
    });
    appendPlannerFeedback(judgement.plannerFeedback, "change", "Make the main activity directly match the user's explicit requested activity.");
    appendPlannerFeedback(judgement.plannerFeedback, "avoid", "Do not keep plans whose main activity misses the user's explicit requested activity.");
  }

  if (mealPrefs.length > 0 && !matchMealPreference(mealStep, mealPrefs)) {
    updateDimension(judgement, "constraint_satisfaction", {
      delta: -15,
      cap: 74,
      reason: "Primary meal missed an explicit user meal preference.",
      blocking: true,
    });
    updateDimension(judgement, "personalization", {
      delta: -15,
      reason: "The meal choice misses the user's explicit dining preference.",
    });
    pushIssue(judgement.warnings, {
      code: "explicit_meal_preference_missed",
      severity: "warning",
      message: "The main meal does not match the user's explicit requested dining preference.",
      dimensionKey: "personalization",
      fixHint: "Swap in a meal venue that directly matches the requested dining category.",
    });
    appendPlannerFeedback(judgement.plannerFeedback, "change", "Make the main meal directly match the user's explicit dining preference.");
    appendPlannerFeedback(judgement.plannerFeedback, "avoid", "Do not keep plans whose main meal misses the user's explicit dining preference.");
  }
}

function applyWeatherAndIndoorOutdoorCalibration(input: CalibrationInput, judgement: PlanJudgement) {
  const weatherPreference = input.intent.request.weatherPreference;
  const activityStep = getPrimaryStep(input.plan, "activity");
  const weatherCondition = input.externalContext?.weather?.weatherCondition ?? "unknown";
  const explicitIndoor = weatherPreference === "indoor";
  const explicitOutdoor = weatherPreference === "outdoor";
  const looksIndoor = stepLooksIndoor(activityStep);
  const looksOutdoor = stepLooksOutdoor(activityStep);

  if (explicitIndoor && looksOutdoor) {
    updateDimension(judgement, "constraint_satisfaction", {
      delta: -25,
      cap: 70,
      reason: "The plan violates the user's explicit indoor requirement.",
      blocking: true,
    });
    updateDimension(judgement, "personalization", {
      delta: -12,
      reason: "The activity setup ignores the explicit indoor preference.",
    });
    pushIssue(judgement.blockingIssues, {
      code: "indoor_requirement_violated",
      severity: "blocking",
      message: "The main activity is outdoors even though the user explicitly asked for indoor planning.",
      dimensionKey: "constraint_satisfaction",
      fixHint: "Switch the main activity to an indoor option.",
    });
    appendPlannerFeedback(judgement.plannerFeedback, "change", "Replace the main activity with an indoor option.");
  }

  if (explicitOutdoor && looksIndoor) {
    updateDimension(judgement, "constraint_satisfaction", {
      delta: -25,
      cap: 70,
      reason: "The plan violates the user's explicit outdoor requirement.",
      blocking: true,
    });
    updateDimension(judgement, "personalization", {
      delta: -12,
      reason: "The activity setup ignores the explicit outdoor preference.",
    });
    pushIssue(judgement.blockingIssues, {
      code: "outdoor_requirement_violated",
      severity: "blocking",
      message: "The main activity is indoors even though the user explicitly asked for outdoor planning.",
      dimensionKey: "constraint_satisfaction",
      fixHint: "Switch the main activity to an outdoor option.",
    });
    appendPlannerFeedback(judgement.plannerFeedback, "change", "Replace the main activity with an outdoor option.");
  }

  const badWeather = ["rainy", "storm", "hot", "cold", "windy"].includes(weatherCondition);
  if (badWeather && looksOutdoor && !explicitOutdoor) {
    updateDimension(judgement, "constraint_satisfaction", {
      delta: -8,
      reason: "Bad weather makes the long outdoor main activity less suitable.",
    });
    updateDimension(judgement, "personalization", {
      delta: -10,
      reason: "The weather and activity form are not well matched.",
    });
    updateDimension(judgement, "robustness", {
      delta: -10,
      reason: "The plan is fragile because bad weather could easily degrade the main activity.",
    });
    pushIssue(judgement.warnings, {
      code: "weather_activity_mismatch",
      severity: "warning",
      message: "The current weather makes the main outdoor activity risky or uncomfortable.",
      dimensionKey: "robustness",
      fixHint: "Prefer an indoor main activity or provide a more concrete weather fallback.",
    });
    appendPlannerFeedback(judgement.plannerFeedback, "change", "Adjust the main activity so it fits the current weather better.");
  }
}

function applyRelationshipCalibration(input: CalibrationInput, judgement: PlanJudgement) {
  const groupType = input.intent.groupProfile.groupType;
  const mealStep = getPrimaryStep(input.plan, "meal");
  const activityStep = getPrimaryStep(input.plan, "activity");
  const mealText = stepText(mealStep);
  const activityText = stepText(activityStep);

  if (groupType === "couple" && /(快餐|snack|food court|mall basic|食其家)/u.test(mealText)) {
    updateDimension(judgement, "personalization", {
      delta: -10,
      reason: "The dining choice feels too utilitarian for a couple outing.",
    });
    appendPlannerFeedback(judgement.plannerFeedback, "change", "Use a dining choice with stronger date-night or conversation fit for a couple outing.");
  }

  if (groupType === "family" && /(bar|酒|ktv|adult-focused)/u.test(activityText)) {
    updateDimension(judgement, "personalization", {
      delta: -12,
      reason: "The main activity is weakly matched to a family outing.",
    });
    appendPlannerFeedback(judgement.plannerFeedback, "change", "Use a main activity that is clearly child-friendly or family-friendly.");
  }

  if (groupType === "friends" && /(romantic|date-night|约会)/u.test(mealText)) {
    updateDimension(judgement, "personalization", {
      delta: -6,
      reason: "The dining tone feels more date-oriented than friend-oriented.",
    });
  }
}

function applyTimePacingCalibration(input: CalibrationInput, judgement: PlanJudgement) {
  const activityStep = getPrimaryStep(input.plan, "activity");
  const mealStep = getPrimaryStep(input.plan, "meal");
  const activityPrefs = extractExplicitActivityPreferences(input.intent);
  const mealPrefs = extractExplicitMealPreferences(input.intent);
  const durationHours = input.intent.request.durationHours ?? 0;

  if (activityPrefs.includes("movie") && activityStep?.durationMinutes !== undefined && activityStep.durationMinutes < 110) {
    updateDimension(judgement, "time_pacing", {
      delta: -15,
      reason: "A movie-like activity block is too short to feel realistic.",
    });
  }

  if (activityPrefs.includes("ktv") && activityStep?.durationMinutes !== undefined && activityStep.durationMinutes < 150) {
    updateDimension(judgement, "time_pacing", {
      delta: -15,
      reason: "A KTV-like activity block is too short to feel realistic.",
    });
  }

  if (mealPrefs.some((item) => ["coffee", "tea", "dessert", "drink"].includes(item)) && mealStep?.durationMinutes !== undefined && mealStep.durationMinutes > 80) {
    updateDimension(judgement, "time_pacing", {
      delta: -8,
      reason: "The beverage-style meal block is too long for the requested dining style.",
    });
  }

  if (durationHours >= 5 && input.plan.steps.filter((step) => step.stepType === "activity").length <= 1) {
    updateDimension(judgement, "time_pacing", {
      delta: -8,
      reason: "The structure feels thin for a larger time window.",
    });
  }

  if (input.evidence.durationFit === "short" || input.evidence.durationFit === "long") {
    updateDimension(judgement, "time_pacing", {
      delta: -12,
      reason: "Pre-judge evidence already indicates poor duration fit.",
      blocking: true,
    });
  }
}

export function calibratePlanJudgement(input: CalibrationInput): PlanJudgement {
  const judgement = cloneJudgement(input.judgement);

  applyExplicitPreferenceCalibration(input, judgement);
  applyWeatherAndIndoorOutdoorCalibration(input, judgement);
  applyRelationshipCalibration(input, judgement);
  applyTimePacingCalibration(input, judgement);

  return recomputeTotalScore(judgement);
}
