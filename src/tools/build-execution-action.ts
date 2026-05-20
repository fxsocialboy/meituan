import { randomUUID } from "node:crypto";

import { executionActionSchema, type ExecutionAction } from "../domain/execution.js";

type BuildExecutionActionInput = {
  actionType: ExecutionAction["actionType"];
  planId: string;
  success: boolean;
  referenceId?: string;
  message?: string;
  failureReason?: string;
  skipped?: boolean;
  blocking?: boolean;
  degraded?: boolean;
  retryable?: boolean;
  outcomeCode?: ExecutionAction["outcomeCode"];
};

export function buildExecutionAction(input: BuildExecutionActionInput): ExecutionAction {
  return executionActionSchema.parse({
    actionId: randomUUID(),
    actionType: input.actionType,
    planId: input.planId,
    status: input.skipped ? "skipped" : input.success ? "succeeded" : "failed",
    referenceId: input.referenceId,
    message: input.message ?? "",
    failureReason: input.success && !input.skipped ? undefined : input.failureReason,
    blocking: input.blocking ?? false,
    degraded: input.degraded ?? false,
    retryable: input.retryable ?? false,
    outcomeCode: input.outcomeCode ?? (input.skipped ? "skipped" : "confirmed"),
  });
}
