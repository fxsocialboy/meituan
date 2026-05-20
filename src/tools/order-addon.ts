import { type ExecutionAction } from "../domain/execution.js";
import { getOutingProvider } from "../providers/index.js";
import { buildExecutionAction } from "./build-execution-action.js";

export async function orderAddon(planId: string, addon: string): Promise<ExecutionAction> {
  const executionConfig = await getOutingProvider().getExecutionConfig(`order_addon:${addon}`);

  if (!executionConfig) {
    return buildExecutionAction({
      actionType: "order_addon",
      planId,
      success: false,
      skipped: true,
      blocking: false,
      retryable: false,
      outcomeCode: "skipped",
      degraded: false,
      failureReason: `No mock configuration exists for add-on ${addon}.`,
    });
  }

  return buildExecutionAction({
    actionType: "order_addon",
    planId,
    success: executionConfig.success,
    referenceId: `${executionConfig.prefix}-${addon}`,
    blocking: executionConfig.blocksReadyToGo,
    retryable: executionConfig.retryable,
    outcomeCode: executionConfig.success ? executionConfig.outcomeCode : "rejected",
    degraded: executionConfig.degradesPlan,
    failureReason: executionConfig.failureReason,
  });
}
