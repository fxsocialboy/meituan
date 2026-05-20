import { listLifecycleAggregates } from "./plan-store.js";
function matchesIntent(intent, aggregate) {
    const previousIntent = aggregate.intent;
    if (!previousIntent) {
        return false;
    }
    if (previousIntent.outingMode === intent.outingMode) {
        return true;
    }
    return previousIntent.groupProfile.groupType === intent.groupProfile.groupType;
}
export function getRelevantHistory(intent) {
    return listLifecycleAggregates().filter((aggregate) => matchesIntent(intent, aggregate));
}
export function getRecentHistory(limit = 10) {
    return listLifecycleAggregates().slice(0, limit);
}
