import {
  judgementDimensionKeySchema,
  scoreBandSchema,
  type JudgementDecision,
  type JudgementDimensionKey,
  type JudgementIssue,
  type PlanJudgement,
  type ScoreBand,
} from "../domain/plan-judgement.js";

export type JudgementPolicy = {
  weights: Record<JudgementDimensionKey, number>;
  scoreThresholds: {
    pass: number;
    revise: number;
    reject: number;
  };
  criticalDimensionThresholds: Partial<Record<JudgementDimensionKey, number>>;
  blockingIssueSeverities: Array<JudgementIssue["severity"]>;
};

export type AppliedJudgementPolicyResult = {
  internalDecision: "pass" | "pass_with_warnings" | "retry_recommended" | "reject";
  decision: JudgementDecision;
  scoreBand: ScoreBand;
  shouldRetryPlanning: boolean;
  reasons: string[];
};

type PolicyInput = Pick<PlanJudgement, "totalScore" | "dimensionScores" | "blockingIssues" | "warnings">;

const dimensionKeys = judgementDimensionKeySchema.options;
const scoreBands = scoreBandSchema.options;

function ensureAllWeightsDefined(weights: Partial<Record<JudgementDimensionKey, number>>): Record<JudgementDimensionKey, number> {
  const complete = {} as Record<JudgementDimensionKey, number>;
  for (const key of dimensionKeys) {
    complete[key] = weights[key] ?? 0;
  }
  return complete;
}

function toPercentThreshold(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(`Invalid percentage threshold: ${value}`);
  }

  return value;
}

function toUnitWeight(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`Invalid dimension weight: ${value}`);
  }

  return value;
}

export function getDefaultJudgementPolicy(): JudgementPolicy {
  const weights = ensureAllWeightsDefined({
    constraint_satisfaction: 0.22,
    executability: 0.16,
    personalization: 0.18,
    time_pacing: 0.14,
    distance_efficiency: 0.08,
    plan_integrity: 0.1,
    robustness: 0.07,
    communication_quality: 0.05,
  });

  for (const key of dimensionKeys) {
    weights[key] = toUnitWeight(weights[key]);
  }

  const totalWeight = Object.values(weights).reduce((sum, value) => sum + value, 0);
  if (Math.abs(totalWeight - 1) > 0.000001) {
    throw new Error(`Judgement policy weights must sum to 1. Received ${totalWeight}.`);
  }

    return {
      weights,
      scoreThresholds: {
      pass: 72,
      revise: 60,
      reject: 45,
      },
      criticalDimensionThresholds: {
      constraint_satisfaction: 75,
      executability: 70,
      personalization: 60,
      time_pacing: 55,
      },
      blockingIssueSeverities: ["blocking"],
    };
}

export function deriveScoreBand(totalScore: number): ScoreBand {
  const safeScore = toPercentThreshold(totalScore);

  if (safeScore >= 90) {
    return scoreBands[0];
  }

  if (safeScore >= 80) {
    return scoreBands[1];
  }

  if (safeScore >= 60) {
    return scoreBands[2];
  }

  if (safeScore >= 40) {
    return scoreBands[3];
  }

  return scoreBands[4];
}

export function applyJudgementPolicy(
  input: PolicyInput,
  policy: JudgementPolicy = getDefaultJudgementPolicy(),
): AppliedJudgementPolicyResult {
  const reasons: string[] = [];
  const totalScore = toPercentThreshold(input.totalScore);
  const warningCodes = new Set(input.warnings.map((issue) => issue.code));

  const hasBlockingIssue = [...input.blockingIssues, ...input.warnings].some((issue) =>
    policy.blockingIssueSeverities.includes(issue.severity),
  );

  if (hasBlockingIssue) {
    reasons.push("Blocking issue present.");
  }

  const dimensionScoresByKey = new Map(input.dimensionScores.map((dimensionScore) => [dimensionScore.key, dimensionScore.score]));
  const failedCriticalDimensions = Object.entries(policy.criticalDimensionThresholds)
    .filter(([key, threshold]) => {
      if (threshold === undefined) {
        return false;
      }

      const score = dimensionScoresByKey.get(key as JudgementDimensionKey);
      return score !== undefined && score < threshold;
    })
    .map(([key]) => key as JudgementDimensionKey);

  if (failedCriticalDimensions.length) {
    reasons.push(`Critical dimensions below threshold: ${failedCriticalDimensions.join(", ")}.`);
  }

  const scoreBand = deriveScoreBand(totalScore);
  const hasSlightTimeWindowDrift = warningCodes.has("time_window_slight_overrun");
  const hasModerateTimeWindowDrift = warningCodes.has("time_window_moderate_overrun");
  const hasSevereTimeWindowDrift = input.blockingIssues.some((issue) => issue.code === "time_window_severe_overrun");

  if (hasBlockingIssue || failedCriticalDimensions.length || hasSevereTimeWindowDrift) {
    return {
      internalDecision: "reject",
      decision: "reject",
      scoreBand,
      shouldRetryPlanning: true,
      reasons,
    };
  }

  if (hasModerateTimeWindowDrift) {
    reasons.push("Time-window drift is moderate and should be revised before approval.");
    return {
      internalDecision: "retry_recommended",
      decision: "revise",
      scoreBand,
      shouldRetryPlanning: true,
      reasons,
    };
  }

  if (totalScore >= policy.scoreThresholds.pass) {
    if (hasSlightTimeWindowDrift) {
      reasons.push("Score meets pass threshold with minor timing warnings.");
      return {
        internalDecision: "pass_with_warnings",
        decision: "pass",
        scoreBand,
        shouldRetryPlanning: false,
        reasons,
      };
    }

    reasons.push("Score meets pass threshold.");
    return {
      internalDecision: "pass",
      decision: "pass",
      scoreBand,
      shouldRetryPlanning: false,
      reasons,
    };
  }

  if (totalScore >= policy.scoreThresholds.revise) {
    reasons.push("Score requires revision.");
    return {
      internalDecision: "retry_recommended",
      decision: "revise",
      scoreBand,
      shouldRetryPlanning: true,
      reasons,
    };
  }

  if (totalScore >= policy.scoreThresholds.reject) {
    reasons.push("Score is below the revise threshold but still worth replanning.");
    return {
      internalDecision: "retry_recommended",
      decision: "revise",
      scoreBand,
      shouldRetryPlanning: true,
      reasons,
    };
  }

  reasons.push("Score below minimum threshold.");
  return {
    internalDecision: "reject",
    decision: "reject",
    scoreBand,
    shouldRetryPlanning: true,
    reasons,
  };
}
