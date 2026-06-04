import { z } from "zod";

export const planningToolNameSchema = z.enum([
  "search_activities",
  "search_restaurants",
  "check_activity_fit",
  "check_restaurant_fit",
  "check_activity_availability",
  "check_restaurant_availability",
  "check_queue",
]);

export const planningDraftStepSchema = z.object({
  stepType: z.enum(["activity", "meal", "add_on"]),
  targetId: z.string().min(1),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  notes: z.array(z.string()).default([]),
});

export const planningDraftPlanSchema = z.object({
  title: z.string().min(1),
  fallbackLevel: z.enum(["primary", "fallback"]).optional(),
  reservationNeeded: z.boolean().optional(),
  suitabilityScore: z.number().optional(),
  shareMessage: z.string().optional(),
  notes: z.array(z.string()).default([]),
  steps: z.array(planningDraftStepSchema).min(2),
});

export const planningAgentResultSchema = z.object({
  plans: z.array(planningDraftPlanSchema).min(1).max(2),
});

export const parsedIntentModelSchema = z.object({
  scenarioHint: z.enum(["family", "friends", "couple", "mixed_group", "unknown"]).default("unknown"),
  outingMode: z.enum(["family", "friends", "couple", "mixed_group"]).default("family"),
  groupType: z.enum(["family", "friends", "couple", "mixed_group"]),
  adults: z.number().int().min(1),
  children: z.number().int().min(0),
  childAges: z.array(z.number().int().min(0)).default([]),
  dietaryNotes: z.array(z.string()).default([]),
  socialNotes: z.array(z.string()).default([]),
  budgetLevel: z.enum(["low", "medium", "high"]).default("medium"),
  weatherPreference: z.enum(["indoor", "outdoor", "flexible"]).default("flexible"),
  celebrationType: z.enum(["none", "birthday", "anniversary"]).default("none"),
  mobilityNeeds: z.array(z.enum(["stroller-friendly", "elder-friendly", "accessible"])).default([]),
  mealCategories: z.array(z.enum([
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
  ])).default([]),
  activityCategories: z.array(z.enum([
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
  ])).default([]),
  planStructurePreference: z.enum([
    "activity_then_meal",
    "meal_then_activity",
    "meal_only",
    "activity_only",
    "either",
  ]).default("either"),
  locationText: z.string().min(1).optional(),
  preferredStartTime: z.string().optional(),
  durationHours: z.number().min(1).max(8).optional(),
  maxDistanceKm: z.number().min(0).default(5),
  keywords: z.array(z.string()).default([]),
  optionalAddOns: z.array(z.enum(["cake", "flowers", "balloons", "gift"])).default([]),
  hardConstraints: z.array(z.string()).default([]),
  softPreferences: z.array(z.string()).default([]),
  needsReview: z.boolean().default(false),
  clarificationQuestion: z.string().optional(),
  clarificationMissingFields: z
    .array(z.enum(["outing_mode", "group_size", "children_ages", "start_time", "duration", "preferences", "location"]))
    .default([]),
});

export type PlanningToolName = z.infer<typeof planningToolNameSchema>;
export type PlanningDraftStep = z.infer<typeof planningDraftStepSchema>;
export type PlanningDraftPlan = z.infer<typeof planningDraftPlanSchema>;
export type PlanningAgentResult = z.infer<typeof planningAgentResultSchema>;
export type ParsedIntentModel = z.infer<typeof parsedIntentModelSchema>;
