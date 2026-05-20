import { type ExecutionAction } from "../domain/execution.js";
import { getOutingProvider } from "../providers/index.js";
import { buildExecutionAction } from "./build-execution-action.js";

export async function reserveRestaurant(planId: string, restaurantId: string): Promise<ExecutionAction> {
  const provider = getOutingProvider();
  const executionConfig = await provider.getExecutionConfig("reserve_restaurant");
  const availability = await provider.getRestaurantAvailability(restaurantId);

  if (!executionConfig || !availability) {
    return buildExecutionAction({
      actionType: "reserve_restaurant",
      planId,
      success: false,
      blocking: true,
      retryable: executionConfig?.retryable ?? false,
      outcomeCode: executionConfig?.outcomeCode ?? "rejected",
      degraded: executionConfig?.degradesPlan ?? false,
      failureReason: "Reservation configuration or restaurant availability was missing.",
    });
  }

  return buildExecutionAction({
    actionType: "reserve_restaurant",
    planId,
    success: executionConfig.success && availability.available,
    referenceId: `${executionConfig.prefix}-${availability.referenceId}`,
    blocking: executionConfig.blocksReadyToGo,
    retryable: executionConfig.retryable,
    outcomeCode: executionConfig.success && availability.available ? executionConfig.outcomeCode : "rejected",
    degraded: executionConfig.degradesPlan,
    failureReason: "Restaurant reservation could not be confirmed.",
  });
}
