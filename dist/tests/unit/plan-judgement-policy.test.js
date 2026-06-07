import { describe, expect, it } from "vitest";
import { applyJudgementPolicy, deriveScoreBand, getDefaultJudgementPolicy, } from "../../src/agent/plan-judgement-policy.js";
import { planJudgementSchema } from "../../src/domain/plan-judgement.js";
import { planningCycleRecordSchema } from "../../src/domain/planning-cycle.js";
function makeDimensionScores(overrides = {}) {
    return [
        { key: "constraint_satisfaction", label: "Constraint Satisfaction", score: overrides.constraint_satisfaction ?? 88, weightedScore: 19.36, weight: 0.22, reasons: [], blocking: false },
        { key: "executability", label: "Executability", score: overrides.executability ?? 86, weightedScore: 13.76, weight: 0.16, reasons: [], blocking: false },
        { key: "personalization", label: "Personalization", score: overrides.personalization ?? 84, weightedScore: 15.12, weight: 0.18, reasons: [], blocking: false },
        { key: "time_pacing", label: "Time Pacing", score: overrides.time_pacing ?? 82, weightedScore: 11.48, weight: 0.14, reasons: [], blocking: false },
        { key: "distance_efficiency", label: "Distance Efficiency", score: overrides.distance_efficiency ?? 80, weightedScore: 6.4, weight: 0.08, reasons: [], blocking: false },
        { key: "plan_integrity", label: "Plan Integrity", score: overrides.plan_integrity ?? 85, weightedScore: 8.5, weight: 0.1, reasons: [], blocking: false },
        { key: "robustness", label: "Robustness", score: overrides.robustness ?? 78, weightedScore: 5.46, weight: 0.07, reasons: [], blocking: false },
        { key: "communication_quality", label: "Communication Quality", score: overrides.communication_quality ?? 81, weightedScore: 4.05, weight: 0.05, reasons: [], blocking: false },
    ];
}
describe("plan judgement schemas", () => {
    it("parses a valid plan judgement", () => {
        const judgement = planJudgementSchema.parse({
            planId: "plan-1",
            decision: "pass",
            totalScore: 84,
            scoreBand: "good",
            confidence: 0.91,
            dimensionScores: makeDimensionScores(),
            blockingIssues: [],
            warnings: [],
            strengths: ["compact route"],
            plannerFeedback: {
                summary: "Keep the structure.",
                instructions: ["Preserve the current activity-meal order."],
                keep: ["activity slot"],
                change: [],
                avoid: ["long queue venues"],
            },
            shouldRetryPlanning: false,
        });
        expect(judgement.planId).toBe("plan-1");
        expect(judgement.dimensionScores).toHaveLength(8);
    });
    it("rejects an invalid judgement shape", () => {
        expect(() => planJudgementSchema.parse({
            planId: "plan-1",
            decision: "approve",
            totalScore: 84,
            scoreBand: "good",
            confidence: 0.91,
            dimensionScores: makeDimensionScores(),
            plannerFeedback: { summary: "x" },
            shouldRetryPlanning: false,
        })).toThrow();
    });
    it("parses a valid planning cycle record", () => {
        const cycle = planningCycleRecordSchema.parse({
            cycleId: "cycle-1",
            requestId: "req-1",
            round: 1,
            status: "draft_generated",
            candidatePlanIds: ["plan-1", "plan-2"],
            createdAt: "2026-06-04T10:00:00.000Z",
            updatedAt: "2026-06-04T10:00:00.000Z",
        });
        expect(cycle.round).toBe(1);
        expect(cycle.status).toBe("draft_generated");
    });
});
describe("plan judgement policy", () => {
    it("provides a complete default policy", () => {
        const policy = getDefaultJudgementPolicy();
        expect(Object.values(policy.weights).reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 6);
        expect(policy.scoreThresholds.pass).toBe(64);
        expect(policy.scoreThresholds.revise).toBe(52);
        expect(policy.scoreThresholds.reject).toBe(40);
    });
    it("returns pass for a high-quality judgement", () => {
        const result = applyJudgementPolicy({
            totalScore: 85,
            dimensionScores: makeDimensionScores(),
            blockingIssues: [],
            warnings: [],
        });
        expect(result.decision).toBe("pass");
        expect(result.internalDecision).toBe("pass");
        expect(result.shouldRetryPlanning).toBe(false);
    });
    it("returns pass for a mid-quality but viable judgement under relaxed thresholds", () => {
        const result = applyJudgementPolicy({
            totalScore: 66,
            dimensionScores: makeDimensionScores({
                constraint_satisfaction: 70,
                executability: 66,
                personalization: 52,
                time_pacing: 50,
            }),
            blockingIssues: [],
            warnings: [],
        });
        expect(result.decision).toBe("pass");
        expect(result.internalDecision).toBe("pass");
        expect(result.shouldRetryPlanning).toBe(false);
    });
    it("returns pass_with_warnings internally for a passable plan with slight time-window drift", () => {
        const result = applyJudgementPolicy({
            totalScore: 82,
            dimensionScores: makeDimensionScores(),
            blockingIssues: [],
            warnings: [
                {
                    code: "time_window_slight_overrun",
                    severity: "warning",
                    message: "minor drift",
                },
            ],
        });
        expect(result.decision).toBe("pass");
        expect(result.internalDecision).toBe("pass_with_warnings");
        expect(result.shouldRetryPlanning).toBe(false);
    });
    it("returns pass for a borderline judgement under relaxed thresholds", () => {
        const result = applyJudgementPolicy({
            totalScore: 68,
            dimensionScores: makeDimensionScores({
                constraint_satisfaction: 76,
                executability: 74,
                personalization: 65,
                time_pacing: 60,
            }),
            blockingIssues: [],
            warnings: [],
        });
        expect(result.decision).toBe("pass");
        expect(result.internalDecision).toBe("pass");
        expect(result.shouldRetryPlanning).toBe(false);
    });
    it("returns revise when moderate time-window drift suggests replanning", () => {
        const result = applyJudgementPolicy({
            totalScore: 79,
            dimensionScores: makeDimensionScores(),
            blockingIssues: [],
            warnings: [
                {
                    code: "time_window_moderate_overrun",
                    severity: "warning",
                    message: "moderate drift",
                },
            ],
        });
        expect(result.decision).toBe("revise");
        expect(result.internalDecision).toBe("retry_recommended");
        expect(result.shouldRetryPlanning).toBe(true);
    });
    it("returns revise for a low but still salvageable score when there are no blocking issues", () => {
        const result = applyJudgementPolicy({
            totalScore: 52,
            dimensionScores: makeDimensionScores({
                constraint_satisfaction: 75,
                executability: 72,
            }),
            blockingIssues: [],
            warnings: [],
        });
        expect(result.decision).toBe("revise");
        expect(result.internalDecision).toBe("retry_recommended");
        expect(result.shouldRetryPlanning).toBe(true);
        expect(result.reasons).toContain("Score requires revision.");
    });
    it("returns reject for a very low score even without explicit blocking issues", () => {
        const result = applyJudgementPolicy({
            totalScore: 38,
            dimensionScores: makeDimensionScores({
                constraint_satisfaction: 76,
                executability: 73,
            }),
            blockingIssues: [],
            warnings: [],
        });
        expect(result.decision).toBe("reject");
        expect(result.internalDecision).toBe("reject");
        expect(result.shouldRetryPlanning).toBe(true);
    });
    it("returns reject when blocking issues are present", () => {
        const result = applyJudgementPolicy({
            totalScore: 92,
            dimensionScores: makeDimensionScores(),
            blockingIssues: [
                {
                    code: "missing_meal_step",
                    severity: "blocking",
                    message: "Missing meal step.",
                },
            ],
            warnings: [],
        });
        expect(result.decision).toBe("reject");
        expect(result.internalDecision).toBe("reject");
        expect(result.reasons).toContain("Blocking issue present.");
    });
    it("returns reject when severe time-window drift is marked as blocking", () => {
        const result = applyJudgementPolicy({
            totalScore: 86,
            dimensionScores: makeDimensionScores(),
            blockingIssues: [
                {
                    code: "time_window_severe_overrun",
                    severity: "blocking",
                    message: "severe drift",
                },
            ],
            warnings: [],
        });
        expect(result.decision).toBe("reject");
        expect(result.internalDecision).toBe("reject");
    });
    it("returns reject when a critical dimension falls below threshold", () => {
        const result = applyJudgementPolicy({
            totalScore: 88,
            dimensionScores: makeDimensionScores({
                constraint_satisfaction: 62,
            }),
            blockingIssues: [],
            warnings: [],
        });
        expect(result.decision).toBe("reject");
        expect(result.reasons.some((reason) => reason.includes("constraint_satisfaction"))).toBe(true);
    });
    it("derives score bands consistently", () => {
        expect(deriveScoreBand(95)).toBe("excellent");
        expect(deriveScoreBand(83)).toBe("good");
        expect(deriveScoreBand(68)).toBe("borderline");
        expect(deriveScoreBand(45)).toBe("weak");
        expect(deriveScoreBand(20)).toBe("failed");
    });
});
