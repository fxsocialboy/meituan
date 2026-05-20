import { z } from "zod";

import { geoPointSchema } from "./intent.js";

export const planStepTypeSchema = z.enum(["activity", "meal", "transit", "add_on"]);
export const capacityStateSchema = z.enum(["available", "limited", "full"]);
export const fallbackLevelSchema = z.enum(["primary", "fallback"]);
export const executionPolicySchema = z.enum(["required", "recommended", "optional"]);
export const failureImpactSchema = z.enum(["blocker", "degrade", "cosmetic"]);
export const operationalRiskLevelSchema = z.enum(["low", "medium", "high"]);

export const activityAvailabilitySchema = z.object({
  available: z.boolean(),
  queueMinutes: z.number().int().min(0),
  slots: z.number().int().min(0),
  holdSupported: z.boolean().default(false),
  holdExpiresInMinutes: z.number().int().min(0).default(0),
});

export const restaurantAvailabilitySchema = z.object({
  available: z.boolean(),
  queueRequired: z.boolean(),
  referenceId: z.string(),
  queueVolatility: operationalRiskLevelSchema.default("medium"),
  arrivalGraceMinutes: z.number().int().min(0).default(10),
});

export const executionConfigSchema = z.object({
  success: z.boolean(),
  prefix: z.string(),
  failureReason: z.string().optional(),
  outcomeCode: z.enum(["confirmed", "waitlisted", "held", "partial", "rejected", "skipped"]).default("confirmed"),
  retryable: z.boolean().default(false),
  blocksReadyToGo: z.boolean().default(true),
  degradesPlan: z.boolean().default(false),
});

export const providerMetadataSchema = z.object({
  provider: z.string().min(1),
  sourceId: z.string().min(1),
  sourceType: z.string().optional(),
});

export const planStepSchema = z.object({
  stepId: z.string(),
  stepType: planStepTypeSchema,
  targetId: z.string(),
  targetName: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  durationMinutes: z.number().int().min(0).optional(),
  bufferBeforeMinutes: z.number().int().min(0).optional(),
  bufferAfterMinutes: z.number().int().min(0).optional(),
  travelMinutesFromPrevious: z.number().int().min(0).optional(),
  dependencyStepId: z.string().optional(),
  executionPolicy: executionPolicySchema.optional(),
  failureImpact: failureImpactSchema.optional(),
  notes: z.array(z.string()).default([]),
});

export const activityOptionSchema = z.object({
  activityId: z.string(),
  name: z.string(),
  type: z.string(),
  suitableFor: z.array(z.string()),
  durationMinutes: z.number().int().min(1),
  distanceKm: z.number().min(0),
  coordinates: geoPointSchema,
  address: z.string().optional(),
  city: z.string().optional(),
  district: z.string().optional(),
  country: z.string().optional(),
  bookingRequired: z.boolean(),
  ambienceTags: z.array(z.string()).default([]),
  ageSuitabilityTags: z.array(z.string()).default([]),
  backupTargetIds: z.array(z.string()).default([]),
  providerMetadata: providerMetadataSchema.optional(),
});

export const restaurantOptionSchema = z.object({
  restaurantId: z.string(),
  name: z.string(),
  cuisine: z.string(),
  dietaryTags: z.array(z.string()),
  capacityState: capacityStateSchema,
  queueMinutes: z.number().int().min(0),
  distanceKm: z.number().min(0),
  coordinates: geoPointSchema,
  address: z.string().optional(),
  city: z.string().optional(),
  district: z.string().optional(),
  country: z.string().optional(),
  ambienceTags: z.array(z.string()).default([]),
  backupTargetIds: z.array(z.string()).default([]),
  partySizeLimit: z.number().int().min(1).optional(),
  providerMetadata: providerMetadataSchema.optional(),
});

export const planCandidateSchema = z.object({
  planId: z.string(),
  title: z.string(),
  steps: z.array(planStepSchema).min(1),
  suitabilityScore: z.number(),
  fallbackLevel: fallbackLevelSchema,
  reservationNeeded: z.boolean(),
  shareMessage: z.string(),
  rationale: z.string().default(""),
  fitSummary: z.array(z.string()).default([]),
  recommendedAddOns: z.array(z.enum(["cake", "flowers", "balloons", "gift"])).default([]),
  executionPreview: z.array(z.string()).default([]),
  executionReminders: z.array(z.string()).default([]),
  operationalRiskLevel: operationalRiskLevelSchema.default("medium"),
  fallbackStrategySummary: z.array(z.string()).default([]),
  readyToGoChecklist: z.array(z.string()).default([]),
  executionPolicySummary: z.array(z.string()).default([]),
  notes: z.array(z.string()).default([]),
});

export type PlanStep = z.infer<typeof planStepSchema>;
export type ActivityOption = z.infer<typeof activityOptionSchema>;
export type RestaurantOption = z.infer<typeof restaurantOptionSchema>;
export type ActivityAvailability = z.infer<typeof activityAvailabilitySchema>;
export type RestaurantAvailability = z.infer<typeof restaurantAvailabilitySchema>;
export type ExecutionConfig = z.infer<typeof executionConfigSchema>;
export type ProviderMetadata = z.infer<typeof providerMetadataSchema>;
export type OperationalRiskLevel = z.infer<typeof operationalRiskLevelSchema>;
export type PlanCandidate = z.infer<typeof planCandidateSchema>;
