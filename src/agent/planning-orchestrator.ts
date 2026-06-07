import { randomUUID } from "node:crypto";

import { buildPreJudgeEvidenceBatch } from "./plan-prejudge.js";
import { judgePlans, type JudgeOutput } from "./plan-judge.js";
import { logEvent } from "./logger.js";
import { savePlanningReview } from "./plan-store.js";
import { generatePlans } from "./planner.js";
import { type ParsedIntent } from "../domain/intent.js";
import { type PlanCandidate } from "../domain/itinerary.js";
import { type PlanJudgement, type PlannerFeedback } from "../domain/plan-judgement.js";
import { planningCycleRecordSchema, type PlanningCycleRecord, type PlanningCycleStatus } from "../domain/planning-cycle.js";

export const MAX_PLANNING_ROUNDS = 3;

export type PlanningCycleInput = {
  rawUserInput: string;
  normalizedUserInputs?: string[];
  intent: ParsedIntent;
};

export type PlanningCycleOutput = {
  status: "approved" | "needs_replan" | "failed_after_max_rounds";
  round: number;
  candidatePlans: PlanCandidate[];
  planJudgements: PlanJudgement[];
  approvedPlanId?: string;
  bestPlanId?: string;
  judgeSummary?: string;
  plannerFeedback?: PlannerFeedback;
  planningCycle: PlanningCycleRecord;
};

function nowIso(): string {
  return new Date().toISOString();
}

function isJudgeSelfUnstableResult(judgeResult: JudgeOutput): boolean {
  if (judgeResult.reviewStability !== "degraded" || judgeResult.finalDecision === "approved") {
    return false;
  }

  return judgeResult.planJudgements.every((judgement) =>
    judgement.warnings.some((warning) =>
      [
        "judge_output_unstable",
        "judge_llm_failed",
        "judge_output_invalid",
        "judge_repair_failed",
        "judge_output_plan_id_mismatch",
      ].includes(warning.code)),
  );
}

function buildJudgeSummary(judgeResult: JudgeOutput): string {
  const approved = judgeResult.approvedPlanId ? `approved ${judgeResult.approvedPlanId}` : "no approved plan";
  const best = judgeResult.bestPlanId ? `best ${judgeResult.bestPlanId}` : "no best plan";
  const stability = judgeResult.reviewStability === "degraded" ? "degraded review" : "stable review";
  return `${judgeResult.finalDecision}; ${approved}; ${best}; ${stability}`;
}

function rankPlanIds(planJudgements: PlanJudgement[], preferredPlanId?: string): string[] {
  const sorted = [...planJudgements].sort((left, right) => {
    if (preferredPlanId) {
      if (left.planId === preferredPlanId && right.planId !== preferredPlanId) {
        return -1;
      }
      if (right.planId === preferredPlanId && left.planId !== preferredPlanId) {
        return 1;
      }
    }

    if (right.totalScore !== left.totalScore) {
      return right.totalScore - left.totalScore;
    }

    if (right.confidence !== left.confidence) {
      return right.confidence - left.confidence;
    }

    return left.planId.localeCompare(right.planId);
  });

  return sorted.map((item) => item.planId);
}

function orderPlansByJudgement(
  candidatePlans: PlanCandidate[],
  planJudgements: PlanJudgement[],
  preferredPlanId?: string,
): PlanCandidate[] {
  const rankedIds = rankPlanIds(planJudgements, preferredPlanId);
  const planById = new Map(candidatePlans.map((plan) => [plan.planId, plan]));

  return rankedIds
    .map((planId) => planById.get(planId))
    .filter((plan): plan is PlanCandidate => Boolean(plan));
}

function resolveOrchestratorStatus(judgeResult: JudgeOutput, round: number): PlanningCycleOutput["status"] {
  if (judgeResult.finalDecision === "approved") {
    return "approved";
  }

  if (isJudgeSelfUnstableResult(judgeResult)) {
    return "failed_after_max_rounds";
  }

  if (judgeResult.finalDecision === "replan" && round < MAX_PLANNING_ROUNDS) {
    return "needs_replan";
  }

  return "failed_after_max_rounds";
}

function buildPlanningCycleRecord(input: {
  cycleId: string;
  requestId: string;
  round: number;
  status: PlanningCycleStatus;
  candidatePlanIds: string[];
  approvedPlanId?: string;
  judgeSummary?: string;
  createdAt: string;
}): PlanningCycleRecord {
  return planningCycleRecordSchema.parse({
    cycleId: input.cycleId,
    requestId: input.requestId,
    round: input.round,
    status: input.status,
    candidatePlanIds: input.candidatePlanIds,
    approvedPlanId: input.approvedPlanId,
    judgeSummary: input.judgeSummary,
    createdAt: input.createdAt,
    updatedAt: nowIso(),
  });
}

export async function runPlanningCycle(input: PlanningCycleInput): Promise<PlanningCycleOutput> {
  const cycleId = randomUUID();
  const createdAt = nowIso();
  const normalizedUserInputs = input.normalizedUserInputs?.length ? input.normalizedUserInputs : [input.intent.request.rawText];

  let round = 1;
  let feedback: PlannerFeedback | undefined;

  while (round <= MAX_PLANNING_ROUNDS) {
    const candidatePlans = await generatePlans(input.intent, {
      feedback,
      currentRound: round,
    });
    const planningEvidence = await buildPreJudgeEvidenceBatch(input.intent, candidatePlans);
    const judgeResult = await judgePlans({
      rawUserInput: input.rawUserInput,
      normalizedUserInputs,
      intent: input.intent,
      plans: candidatePlans,
      planningEvidence,
      currentRound: round,
      maxRounds: MAX_PLANNING_ROUNDS,
    });
    const judgeSummary = buildJudgeSummary(judgeResult);
    const status = resolveOrchestratorStatus(judgeResult, round);
    const preferredPlanId = judgeResult.approvedPlanId ?? judgeResult.bestPlanId;
    const orderedPlans = orderPlansByJudgement(candidatePlans, judgeResult.planJudgements, preferredPlanId);

    if (status === "approved") {
      logEvent({
        component: "planning-orchestrator",
        eventType: "judge.plan_approved",
        requestId: input.intent.request.requestId,
        planId: judgeResult.approvedPlanId,
        payload: {
          cycleId,
          round,
          cycleStatus: status,
          approvedPlanId: judgeResult.approvedPlanId,
          bestPlanId: judgeResult.bestPlanId,
          judgeSummary,
        },
      });

      const planningCycle = buildPlanningCycleRecord({
        cycleId,
        requestId: input.intent.request.requestId,
        round,
        status: "approved",
        candidatePlanIds: candidatePlans.map((plan) => plan.planId),
        approvedPlanId: judgeResult.approvedPlanId,
        judgeSummary,
        createdAt,
      });
      savePlanningReview(input.intent.request.requestId, planningCycle, judgeResult.planJudgements);
      return {
        status,
        round,
        candidatePlans: orderedPlans,
        planJudgements: judgeResult.planJudgements,
        approvedPlanId: judgeResult.approvedPlanId,
        bestPlanId: judgeResult.bestPlanId,
        judgeSummary,
        planningCycle,
      };
    }

    if (status === "failed_after_max_rounds") {
      const endedByJudgeInstability = isJudgeSelfUnstableResult(judgeResult);
      logEvent({
        component: "planning-orchestrator",
        eventType: "judge.plan_failed",
        requestId: input.intent.request.requestId,
        planId: judgeResult.bestPlanId,
        payload: {
          cycleId,
          round,
          cycleStatus: status,
          bestPlanId: judgeResult.bestPlanId,
          approvedPlanId: judgeResult.approvedPlanId,
          judgeSummary,
          endedByJudgeInstability,
        },
      });
      logEvent({
        component: "planning-orchestrator",
        eventType: "planner.replan_exhausted",
        requestId: input.intent.request.requestId,
        planId: judgeResult.bestPlanId,
        payload: {
          cycleId,
          round,
          maxRounds: MAX_PLANNING_ROUNDS,
          cycleStatus: status,
          bestPlanId: judgeResult.bestPlanId,
          feedbackSummary: judgeResult.feedbackForPlanner?.summary,
          endedByJudgeInstability,
        },
      });

      const planningCycle = buildPlanningCycleRecord({
        cycleId,
        requestId: input.intent.request.requestId,
        round,
        status: "failed_after_max_rounds",
        candidatePlanIds: orderedPlans.map((plan) => plan.planId),
        judgeSummary,
        createdAt,
      });
      savePlanningReview(input.intent.request.requestId, planningCycle, judgeResult.planJudgements);
      return {
        status,
        round,
        candidatePlans: orderedPlans,
        planJudgements: judgeResult.planJudgements,
        bestPlanId: judgeResult.bestPlanId,
        judgeSummary,
        plannerFeedback: judgeResult.feedbackForPlanner,
        planningCycle,
      };
    }

    logEvent({
      component: "planning-orchestrator",
      eventType: "planner.replan_requested",
      requestId: input.intent.request.requestId,
      planId: judgeResult.bestPlanId,
      payload: {
        cycleId,
        round,
        nextRound: round + 1,
        maxRounds: MAX_PLANNING_ROUNDS,
        cycleStatus: status,
        bestPlanId: judgeResult.bestPlanId,
        feedbackSummary: judgeResult.feedbackForPlanner?.summary,
        feedbackInstructions: judgeResult.feedbackForPlanner?.instructions ?? [],
      },
    });

    feedback = judgeResult.feedbackForPlanner;
    round += 1;
  }

  throw new Error("Planning cycle exceeded the configured round limit.");
}

export const __planningOrchestratorInternals = {
  isJudgeSelfUnstableResult,
  resolveOrchestratorStatus,
};
