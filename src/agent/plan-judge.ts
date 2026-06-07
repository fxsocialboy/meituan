import { z } from "zod";

import { calibratePlanJudgement } from "./plan-judgement-calibration.js";
import { applyJudgementPolicy } from "./plan-judgement-policy.js";
import { callLlm, type LlmMessage } from "./llm-client.js";
import { logEvent } from "./logger.js";
import { type ParsedIntent } from "../domain/intent.js";
import { type PlanCandidate } from "../domain/itinerary.js";
import { planJudgementSchema, type PlanJudgement, type PlannerFeedback } from "../domain/plan-judgement.js";
import { preJudgeEvidenceSchema, type PreJudgeEvidence } from "../domain/plan-prejudge.js";

const dimensionOrder = [
  "constraint_satisfaction",
  "executability",
  "personalization",
  "time_pacing",
  "distance_efficiency",
  "plan_integrity",
  "robustness",
  "communication_quality",
] as const;

const finalDecisionSchema = z.enum(["approved", "replan", "failed"]);
const reviewStabilitySchema = z.enum(["stable", "degraded"]);

const externalJudgeContextSchema = z.object({
  weather: z.unknown().optional(),
  mood: z.unknown().optional(),
  agenda: z.unknown().optional(),
  extraSignals: z.record(z.unknown()).optional(),
});

const judgeInputSchema = z.object({
  rawUserInput: z.string().min(1),
  normalizedUserInputs: z.array(z.string()).default([]),
  intent: z.unknown(),
  plans: z.array(z.unknown()).min(1),
  planningEvidence: z.array(preJudgeEvidenceSchema).min(1),
  externalContext: externalJudgeContextSchema.optional(),
  currentRound: z.number().int().min(1).default(1),
  maxRounds: z.number().int().min(1).default(1),
});

const judgeOutputSchema = z.object({
  planJudgements: z.array(planJudgementSchema).min(1),
  finalDecision: finalDecisionSchema,
  approvedPlanId: z.string().optional(),
  bestPlanId: z.string().optional(),
  reviewStability: reviewStabilitySchema.default("stable"),
  feedbackForPlanner: z
    .object({
      summary: z.string().min(1),
      instructions: z.array(z.string()).default([]),
      keep: z.array(z.string()).default([]),
      change: z.array(z.string()).default([]),
      avoid: z.array(z.string()).default([]),
    })
    .optional(),
});

export type ExternalJudgeContext = z.infer<typeof externalJudgeContextSchema>;
export type JudgeInput = {
  rawUserInput: string;
  normalizedUserInputs: string[];
  intent: ParsedIntent;
  plans: PlanCandidate[];
  planningEvidence: PreJudgeEvidence[];
  externalContext?: ExternalJudgeContext;
  currentRound?: number;
  maxRounds?: number;
};
export type JudgeFinalDecision = z.infer<typeof finalDecisionSchema>;
export type ReviewStability = z.infer<typeof reviewStabilitySchema>;
export type JudgeOutput = z.infer<typeof judgeOutputSchema>;

type CalibrationExternalContext = {
  weather?: {
    weatherCondition?: string;
    effectiveWeatherPreference?: string;
    summary?: string;
  };
  extraSignals?: Record<string, unknown>;
};

const judgeSystemPrompt = [
  "You are a plan review agent.",
  "You review candidate outing plans. You do not rewrite plans and you do not execute plans.",
  "Use the request context, parsed intent, plan content, planner rationale, notes, fallback signals, and structured pre-judge evidence.",
  "Score exactly these 8 dimensions: constraint_satisfaction, executability, personalization, time_pacing, distance_efficiency, plan_integrity, robustness, communication_quality.",
  "Constraint satisfaction must explicitly evaluate time-window fit, explicit indoor/outdoor requirements, explicit activity preference hit, and explicit meal preference hit.",
  "Personalization must explicitly evaluate relationship-type fit, explicit activity preference hit, explicit meal preference hit, budget fit, and weather fit.",
  "Time pacing must explicitly evaluate whether activity duration fits the activity type, whether meal duration fits the meal type, whether the structure is too thin for long time windows, and whether the flow is too packed for short windows.",
  "Treat optional or add-on steps as lower severity than mainline failures. Do not fail the whole plan just because an optional step is weak.",
  "Evaluate the actual activity semantics instead of generic place labels. For example, movie means cinema-like content and ktv means karaoke-like content.",
  "Use plannerFeedback to preserve what already works, point to the highest-priority mismatch, and explicitly tell the planner what to avoid repeating.",
  "Robustness must distinguish between vague fallback language and concrete fallback paths.",
  "Do not omit dimensions and do not invent extra dimensions.",
  "If information is missing or uncertain, be conservative and reflect uncertainty in reasons, warnings, or confidence.",
  "Return JSON only.",
  "Return a single object matching this shape:",
  JSON.stringify({
    planId: "string",
    decision: "pass",
    totalScore: 85,
    scoreBand: "good",
    confidence: 0.82,
    dimensionScores: dimensionOrder.map((key) => ({
      key,
      label: "string",
      score: 80,
      weightedScore: 12,
      weight: 0.1,
      reasons: ["string"],
      blocking: false,
    })),
    blockingIssues: [{ code: "string", severity: "blocking", message: "string", dimensionKey: "constraint_satisfaction", fixHint: "string" }],
    warnings: [{ code: "string", severity: "warning", message: "string", dimensionKey: "executability", fixHint: "string" }],
    strengths: ["string"],
    plannerFeedback: {
      summary: "string",
      instructions: ["string"],
      keep: ["string"],
      change: ["string"],
      avoid: ["string"],
    },
    shouldRetryPlanning: true,
  }),
].join(" ");

const judgeRepairPrompt = [
  "Return corrected JSON only.",
  "Do not explain the output.",
  "Do not wrap the JSON in markdown fences.",
  "Keep the original review intent and only repair the structured output format.",
  "The JSON must match this shape:",
  JSON.stringify({
    planId: "string",
    decision: "pass",
    totalScore: 85,
    scoreBand: "good",
    confidence: 0.82,
    dimensionScores: dimensionOrder.map((key) => ({
      key,
      label: "string",
      score: 80,
      weightedScore: 12,
      weight: 0.1,
      reasons: ["string"],
      blocking: false,
    })),
    blockingIssues: [{ code: "string", severity: "blocking", message: "string", dimensionKey: "constraint_satisfaction", fixHint: "string" }],
    warnings: [{ code: "string", severity: "warning", message: "string", dimensionKey: "executability", fixHint: "string" }],
    strengths: ["string"],
    plannerFeedback: {
      summary: "string",
      instructions: ["string"],
      keep: ["string"],
      change: ["string"],
      avoid: ["string"],
    },
    shouldRetryPlanning: true,
  }),
].join(" ");

function extractJson(text: string): unknown {
  const trimmed = text.trim();

  if (!trimmed) {
    throw new Error("Judge returned an empty response.");
  }

  if (trimmed.startsWith("```") && trimmed.endsWith("```")) {
    const withoutFence = trimmed.replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, "");
    return JSON.parse(withoutFence);
  }

  return JSON.parse(trimmed);
}

function normalizeScoreBand(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }

  switch (value.trim().toLowerCase()) {
    case "great":
    case "strong":
      return "excellent";
    case "fair":
    case "average":
      return "borderline";
    case "poor":
      return "weak";
    case "bad":
      return "failed";
    default:
      return value;
  }
}

function normalizeDecision(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }

  switch (value.trim().toLowerCase()) {
    case "approve":
    case "approved":
      return "pass";
    case "rework":
      return "revise";
    case "fail":
    case "failed":
      return "reject";
    default:
      return value;
  }
}

function coerceRawJudgement(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return raw;
  }

  const candidate = { ...(raw as Record<string, unknown>) };
  candidate.scoreBand = normalizeScoreBand(candidate.scoreBand);
  candidate.decision = normalizeDecision(candidate.decision);
  return candidate;
}

function ensurePlanEvidenceAlignment(plans: PlanCandidate[], evidences: PreJudgeEvidence[]): void {
  if (plans.length !== evidences.length) {
    throw new Error(`Judge input mismatch: received ${plans.length} plans but ${evidences.length} evidence items.`);
  }

  for (const plan of plans) {
    if (!evidences.some((evidence) => evidence.planId === plan.planId)) {
      throw new Error(`Judge input mismatch: missing evidence for plan ${plan.planId}.`);
    }
  }
}

function ensureCompleteDimensions(judgement: PlanJudgement): PlanJudgement {
  const keys = judgement.dimensionScores.map((item) => item.key);
  const missing = dimensionOrder.filter((key) => !keys.includes(key));
  if (missing.length) {
    throw new Error(`Judge output missing dimensions: ${missing.join(", ")}.`);
  }

  const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
  if (duplicates.length) {
    throw new Error(`Judge output contains duplicate dimensions: ${Array.from(new Set(duplicates)).join(", ")}.`);
  }

  return judgement;
}

function buildJudgePrompt(input: {
  rawUserInput: string;
  normalizedUserInputs: string[];
  intent: ParsedIntent;
  plan: PlanCandidate;
  evidence: PreJudgeEvidence;
  externalContext?: ExternalJudgeContext;
  currentRound: number;
  maxRounds: number;
}): string {
  return [
    "Review this plan candidate and return structured JSON only.",
    `Current round: ${input.currentRound}`,
    `Max rounds: ${input.maxRounds}`,
    "Raw user input:",
    input.rawUserInput,
    "Normalized user inputs:",
    JSON.stringify(input.normalizedUserInputs, null, 2),
    "Parsed intent:",
    JSON.stringify(input.intent, null, 2),
    "Plan candidate:",
    JSON.stringify(input.plan, null, 2),
    "Pre-judge evidence:",
    JSON.stringify(input.evidence, null, 2),
    "External context:",
    JSON.stringify(input.externalContext ?? {}, null, 2),
    "Review focus:",
    "1. Judge quality and feasibility, not rewriting.",
    "2. Use evidence and plan details together.",
    "3. If plan violates hard constraints or has severe availability risk, reflect that in issues and scores.",
    "4. Explicit activity and meal preferences must strongly influence constraint_satisfaction and personalization.",
    "5. Relationship type and weather fit must meaningfully influence personalization and robustness.",
    "6. Time pacing should reflect realism, not just whether the schedule technically fits inside the window.",
    "7. plannerFeedback.keep should preserve strong parts.",
    "8. plannerFeedback.change should point to priority fixes.",
    "9. plannerFeedback.avoid should capture errors that must not repeat.",
  ].join("\n");
}

function normalizeJudgement(rawJudgement: PlanJudgement): PlanJudgement {
  const policy = applyJudgementPolicy(rawJudgement);

  return {
    ...rawJudgement,
    decision: policy.decision,
    scoreBand: policy.scoreBand,
    shouldRetryPlanning: policy.shouldRetryPlanning,
    plannerFeedback: {
      ...rawJudgement.plannerFeedback,
      summary:
        policy.internalDecision === "pass_with_warnings"
          ? `${rawJudgement.plannerFeedback.summary} Timing is acceptable but carries minor schedule drift.`
          : rawJudgement.plannerFeedback.summary,
    },
  };
}

function makeSyntheticDimensionScores(baseScore: number): PlanJudgement["dimensionScores"] {
  const weights = [0.22, 0.16, 0.18, 0.14, 0.08, 0.1, 0.07, 0.05];
  return dimensionOrder.map((key, index) => ({
    key,
    label: key,
    score: baseScore,
    weightedScore: Number((baseScore * weights[index]!).toFixed(2)),
    weight: weights[index]!,
    reasons: ["Judge structured output was unstable, so this plan used a local fallback review."],
    blocking: false,
  }));
}

function buildDegradedWarning(input: { reason: string }): PlanJudgement["warnings"][number] {
  switch (input.reason) {
    case "judge_llm_failed":
      return {
        code: "judge_llm_failed",
        severity: "warning",
        message: "The review model request failed before producing structured output, so a local fallback review was used.",
        dimensionKey: "communication_quality",
        fixHint: "Retry the same request if you need a stable reviewed result.",
      };
    case "judge_output_repair_failed":
      return {
        code: "judge_repair_failed",
        severity: "warning",
        message: "The review model returned invalid structured output and repair also failed, so a local fallback review was used.",
        dimensionKey: "communication_quality",
        fixHint: "Retry with a slightly simpler request if structured review keeps failing.",
      };
    case "judge_output_plan_id_mismatch":
      return {
        code: "judge_output_plan_id_mismatch",
        severity: "warning",
        message: "The review model returned a judgement for the wrong plan id, so a local fallback review was used.",
        dimensionKey: "communication_quality",
        fixHint: "Retry if you need a stable reviewed result bound to this exact plan.",
      };
    default:
      return {
        code: "judge_output_invalid",
        severity: "warning",
        message: "The review model returned invalid structured output, so a local fallback review was used.",
        dimensionKey: "communication_quality",
        fixHint: "Retry if you want a stable structured review result.",
      };
  }
}

function buildDegradedJudgement(input: {
  plan: PlanCandidate;
  evidence: PreJudgeEvidence;
  reason: string;
}): PlanJudgement {
  const hardFailure =
    input.evidence.hardConstraintViolations.length > 0
    || input.evidence.missingCoreSteps
    || !input.evidence.activityAvailable
    || !input.evidence.restaurantAvailable;
  const totalScore = hardFailure ? 42 : Math.max(48, Math.min(59, Math.round(input.plan.suitabilityScore * 0.75)));
  const decision: PlanJudgement["decision"] = hardFailure ? "reject" : "revise";
  const scoreBand: PlanJudgement["scoreBand"] = totalScore >= 60 ? "borderline" : totalScore >= 40 ? "weak" : "failed";
  const degradedWarning = buildDegradedWarning({ reason: input.reason });

  return planJudgementSchema.parse({
    planId: input.plan.planId,
    decision,
    totalScore,
    scoreBand,
    confidence: 0.35,
    dimensionScores: makeSyntheticDimensionScores(totalScore),
    blockingIssues: hardFailure
      ? [
          {
            code: "judge_output_unstable_with_hard_constraints",
            severity: "blocking",
            message: "Judge output was unstable, and local pre-judge evidence also indicates this plan is unsafe to approve.",
            dimensionKey: "constraint_satisfaction",
            fixHint: "Rebuild the plan around cleaner hard-constraint fit and stronger availability.",
          },
        ]
      : [],
    warnings: [
      {
        code: "judge_output_unstable",
        severity: "warning",
        message: "The review model did not finish a stable structured judgement, so a local fallback review was used.",
        dimensionKey: "communication_quality",
        fixHint: "Treat this result as best-effort and retry if you want a cleaner reviewed plan.",
      },
      degradedWarning,
    ],
    strengths: hardFailure ? [] : ["A fallback local review kept the plan deliverable instead of surfacing a raw internal error."],
    plannerFeedback: {
      summary: hardFailure
        ? `Judge fallback was used (${input.reason}), and local evidence suggests this plan still misses core feasibility checks.`
        : `Judge fallback was used (${input.reason}), so this plan was kept as a best-effort reviewed fallback.`,
      instructions: [
        "Prefer a slightly simpler and tighter plan if the same request keeps producing unstable reviews.",
        `Track this degraded review source: ${input.reason}.`,
      ],
      keep: hardFailure ? [] : ["Keep the best-effort candidate available to the user as a non-confirmable fallback."],
      change: [
        hardFailure
          ? "Rebuild the plan so hard constraints and availability checks are cleaner before review."
          : "Retry with a more explicit and slightly tighter plan so judge can return a stable structured result.",
      ],
      avoid: ["Do not expose raw structured-output failures directly to the user."],
    },
    shouldRetryPlanning: true,
  });
}

function logAndBuildDegradedJudgement(input: {
  intent: ParsedIntent;
  plan: PlanCandidate;
  evidence: PreJudgeEvidence;
  currentRound: number;
  maxRounds: number;
  reason: string;
  traceId?: string;
  responseText?: string;
  validationError?: string;
  repairError?: string;
}): PlanJudgement {
  if (input.validationError || input.repairError) {
    logEvent({
      component: "plan-judge",
      eventType: "judge.repair_failed",
      requestId: input.intent.request.requestId,
      planId: input.plan.planId,
      traceId: input.traceId,
      payload: {
        validationError: input.validationError ?? input.reason,
        repairError: input.repairError ?? input.reason,
        responseText: input.responseText ?? "",
      },
    });
  }

  const degraded = buildDegradedJudgement({
    plan: input.plan,
    evidence: input.evidence,
    reason: input.reason,
  });

  logEvent({
    component: "plan-judge",
    eventType: "judge.degraded_fallback_used",
    requestId: input.intent.request.requestId,
    planId: input.plan.planId,
    traceId: input.traceId,
    payload: {
      currentRound: input.currentRound,
      maxRounds: input.maxRounds,
      totalScore: degraded.totalScore,
      decision: degraded.decision,
      reason: input.reason,
    },
  });

  return degraded;
}

function buildJudgeRepairMessage(input: {
  rawUserInput: string;
  normalizedUserInputs: string[];
  intent: ParsedIntent;
  plan: PlanCandidate;
  evidence: PreJudgeEvidence;
  externalContext?: ExternalJudgeContext;
  currentRound: number;
  maxRounds: number;
}, rawText: string, errorMessage: string): string {
  return [
    "The previous judge response was invalid.",
    `Validation error: ${errorMessage}`,
    "Repair the response into valid JSON without changing the review objective.",
    "Raw user input:",
    input.rawUserInput,
    "Normalized user inputs:",
    JSON.stringify(input.normalizedUserInputs, null, 2),
    "Parsed intent:",
    JSON.stringify(input.intent, null, 2),
    "Plan candidate:",
    JSON.stringify(input.plan, null, 2),
    "Pre-judge evidence:",
    JSON.stringify(input.evidence, null, 2),
    "External context:",
    JSON.stringify(input.externalContext ?? {}, null, 2),
    `Current round: ${input.currentRound}`,
    `Max rounds: ${input.maxRounds}`,
    "Previous response:",
    rawText,
  ].join("\n");
}

async function repairJudgeResult(input: {
  rawUserInput: string;
  normalizedUserInputs: string[];
  intent: ParsedIntent;
  plan: PlanCandidate;
  evidence: PreJudgeEvidence;
  externalContext?: ExternalJudgeContext;
  currentRound: number;
  maxRounds: number;
}, rawText: string, errorMessage: string): Promise<PlanJudgement> {
  logEvent({
    component: "plan-judge",
    eventType: "llm.repair_attempt",
    requestId: input.intent.request.requestId,
    planId: input.plan.planId,
    payload: {
      rawText,
      errorMessage,
    },
  });

  const response = await callLlm({
    system: judgeRepairPrompt,
    messages: [{ role: "user", content: buildJudgeRepairMessage(input, rawText, errorMessage) }],
    maxTokens: 1600,
  });

  const parsed = planJudgementSchema.parse(coerceRawJudgement(extractJson(response.text)));
  return ensureCompleteDimensions(parsed);
}

function sortJudgements(planJudgements: PlanJudgement[]): PlanJudgement[] {
  return [...planJudgements].sort((left, right) => {
    if (right.totalScore !== left.totalScore) {
      return right.totalScore - left.totalScore;
    }

    if (right.confidence !== left.confidence) {
      return right.confidence - left.confidence;
    }

    return left.planId.localeCompare(right.planId);
  });
}

function pickPlannerFeedback(planJudgements: PlanJudgement[], approvedPlanId?: string): PlannerFeedback | undefined {
  if (!planJudgements.length) {
    return undefined;
  }

  if (approvedPlanId) {
    return undefined;
  }

  const best = sortJudgements(planJudgements)[0]?.plannerFeedback;
  if (!best) {
    return undefined;
  }

  const unstableCount = planJudgements.filter((item) =>
    item.warnings.some((warning) => warning.code === "judge_output_unstable")).length;
  if (unstableCount === 0) {
    return best;
  }

  return {
    ...best,
    summary: `${best.summary} ${unstableCount} 条方案的评审输出未完全稳定，系统已按 best-effort 兜底。`,
  };
}

function resolveFinalDecision(planJudgements: PlanJudgement[], currentRound: number, maxRounds: number): {
  finalDecision: JudgeFinalDecision;
  approvedPlanId?: string;
  bestPlanId?: string;
  reviewStability: ReviewStability;
} {
  const sorted = sortJudgements(planJudgements);
  const passed = sorted.filter((item) => item.decision === "pass");
  const approvedPlanId = passed[0]?.planId;
  const bestPlanId = sorted[0]?.planId;
  const reviewStability: ReviewStability = planJudgements.some((item) =>
    item.warnings.some((warning) => warning.code === "judge_output_unstable"))
    ? "degraded"
    : "stable";

  if (approvedPlanId) {
    return {
      finalDecision: "approved",
      approvedPlanId,
      bestPlanId,
      reviewStability,
    };
  }

  const canRetry = currentRound < maxRounds && sorted.some((item) => item.shouldRetryPlanning);

  return {
    finalDecision: canRetry ? "replan" : "failed",
    bestPlanId,
    reviewStability,
  };
}

export async function judgeSinglePlan(input: {
  rawUserInput: string;
  normalizedUserInputs: string[];
  intent: ParsedIntent;
  plan: PlanCandidate;
  evidence: PreJudgeEvidence;
  externalContext?: ExternalJudgeContext;
  currentRound?: number;
  maxRounds?: number;
}): Promise<PlanJudgement> {
  const currentRound = input.currentRound ?? 1;
  const maxRounds = input.maxRounds ?? 1;
  const messages: LlmMessage[] = [
    {
      role: "user",
      content: buildJudgePrompt({
        ...input,
        currentRound,
        maxRounds,
      }),
    },
  ];

  logEvent({
    component: "plan-judge",
    eventType: "judge.request",
    requestId: input.intent.request.requestId,
    planId: input.plan.planId,
    payload: {
      currentRound,
      maxRounds,
      normalizedUserInputs: input.normalizedUserInputs,
      evidenceSummary: {
        hardConstraintViolations: input.evidence.hardConstraintViolations,
        missingCoreSteps: input.evidence.missingCoreSteps,
        activityAvailable: input.evidence.activityAvailable,
        restaurantAvailable: input.evidence.restaurantAvailable,
        queueRiskLevel: input.evidence.queueRiskLevel,
        transferRiskLevel: input.evidence.transferRiskLevel,
        durationFit: input.evidence.durationFit,
        distanceFit: input.evidence.distanceFit,
        fallbackCoverage: input.evidence.fallbackCoverage,
      },
    },
  });

  let response;
  try {
    response = await callLlm({
      system: judgeSystemPrompt,
      messages,
      maxTokens: 1800,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Judge LLM request failed.";
    logEvent({
      component: "plan-judge",
      eventType: "judge.llm_failed",
      requestId: input.intent.request.requestId,
      planId: input.plan.planId,
      payload: {
        currentRound,
        maxRounds,
        errorMessage,
      },
    });

    return logAndBuildDegradedJudgement({
      intent: input.intent,
      plan: input.plan,
      evidence: input.evidence,
      currentRound,
      maxRounds,
      reason: "judge_llm_failed",
    });
  }

  let complete: PlanJudgement;
  try {
    const parsed = planJudgementSchema.parse(coerceRawJudgement(extractJson(response.text)));
    complete = ensureCompleteDimensions(parsed);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Judge output did not match the schema.";
    logEvent({
      component: "plan-judge",
      eventType: "llm.validation_error",
      requestId: input.intent.request.requestId,
      planId: input.plan.planId,
      traceId: response.traceId,
      payload: {
        responseText: response.text,
        errorMessage,
      },
    });

    try {
      complete = await repairJudgeResult({
        ...input,
        currentRound,
        maxRounds,
      }, response.text, errorMessage);
    } catch (repairError) {
      const repairMessage = repairError instanceof Error ? repairError.message : "Judge repair failed.";
      return logAndBuildDegradedJudgement({
        intent: input.intent,
        plan: input.plan,
        evidence: input.evidence,
        currentRound,
        maxRounds,
        reason: "judge_output_repair_failed",
        traceId: response.traceId,
        responseText: response.text,
        validationError: errorMessage,
        repairError: repairMessage,
      });
    }
  }

  if (complete.planId !== input.plan.planId) {
    return logAndBuildDegradedJudgement({
      intent: input.intent,
      plan: input.plan,
      evidence: input.evidence,
      currentRound,
      maxRounds,
      reason: "judge_output_plan_id_mismatch",
      traceId: response.traceId,
      responseText: response.text,
      validationError: `Judge output planId mismatch: expected ${input.plan.planId}, received ${complete.planId}.`,
    });
  }

  const calibrationContext: CalibrationExternalContext | undefined = input.externalContext
    ? {
        weather:
          input.externalContext.weather && typeof input.externalContext.weather === "object"
            ? (input.externalContext.weather as CalibrationExternalContext["weather"])
            : undefined,
        extraSignals: input.externalContext.extraSignals,
      }
    : undefined;

  const calibrated = calibratePlanJudgement({
    intent: input.intent,
    plan: input.plan,
    evidence: input.evidence,
    externalContext: calibrationContext,
    judgement: complete,
  });
  const normalized = normalizeJudgement(calibrated);

  logEvent({
    component: "plan-judge",
    eventType: "judge.response",
    requestId: input.intent.request.requestId,
    planId: input.plan.planId,
    traceId: response.traceId,
    payload: {
      currentRound,
      maxRounds,
      rawDecision: complete.decision,
      rawScoreBand: complete.scoreBand,
      rawTotalScore: complete.totalScore,
      calibratedTotalScore: normalized.totalScore,
      confidence: complete.confidence,
      blockingIssueCount: complete.blockingIssues.length,
      warningCount: complete.warnings.length,
    },
  });

  logEvent({
    component: "plan-judge",
    eventType: "judge.policy_applied",
    requestId: input.intent.request.requestId,
    planId: input.plan.planId,
    payload: {
      currentRound,
      maxRounds,
      rawDecision: complete.decision,
      normalizedDecision: normalized.decision,
      rawScoreBand: complete.scoreBand,
      normalizedScoreBand: normalized.scoreBand,
      shouldRetryPlanning: normalized.shouldRetryPlanning,
      totalScore: normalized.totalScore,
    },
  });

  return normalized;
}

export async function judgePlans(input: JudgeInput): Promise<JudgeOutput> {
  const normalizedInput = judgeInputSchema.parse({
    ...input,
    intent: input.intent,
    plans: input.plans,
  });
  const currentRound = normalizedInput.currentRound;
  const maxRounds = normalizedInput.maxRounds;

  ensurePlanEvidenceAlignment(input.plans, input.planningEvidence);
  const evidenceByPlanId = new Map(input.planningEvidence.map((evidence) => [evidence.planId, evidence]));

  const planJudgements = await Promise.all(
    input.plans.map(async (plan) => {
      const evidence = evidenceByPlanId.get(plan.planId);
      if (!evidence) {
        throw new Error(`Missing evidence for plan ${plan.planId}.`);
      }

      return judgeSinglePlan({
        rawUserInput: input.rawUserInput,
        normalizedUserInputs: input.normalizedUserInputs,
        intent: input.intent,
        plan,
        evidence,
        externalContext: input.externalContext,
        currentRound,
        maxRounds,
      });
    }),
  );

  const decision = resolveFinalDecision(planJudgements, currentRound, maxRounds);
  const output = {
    planJudgements,
    finalDecision: decision.finalDecision,
    approvedPlanId: decision.approvedPlanId,
    bestPlanId: decision.bestPlanId,
    reviewStability: decision.reviewStability,
    feedbackForPlanner: pickPlannerFeedback(planJudgements, decision.approvedPlanId),
  };

  return judgeOutputSchema.parse(output);
}

export const __planJudgeInternals = {
  buildJudgeRepairMessage,
  buildJudgePrompt,
  ensureCompleteDimensions,
  ensurePlanEvidenceAlignment,
  extractJson,
  normalizeJudgement,
  pickPlannerFeedback,
  resolveFinalDecision,
  sortJudgements,
};
