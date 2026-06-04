import { z } from "zod";

import { executionSummarySchema } from "./execution.js";
import { parsedIntentSchema } from "./intent.js";
import { planCandidateSchema } from "./itinerary.js";
import { planJudgementSchema } from "./plan-judgement.js";
import { planningCycleRecordSchema } from "./planning-cycle.js";

export const lifecycleStateSchema = z.enum([
  "received",
  "planned",
  "selected",
  "confirmed",
  "booking_in_progress",
  "booked",
  "ready_to_go",
  "attention_needed",
  "in_trip",
  "consumed",
  "evaluated",
  "failed",
  "cancelled",
]);

export const tripEventTypeSchema = z.enum([
  "departed",
  "arrived",
  "activity_started",
  "meal_started",
  "completed",
  "cancelled",
  "issue_reported",
]);

export const budgetFitSchema = z.enum(["under", "good", "over"]);
export const pacingFitSchema = z.enum(["too_short", "good", "too_long"]);
export const simpleFitSchema = z.enum(["good", "bad"]);
export const queueToleranceSchema = z.enum(["low", "medium", "high"]);
export const lifecycleAddonSchema = z.enum(["cake", "flowers", "balloons", "gift"]);

export const tripEventSchema = z.object({
  eventId: z.string(),
  requestId: z.string(),
  planId: z.string().optional(),
  stepId: z.string().optional(),
  eventType: tripEventTypeSchema,
  note: z.string().default(""),
  createdAt: z.string(),
});

export const stepFeedbackSchema = z.object({
  stepId: z.string(),
  rating: z.number().int().min(1).max(5).optional(),
  notes: z.string().default(""),
});

export const addOnFeedbackSchema = z.object({
  addon: lifecycleAddonSchema,
  rating: z.number().int().min(1).max(5).optional(),
  note: z.string().default(""),
});

export const tripFeedbackSchema = z.object({
  requestId: z.string(),
  planId: z.string().optional(),
  overallRating: z.number().int().min(1).max(5),
  wouldReuse: z.boolean().optional(),
  liked: z.array(z.string()).default([]),
  disliked: z.array(z.string()).default([]),
  stepFeedback: z.array(stepFeedbackSchema).default([]),
  budgetFit: budgetFitSchema.optional(),
  pacingFit: pacingFitSchema.optional(),
  weatherFit: simpleFitSchema.optional(),
  mobilityFit: simpleFitSchema.optional(),
  addOnFeedback: z.array(addOnFeedbackSchema).default([]),
  normalizedSignals: z.array(z.string()).default([]),
  freeformNotes: z.string().default(""),
  createdAt: z.string(),
});

export const preferenceSummarySchema = z.object({
  preferredActivityTypes: z.array(z.string()).default([]),
  preferredCuisines: z.array(z.string()).default([]),
  avoidedActivityTypes: z.array(z.string()).default([]),
  avoidedCuisines: z.array(z.string()).default([]),
  preferredAddOns: z.array(lifecycleAddonSchema).default([]),
  dislikedAddOns: z.array(lifecycleAddonSchema).default([]),
  preferredBudgetLevel: z.enum(["low", "medium", "high"]).optional(),
  preferredWeatherPreference: z.enum(["indoor", "outdoor", "flexible"]).optional(),
  mobilityDefaults: z.array(z.enum(["stroller-friendly", "elder-friendly", "accessible"])).default([]),
  queueTolerance: queueToleranceSchema.default("medium"),
  positiveSignals: z.array(z.string()).default([]),
  negativeSignals: z.array(z.string()).default([]),
});

export const requestLifecycleAggregateSchema = z.object({
  requestId: z.string(),
  intent: parsedIntentSchema.optional(),
  lifecycleState: lifecycleStateSchema,
  plans: z.array(planCandidateSchema).default([]),
  planJudgements: z.array(planJudgementSchema).default([]),
  planningCycle: planningCycleRecordSchema.optional(),
  selectedPlanId: z.string().optional(),
  confirmedPlanId: z.string().optional(),
  confirmedAt: z.string().optional(),
  executionSummary: executionSummarySchema.optional(),
  fallbackReason: z.string().optional(),
  securedReservationRefs: z.array(z.string()).default([]),
  tripEvents: z.array(tripEventSchema).default([]),
  feedback: tripFeedbackSchema.optional(),
  preferenceSnapshot: preferenceSummarySchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastError: z.string().optional(),
});

export type LifecycleState = z.infer<typeof lifecycleStateSchema>;
export type TripEventType = z.infer<typeof tripEventTypeSchema>;
export type BudgetFit = z.infer<typeof budgetFitSchema>;
export type PacingFit = z.infer<typeof pacingFitSchema>;
export type SimpleFit = z.infer<typeof simpleFitSchema>;
export type QueueTolerance = z.infer<typeof queueToleranceSchema>;
export type TripEvent = z.infer<typeof tripEventSchema>;
export type TripFeedback = z.infer<typeof tripFeedbackSchema>;
export type PreferenceSummary = z.infer<typeof preferenceSummarySchema>;
export type RequestLifecycleAggregate = z.infer<typeof requestLifecycleAggregateSchema>;
