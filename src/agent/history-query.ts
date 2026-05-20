import { listLifecycleAggregates } from "./plan-store.js";
import { type ParsedIntent } from "../domain/intent.js";
import { type RequestLifecycleAggregate } from "../domain/lifecycle.js";

function matchesIntent(intent: ParsedIntent, aggregate: RequestLifecycleAggregate): boolean {
  const previousIntent = aggregate.intent;

  if (!previousIntent) {
    return false;
  }

  if (previousIntent.outingMode === intent.outingMode) {
    return true;
  }

  return previousIntent.groupProfile.groupType === intent.groupProfile.groupType;
}

export function getRelevantHistory(intent: ParsedIntent): RequestLifecycleAggregate[] {
  return listLifecycleAggregates().filter((aggregate) => matchesIntent(intent, aggregate));
}

export function getRecentHistory(limit = 10): RequestLifecycleAggregate[] {
  return listLifecycleAggregates().slice(0, limit);
}
