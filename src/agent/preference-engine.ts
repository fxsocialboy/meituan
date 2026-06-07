import { type ParsedIntent } from "../domain/intent.js";
import { type PreferenceSummary, type RequestLifecycleAggregate, type TripFeedback } from "../domain/lifecycle.js";

function pushUnique(values: string[], value: string | undefined) {
  if (value && !values.includes(value)) {
    values.push(value);
  }
}

function keepMobilityDefaultForCurrentRequest(rawText: string, need: string): boolean {
  if (need !== "stroller-friendly") {
    return true;
  }

  return /婴儿车|推车|童车|stroller|pram|buggy/iu.test(rawText);
}

function summarizeQueueTolerance(history: RequestLifecycleAggregate[]): PreferenceSummary["queueTolerance"] {
  const negativeQueueSignals = history.flatMap((aggregate) => aggregate.feedback?.normalizedSignals ?? []).filter((signal) => signal.includes("queue"));

  if (negativeQueueSignals.length >= 2) {
    return "low";
  }

  if (negativeQueueSignals.length === 0) {
    return "high";
  }

  return "medium";
}

function collectFromFeedback(summary: PreferenceSummary, feedback: TripFeedback | undefined) {
  if (!feedback) {
    return;
  }

  for (const liked of feedback.liked) {
    pushUnique(summary.positiveSignals, liked);
  }

  for (const disliked of feedback.disliked) {
    pushUnique(summary.negativeSignals, disliked);
  }

  for (const signal of feedback.normalizedSignals) {
    if (signal.includes("prefer_")) {
      pushUnique(summary.positiveSignals, signal);
    } else {
      pushUnique(summary.negativeSignals, signal);
    }
  }

  if (feedback.budgetFit === "good" || feedback.budgetFit === "under") {
    summary.preferredBudgetLevel ??= "medium";
  }

  if (feedback.weatherFit === "good") {
    summary.preferredWeatherPreference ??= "flexible";
  }

  for (const addOn of feedback.addOnFeedback) {
    if ((addOn.rating ?? 0) >= 4 && !summary.preferredAddOns.includes(addOn.addon)) {
      summary.preferredAddOns.push(addOn.addon);
    }

    if ((addOn.rating ?? 0) > 0 && (addOn.rating ?? 0) <= 2 && !summary.dislikedAddOns.includes(addOn.addon)) {
      summary.dislikedAddOns.push(addOn.addon);
    }
  }
}

export function buildPreferenceSummary(history: RequestLifecycleAggregate[]): PreferenceSummary {
  const summary: PreferenceSummary = {
    preferredActivityTypes: [],
    preferredCuisines: [],
    avoidedActivityTypes: [],
    avoidedCuisines: [],
    preferredAddOns: [],
    dislikedAddOns: [],
    preferredBudgetLevel: undefined,
    preferredWeatherPreference: undefined,
    mobilityDefaults: [],
    queueTolerance: summarizeQueueTolerance(history),
    positiveSignals: [],
    negativeSignals: [],
  };

  for (const aggregate of history) {
    for (const plan of aggregate.plans) {
      const meal = plan.steps.find((step) => step.stepType === "meal");
      const activity = plan.steps.find((step) => step.stepType === "activity");

      if (aggregate.feedback?.overallRating && aggregate.feedback.overallRating >= 4) {
        pushUnique(summary.preferredCuisines, meal?.targetName);
        pushUnique(summary.preferredActivityTypes, activity?.targetName);
      }

      if (aggregate.feedback?.overallRating && aggregate.feedback.overallRating <= 2) {
        pushUnique(summary.avoidedCuisines, meal?.targetName);
        pushUnique(summary.avoidedActivityTypes, activity?.targetName);
      }
    }

    if (aggregate.intent) {
      if (aggregate.feedback?.overallRating && aggregate.feedback.overallRating >= 4) {
        summary.preferredBudgetLevel ??= aggregate.intent.request.budgetLevel;
        summary.preferredWeatherPreference ??= aggregate.intent.request.weatherPreference;
      }

      for (const need of aggregate.intent.request.mobilityNeeds) {
        if (!summary.mobilityDefaults.includes(need)) {
          summary.mobilityDefaults.push(need);
        }
      }
    }

    collectFromFeedback(summary, aggregate.feedback);
  }

  return summary;
}

export function applyPreferenceDefaults(intent: ParsedIntent, preferenceSummary: PreferenceSummary | undefined): ParsedIntent {
  if (!preferenceSummary) {
    return intent;
  }

  const mobilityDefaults = preferenceSummary.mobilityDefaults.filter((need) => keepMobilityDefaultForCurrentRequest(intent.request.rawText, need));

  return {
    ...intent,
    request: {
      ...intent.request,
      weatherPreference:
        intent.request.weatherPreference === "flexible"
          ? preferenceSummary.preferredWeatherPreference ?? intent.request.weatherPreference
          : intent.request.weatherPreference,
      budgetLevel:
        intent.request.budgetLevel === "medium"
          ? preferenceSummary.preferredBudgetLevel ?? intent.request.budgetLevel
          : intent.request.budgetLevel,
      mobilityNeeds: intent.request.mobilityNeeds.length > 0 ? intent.request.mobilityNeeds : mobilityDefaults,
    },
    optionalAddOns:
      intent.optionalAddOns.length > 0
        ? intent.optionalAddOns
        : preferenceSummary.preferredAddOns.filter((addon) => !preferenceSummary.dislikedAddOns.includes(addon)),
  };
}

export function buildPreferencePromptBlock(preferenceSummary: PreferenceSummary | undefined): string | undefined {
  if (!preferenceSummary) {
    return undefined;
  }

  const lines = [
    `preferred activities: ${preferenceSummary.preferredActivityTypes.join(", ") || "none"}`,
    `preferred cuisines: ${preferenceSummary.preferredCuisines.join(", ") || "none"}`,
    `avoid activities: ${preferenceSummary.avoidedActivityTypes.join(", ") || "none"}`,
    `avoid cuisines: ${preferenceSummary.avoidedCuisines.join(", ") || "none"}`,
    `preferred add-ons: ${preferenceSummary.preferredAddOns.join(", ") || "none"}`,
    `queue tolerance: ${preferenceSummary.queueTolerance}`,
    `positive signals: ${preferenceSummary.positiveSignals.join(", ") || "none"}`,
    `negative signals: ${preferenceSummary.negativeSignals.join(", ") || "none"}`,
  ];

  return ["Prior outing preference summary:", ...lines].join("\n");
}
