import { z } from "zod";

export const judgementDecisionSchema = z.enum(["pass", "revise", "reject"]);
export const scoreBandSchema = z.enum(["excellent", "good", "borderline", "weak", "failed"]);

export const judgementDimensionKeySchema = z.enum([
  "constraint_satisfaction",
  "executability",
  "personalization",
  "time_pacing",
  "distance_efficiency",
  "plan_integrity",
  "robustness",
  "communication_quality",
]);

export const dimensionScoreSchema = z.object({
  key: judgementDimensionKeySchema,
  label: z.string().min(1),
  score: z.number().min(0).max(100),
  weightedScore: z.number().min(0).max(100),
  weight: z.number().min(0).max(1),
  reasons: z.array(z.string()).default([]),
  blocking: z.boolean().default(false),
});

export const judgementIssueSeveritySchema = z.enum(["blocking", "warning", "info"]);

export const judgementIssueSchema = z.object({
  code: z.string().min(1),
  severity: judgementIssueSeveritySchema,
  message: z.string().min(1),
  dimensionKey: judgementDimensionKeySchema.optional(),
  fixHint: z.string().optional(),
});

export const plannerFeedbackSchema = z.object({
  summary: z.string().min(1),
  instructions: z.array(z.string()).default([]),
  keep: z.array(z.string()).default([]),
  change: z.array(z.string()).default([]),
  avoid: z.array(z.string()).default([]),
});

export const planJudgementSchema = z.object({
  planId: z.string().min(1),
  decision: judgementDecisionSchema,
  totalScore: z.number().min(0).max(100),
  scoreBand: scoreBandSchema,
  confidence: z.number().min(0).max(1),
  dimensionScores: z.array(dimensionScoreSchema).min(1),
  blockingIssues: z.array(judgementIssueSchema).default([]),
  warnings: z.array(judgementIssueSchema).default([]),
  strengths: z.array(z.string()).default([]),
  plannerFeedback: plannerFeedbackSchema,
  shouldRetryPlanning: z.boolean(),
});

export type JudgementDecision = z.infer<typeof judgementDecisionSchema>;
export type ScoreBand = z.infer<typeof scoreBandSchema>;
export type JudgementDimensionKey = z.infer<typeof judgementDimensionKeySchema>;
export type DimensionScore = z.infer<typeof dimensionScoreSchema>;
export type JudgementIssueSeverity = z.infer<typeof judgementIssueSeveritySchema>;
export type JudgementIssue = z.infer<typeof judgementIssueSchema>;
export type PlannerFeedback = z.infer<typeof plannerFeedbackSchema>;
export type PlanJudgement = z.infer<typeof planJudgementSchema>;
