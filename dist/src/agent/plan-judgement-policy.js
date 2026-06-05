import { judgementDimensionKeySchema, scoreBandSchema, } from "../domain/plan-judgement.js";
const dimensionKeys = judgementDimensionKeySchema.options;
const scoreBands = scoreBandSchema.options;
function ensureAllWeightsDefined(weights) {
    const complete = {};
    for (const key of dimensionKeys) {
        complete[key] = weights[key] ?? 0;
    }
    return complete;
}
function toPercentThreshold(value) {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
        throw new Error(`Invalid percentage threshold: ${value}`);
    }
    return value;
}
function toUnitWeight(value) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
        throw new Error(`Invalid dimension weight: ${value}`);
    }
    return value;
}
export function getDefaultJudgementPolicy() {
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
export function deriveScoreBand(totalScore) {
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
export function applyJudgementPolicy(input, policy = getDefaultJudgementPolicy()) {
    const reasons = [];
    const totalScore = toPercentThreshold(input.totalScore);
    const hasBlockingIssue = [...input.blockingIssues, ...input.warnings].some((issue) => policy.blockingIssueSeverities.includes(issue.severity));
    if (hasBlockingIssue) {
        reasons.push("Blocking issue present.");
    }
    const dimensionScoresByKey = new Map(input.dimensionScores.map((dimensionScore) => [dimensionScore.key, dimensionScore.score]));
    const failedCriticalDimensions = Object.entries(policy.criticalDimensionThresholds)
        .filter(([key, threshold]) => {
        if (threshold === undefined) {
            return false;
        }
        const score = dimensionScoresByKey.get(key);
        return score !== undefined && score < threshold;
    })
        .map(([key]) => key);
    if (failedCriticalDimensions.length) {
        reasons.push(`Critical dimensions below threshold: ${failedCriticalDimensions.join(", ")}.`);
    }
    const scoreBand = deriveScoreBand(totalScore);
    if (hasBlockingIssue || failedCriticalDimensions.length) {
        return {
            decision: "reject",
            scoreBand,
            shouldRetryPlanning: true,
            reasons,
        };
    }
    if (totalScore >= policy.scoreThresholds.pass) {
        reasons.push("Score meets pass threshold.");
        return {
            decision: "pass",
            scoreBand,
            shouldRetryPlanning: false,
            reasons,
        };
    }
    if (totalScore >= policy.scoreThresholds.revise) {
        reasons.push("Score requires revision.");
        return {
            decision: "revise",
            scoreBand,
            shouldRetryPlanning: true,
            reasons,
        };
    }
    reasons.push("Score below minimum threshold.");
    return {
        decision: "reject",
        scoreBand,
        shouldRetryPlanning: true,
        reasons,
    };
}
