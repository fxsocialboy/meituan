import { getLifecycleAggregateByPlanId } from "./plan-store.js";
import { logEvent } from "./logger.js";
import { type RequestLifecycleAggregate } from "../domain/lifecycle.js";
import { type PlanJudgement } from "../domain/plan-judgement.js";
import { resolveRequestedTimeBudget } from "./time-budget.js";

export type ExecutionGateBlockedReason =
  | "plan_not_found"
  | "cycle_not_found"
  | "cycle_not_approved"
  | "planning_still_replanning"
  | "planning_failed_after_max_rounds"
  | "plan_not_approved"
  | "judgement_missing"
  | "judgement_not_passed";

export type ExecutionGateDecision = {
  allowed: boolean;
  planId: string;
  requestId?: string;
  blockedReason?: ExecutionGateBlockedReason;
  cycleStatus?: string;
  approvedPlanId?: string;
  message: string;
};

export class ExecutionGateError extends Error {
  decision: ExecutionGateDecision;

  constructor(decision: ExecutionGateDecision) {
    super(decision.message);
    this.name = "ExecutionGateError";
    this.decision = decision;
  }
}

function block(decision: Omit<ExecutionGateDecision, "allowed">): never {
  throw new ExecutionGateError({ ...decision, allowed: false });
}

function resolveJudgementForPlan(aggregate: RequestLifecycleAggregate, planId: string): PlanJudgement | undefined {
  return aggregate.planJudgements.find((item) => item.planId === planId);
}

function parseClockMinutes(value?: string): number | undefined {
  if (!value) {
    return undefined;
  }

  const match = value.match(/^(\d{1,2}):(\d{2})$/u);
  if (!match) {
    return undefined;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return undefined;
  }

  return (hours * 60) + minutes;
}

function exceedsRequestedTimeWindow(aggregate: RequestLifecycleAggregate, planId: string): boolean {
  const plan = aggregate.plans.find((item) => item.planId === planId);
  const startMinutes = parseClockMinutes(aggregate.intent?.request.preferredStartTime);
  const lastStepEndMinutes = parseClockMinutes(plan?.steps.at(-1)?.endTime);
  const budget = aggregate.intent ? resolveRequestedTimeBudget(aggregate.intent) : undefined;

  if (!plan || startMinutes === undefined || budget?.maxAcceptableMinutes === undefined || lastStepEndMinutes === undefined) {
    return false;
  }

  const requestedEndMinutes = startMinutes + budget.maxAcceptableMinutes;
  const allowedDriftMinutes = 15;
  return lastStepEndMinutes > requestedEndMinutes + allowedDriftMinutes;
}

function hasOnlyDegradedJudgeBlockingIssue(judgement: PlanJudgement): boolean {
  if (judgement.blockingIssues.length === 0) {
    return false;
  }

  return judgement.blockingIssues.every((issue) => issue.code === "judge_output_unstable_with_hard_constraints");
}

export function isConfirmableDegradedPlan(aggregate: RequestLifecycleAggregate, planId: string): boolean {
  if (aggregate.planningCycle?.status !== "failed_after_max_rounds") {
    return false;
  }

  const judgeSummary = aggregate.planningCycle.judgeSummary ?? "";
  if (!/degraded review/iu.test(judgeSummary)) {
    return false;
  }

  const judgement = resolveJudgementForPlan(aggregate, planId);
  if (!judgement) {
    return false;
  }

  const degradedJudgeOnlyBlocking = hasOnlyDegradedJudgeBlockingIssue(judgement);
  if ((judgement.decision === "reject" && !degradedJudgeOnlyBlocking) || (judgement.blockingIssues.length > 0 && !degradedJudgeOnlyBlocking)) {
    return false;
  }

  if (exceedsRequestedTimeWindow(aggregate, planId)) {
    return false;
  }

  const allowedDegradedCodes = new Set([
    "judge_output_unstable",
    "judge_llm_failed",
    "judge_output_invalid",
    "judge_repair_failed",
    "judge_output_plan_id_mismatch",
  ]);

  if (judgement.warnings.length === 0) {
    return true;
  }

  return judgement.warnings.every((item) => allowedDegradedCodes.has(item.code));
}

export function ensurePlanApprovedForExecution(planId: string): ExecutionGateDecision {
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
    if (isConfirmableDegradedPlan(aggregate, planId)) {
      const decision = {
        allowed: true as const,
        planId,
        requestId,
        cycleStatus,
        approvedPlanId,
        message: "Execution approval granted with degraded review fallback.",
      };

      logEvent({
        component: "execution-gate",
        eventType: "execution.gate_passed",
        requestId,
        planId,
        payload: {
          cycleStatus,
          approvedPlanId,
          degradedConfirmable: true,
        },
      });

      return decision;
    }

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

  const judgement = resolveJudgementForPlan(aggregate, planId);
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
    allowed: true as const,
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

export function logExecutionGateBlocked(error: ExecutionGateError): void {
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

export const __executionGateInternals = {
  exceedsRequestedTimeWindow,
  parseClockMinutes,
  resolveJudgementForPlan,
};
