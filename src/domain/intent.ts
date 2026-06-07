import { z } from "zod";

import { groupProfileSchema } from "./group-profile.js";

export const scenarioHintSchema = z.enum(["family", "friends", "couple", "mixed_group", "unknown"]);
export const outingModeSchema = z.enum(["family", "friends", "couple", "mixed_group"]);
export const budgetLevelSchema = z.enum(["low", "medium", "high"]);
export const weatherPreferenceSchema = z.enum(["indoor", "outdoor", "flexible"]);
export const celebrationTypeSchema = z.enum(["none", "birthday", "anniversary"]);
export const mobilityNeedSchema = z.enum(["stroller-friendly", "elder-friendly", "accessible"]);
export const queueToleranceSchema = z.enum(["low", "medium", "high"]);
export const transitPreferenceSchema = z.enum(["walk", "taxi", "flexible"]);
export const durationConstraintModeSchema = z.enum(["strict", "approximate"]);
export const mealCategorySchema = z.enum([
  "bbq",
  "hotpot",
  "coffee",
  "tea",
  "dessert",
  "snack",
  "night_market",
  "western",
  "chinese",
  "japanese",
  "korean",
  "vegetarian",
  "seafood",
  "buffet",
  "drink",
  "unspecified",
]);
export const activityCategorySchema = z.enum([
  "walk",
  "citywalk",
  "shopping",
  "mall",
  "park",
  "playground",
  "museum",
  "exhibition",
  "movie",
  "sports",
  "indoor_play",
  "outdoor_sightseeing",
  "arcade",
  "ktv",
  "performance",
  "tea_house",
  "unspecified",
]);
export const planStructurePreferenceSchema = z.enum([
  "activity_then_meal",
  "meal_then_activity",
  "meal_only",
  "activity_only",
  "either",
]);
export const clarificationFieldSchema = z.enum([
  "outing_mode",
  "group_size",
  "children_ages",
  "start_time",
  "duration",
  "preferences",
  "location",
]);
export const clarificationSchema = z.object({
  question: z.string().min(1),
  missingFields: z.array(clarificationFieldSchema).min(1),
});

export const geoPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const locationSourceSchema = z.enum(["user_input", "geocoded", "device", "defaulted"]);

export const resolvedLocationSchema = z.object({
  queryText: z.string().min(1),
  displayName: z.string().min(1),
  city: z.string().optional(),
  district: z.string().optional(),
  province: z.string().optional(),
  country: z.string().optional(),
  coordinates: geoPointSchema,
  provider: z.string().min(1),
  confidence: z.number().min(0).max(1).default(0.8),
  searchRadiusKm: z.number().min(0.5).max(50).default(5),
  source: locationSourceSchema.default("geocoded"),
});

export const userRequestSchema = z.object({
  requestId: z.string(),
  rawText: z.string().min(1),
  scenarioHint: scenarioHintSchema.default("unknown"),
  locationText: z.string().min(1).optional(),
  location: resolvedLocationSchema.optional(),
  preferredStartTime: z.string().optional(),
  durationHours: z.number().min(1).max(8).optional(),
  durationConstraintMode: durationConstraintModeSchema.default("strict"),
  durationToleranceHours: z.number().min(0).max(4).default(0),
  maxDistanceKm: z.number().min(0),
  budgetLevel: budgetLevelSchema.default("medium"),
  weatherPreference: weatherPreferenceSchema.default("flexible"),
  celebrationType: celebrationTypeSchema.default("none"),
  mobilityNeeds: z.array(mobilityNeedSchema).default([]),
  mealCategories: z.array(mealCategorySchema).default([]),
  activityCategories: z.array(activityCategorySchema).default([]),
  planStructurePreference: planStructurePreferenceSchema.default("either"),
  hardConstraints: z.array(z.string()).default([]),
  softPreferences: z.array(z.string()).default([]),
  arrivalBufferMinutes: z.number().int().min(0).default(15),
  mealBufferMinutes: z.number().int().min(0).default(20),
  queueTolerance: queueToleranceSchema.default("medium"),
  transitPreference: transitPreferenceSchema.default("flexible"),
  status: z.enum(["received", "planned", "confirmed", "executed", "failed"]),
});

export const parsedIntentSchema = z.object({
  request: userRequestSchema,
  outingMode: outingModeSchema.default("family"),
  groupProfile: groupProfileSchema,
  keywords: z.array(z.string()).default([]),
  optionalAddOns: z.array(z.enum(["cake", "flowers", "balloons", "gift"])).default([]),
  needsReview: z.boolean().default(false),
  clarification: clarificationSchema.optional(),
});

export type ScenarioHint = z.infer<typeof scenarioHintSchema>;
export type OutingMode = z.infer<typeof outingModeSchema>;
export type BudgetLevel = z.infer<typeof budgetLevelSchema>;
export type WeatherPreference = z.infer<typeof weatherPreferenceSchema>;
export type CelebrationType = z.infer<typeof celebrationTypeSchema>;
export type MobilityNeed = z.infer<typeof mobilityNeedSchema>;
export type QueueTolerance = z.infer<typeof queueToleranceSchema>;
export type TransitPreference = z.infer<typeof transitPreferenceSchema>;
export type DurationConstraintMode = z.infer<typeof durationConstraintModeSchema>;
export type MealCategory = z.infer<typeof mealCategorySchema>;
export type ActivityCategory = z.infer<typeof activityCategorySchema>;
export type PlanStructurePreference = z.infer<typeof planStructurePreferenceSchema>;
export type ClarificationField = z.infer<typeof clarificationFieldSchema>;
export type Clarification = z.infer<typeof clarificationSchema>;
export type GeoPoint = z.infer<typeof geoPointSchema>;
export type LocationSource = z.infer<typeof locationSourceSchema>;
export type ResolvedLocation = z.infer<typeof resolvedLocationSchema>;
export type UserRequest = z.infer<typeof userRequestSchema>;
export type ParsedIntent = z.infer<typeof parsedIntentSchema>;
