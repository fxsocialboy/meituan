import { getLifecycleAggregateByPlanId } from "./plan-store.js";
import { logEvent } from "./logger.js";
export class ExecutionGateError extends Error {
    decision;
    constructor(decision) {
        super(decision.message);
        this.name = "ExecutionGateError";
        this.decision = decision;
    }
}
function block(decision) {
    throw new ExecutionGateError({ ...decision, allowed: false });
}
export function ensurePlanApprovedForExecution(planId) {
    const aggregate = getLifecycleAggregateByPlanId(planId);
    if (!aggregate) {
        block({
            planId,
            blockedReason: "plan_not_found",
            message: `Plan ${planId} not found.`,
        });
    }
    const requestId = aggregate.requestId;
    const planningCycle = aggregate.planningCycle;
    const approvedPlanId = planningCycle?.approvedPlanId;
    const cycleStatus = planningCycle?.status;
    if (!planningCycle) {
        block({
            planId,
            requestId,
            blockedReason: "cycle_not_found",
            message: "This plan has no stored review result and cannot be confirmed yet.",
        });
    }
    if (cycleStatus === "needs_replan") {
        block({
            planId,
            requestId,
            cycleStatus,
            approvedPlanId,
            blockedReason: "planning_still_replanning",
            message: "This request is still in replanning and cannot be confirmed yet.",
        });
    }
    if (cycleStatus === "failed_after_max_rounds") {
        block({
            planId,
            requestId,
            cycleStatus,
            approvedPlanId,
            blockedReason: "planning_failed_after_max_rounds",
            message: "This result is best-effort only and cannot be confirmed because review never approved a plan.",
        });
    }
    if (cycleStatus !== "approved") {
        block({
            planId,
            requestId,
            cycleStatus,
            approvedPlanId,
            blockedReason: "cycle_not_approved",
            message: "This request has not reached an approved review state and cannot be confirmed yet.",
        });
    }
    if (!approvedPlanId || approvedPlanId !== planId) {
        block({
            planId,
            requestId,
            cycleStatus,
            approvedPlanId,
            blockedReason: "plan_not_approved",
            message: approvedPlanId
                ? `Only the approved plan ${approvedPlanId} can be confirmed for this request.`
                : "No approved plan is available for confirmation.",
        });
    }
    const judgement = aggregate.planJudgements.find((item) => item.planId === planId);
    if (!judgement) {
        block({
            planId,
            requestId,
            cycleStatus,
            approvedPlanId,
            blockedReason: "judgement_missing",
            message: "The selected plan is missing its review judgement and cannot be confirmed.",
        });
    }
    if (judgement.decision !== "pass") {
        block({
            planId,
            requestId,
            cycleStatus,
            approvedPlanId,
            blockedReason: "judgement_not_passed",
            message: `The selected plan did not pass review (${judgement.decision}) and cannot be confirmed.`,
        });
    }
    const decision = {
        allowed: true,
        planId,
        requestId,
        cycleStatus,
        approvedPlanId,
        message: "Execution approval granted.",
    };
    logEvent({
        component: "execution-gate",
        eventType: "execution.gate_passed",
        requestId,
        planId,
        payload: {
            cycleStatus,
            approvedPlanId,
        },
    });
    return decision;
}
export function logExecutionGateBlocked(error) {
    logEvent({
        component: "execution-gate",
        eventType: "execution.gate_blocked",
        requestId: error.decision.requestId,
        planId: error.decision.planId,
        payload: {
            blockedReason: error.decision.blockedReason,
            cycleStatus: error.decision.cycleStatus,
            approvedPlanId: error.decision.approvedPlanId,
            message: error.decision.message,
        },
    });
}
