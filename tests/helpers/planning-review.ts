import { savePlanningReview } from "../../src/agent/plan-store.js";
import { planJudgementSchema, type JudgementDecision, type PlanJudgement } from "../../src/domain/plan-judgement.js";
import { planningCycleRecordSchema, type PlanningCycleStatus } from "../../src/domain/planning-cycle.js";

function makeJudgement(planId: string, decision: JudgementDecision): PlanJudgement {
  return planJudgementSchema.parse({
    planId,
    decision,
    totalScore: decision === "pass" ? 86 : 61,
    scoreBand: decision === "pass" ? "good" : "borderline",
    confidence: 0.9,
    dimensionScores: [
      {
        key: "constraint_satisfaction",
        label: "Constraint Satisfaction",
        score: decision === "pass" ? 88 : 62,
        weightedScore: decision === "pass" ? 88 : 62,
        weight: 1,
        reasons: [],
        blocking: decision !== "pass",
      },
    ],
    blockingIssues: decision === "pass"
      ? []
      : [{ code: "not_approved", severity: "blocking", message: "This plan did not pass review." }],
    warnings: [],
    strengths: decision === "pass" ? ["passed review"] : [],
    plannerFeedback: {
      summary: decision === "pass" ? "keep plan" : "revise plan",
      instructions: [],
      keep: [],
      change: [],
      avoid: [],
    },
    shouldRetryPlanning: decision !== "pass",
  });
}

export function persistPlanningReview(input: {
  requestId: string;
  approvedPlanId?: string;
  candidatePlanIds: string[];
  cycleStatus?: PlanningCycleStatus;
  planJudgements?: PlanJudgement[];
}) {
  const cycleStatus = input.cycleStatus ?? "approved";
  const planJudgements = input.planJudgements
    ?? input.candidatePlanIds.map((planId) => makeJudgement(planId, planId === input.approvedPlanId ? "pass" : "revise"));

  return savePlanningReview(
    input.requestId,
    planningCycleRecordSchema.parse({
      cycleId: `cycle-${input.requestId}`,
      requestId: input.requestId,
      round: 1,
      status: cycleStatus,
      candidatePlanIds: input.candidatePlanIds,
      approvedPlanId: input.approvedPlanId,
      judgeSummary: cycleStatus === "approved" ? `approved ${input.approvedPlanId}` : cycleStatus,
      createdAt: "2026-06-04T00:00:00.000Z",
      updatedAt: "2026-06-04T00:00:00.000Z",
    }),
    planJudgements,
  );
}

export function makePassJudgement(planId: string): PlanJudgement {
  return makeJudgement(planId, "pass");
}

export function makeReviseJudgement(planId: string): PlanJudgement {
  return makeJudgement(planId, "revise");
}
