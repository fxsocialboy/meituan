import { randomUUID } from "node:crypto";
import { executionActionSchema } from "../domain/execution.js";
export function buildExecutionAction(input) {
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
