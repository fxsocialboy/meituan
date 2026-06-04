import { z } from "zod";

export const preJudgeRiskLevelSchema = z.enum(["low", "medium", "high"]);
export const preJudgeFitBandSchema = z.enum(["good", "borderline", "bad", "unknown"]);
export const preJudgeDurationFitSchema = z.enum(["good", "short", "long", "unknown"]);
export const preJudgeFallbackCoverageSchema = z.enum(["good", "weak", "none"]);

export const preJudgeEvidenceSchema = z.object({
  planId: z.string().min(1),
  hardConstraintViolations: z.array(z.string()).default([]),
  missingCoreSteps: z.boolean(),
  activityAvailable: z.boolean().default(false),
  restaurantAvailable: z.boolean().default(false),
  queueRiskLevel: preJudgeRiskLevelSchema,
  transferRiskLevel: preJudgeRiskLevelSchema,
  durationFit: preJudgeDurationFitSchema,
  distanceFit: preJudgeFitBandSchema,
  childFit: preJudgeFitBandSchema,
  dietaryFit: preJudgeFitBandSchema,
  socialFit: preJudgeFitBandSchema,
  fallbackCoverage: preJudgeFallbackCoverageSchema,
});

export type PreJudgeRiskLevel = z.infer<typeof preJudgeRiskLevelSchema>;
export type PreJudgeFitBand = z.infer<typeof preJudgeFitBandSchema>;
export type PreJudgeDurationFit = z.infer<typeof preJudgeDurationFitSchema>;
export type PreJudgeFallbackCoverage = z.infer<typeof preJudgeFallbackCoverageSchema>;
export type PreJudgeEvidence = z.infer<typeof preJudgeEvidenceSchema>;
