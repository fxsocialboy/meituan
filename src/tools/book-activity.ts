import { type ExecutionAction } from "../domain/execution.js";
import { getOutingProvider } from "../providers/index.js";
import { buildExecutionAction } from "./build-execution-action.js";

export async function bookActivity(planId: string, activityId: string): Promise<ExecutionAction> {
  const provider = getOutingProvider();
  const executionConfig = await provider.getExecutionConfig("book_activity");
  const availability = await provider.getActivityAvailability(activityId);

  if (!executionConfig || !availability) {
    return buildExecutionAction({
      actionType: "book_activity",
      planId,
      success: false,
      blocking: true,
      retryable: executionConfig?.retryable ?? false,
      outcomeCode: executionConfig?.outcomeCode ?? "rejected",
      degraded: executionConfig?.degradesPlan ?? false,
      failureReason: "Activity booking configuration or availability was missing.",
    });
  }

  return buildExecutionAction({
    actionType: "book_activity",
    planId,
    success: executionConfig.success && availability.available,
    referenceId: `${executionConfig.prefix}-${activityId}`,
    blocking: executionConfig.blocksReadyToGo,
    retryable: executionConfig.retryable,
    outcomeCode: executionConfig.success && availability.available ? executionConfig.outcomeCode : "rejected",
    degraded: executionConfig.degradesPlan,
    failureReason: "Activity booking failed.",
  });
}
