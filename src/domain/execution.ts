import { z } from "zod";

export const executionOutcomeCodeSchema = z.enum(["confirmed", "waitlisted", "held", "partial", "rejected", "skipped"]);
export const executionStatusSummarySchema = z.enum(["ready_to_go", "partially_ready", "needs_attention", "failed"]);

export const executionActionTypeSchema = z.enum([
  "queue",
  "reserve_restaurant",
  "join_waitlist",
  "book_activity",
  "hold_activity_slot",
  "order_addon",
  "send_share",
]);
export const executionStatusSchema = z.enum(["pending", "succeeded", "failed", "skipped"]);

export const executionActionSchema = z.object({
  actionId: z.string(),
  actionType: executionActionTypeSchema,
  planId: z.string(),
  status: executionStatusSchema,
  referenceId: z.string().optional(),
  message: z.string().default(""),
  failureReason: z.string().optional(),
  blocking: z.boolean().default(false),
  degraded: z.boolean().default(false),
  retryable: z.boolean().default(false),
  outcomeCode: executionOutcomeCodeSchema.default("confirmed"),
});

export const movieTicketSummarySchema = z.object({
  venueName: z.string(),
  mockShowTime: z.string(),
  ticketCount: z.number().int().min(1),
  arrivalHint: z.string(),
});

export const performanceTicketSummarySchema = z.object({
  venueName: z.string(),
  mockShowTime: z.string(),
  ticketCount: z.number().int().min(1),
  arrivalHint: z.string(),
});

export const venueVisitSummarySchema = z.object({
  venueName: z.string(),
  mockEntryWindow: z.string(),
  visitorCount: z.number().int().min(1),
  entryHint: z.string(),
});

export const ktvBookingSummarySchema = z.object({
  venueName: z.string(),
  mockRoomWindow: z.string(),
  roomType: z.string(),
  partySizeHint: z.string(),
  arrivalHint: z.string(),
});

export const restaurantBookingSummarySchema = z.object({
  venueName: z.string(),
  mockArrivalTime: z.string(),
  partySize: z.number().int().min(1),
  arrivalHint: z.string(),
});

export const executionSummarySchema = z.object({
  planId: z.string(),
  actions: z.array(executionActionSchema),
  shareMessage: z.string(),
  selectedAddOns: z.array(z.enum(["cake", "flowers", "balloons", "gift"])).default([]),
  usedRecommendedAddOns: z.boolean().default(false),
  executionStatus: executionStatusSummarySchema.default("ready_to_go"),
  readyToGo: z.boolean().default(true),
  blockingIssues: z.array(z.string()).default([]),
  degradedExperienceNotes: z.array(z.string()).default([]),
  departureAdvice: z.array(z.string()).default([]),
  receiptSummary: z.array(z.string()).default([]),
  outcomeMessage: z.string().default(""),
  nextSteps: z.array(z.string()).default([]),
  movieTicketSummary: movieTicketSummarySchema.optional(),
  performanceTicketSummary: performanceTicketSummarySchema.optional(),
  venueVisitSummary: venueVisitSummarySchema.optional(),
  ktvBookingSummary: ktvBookingSummarySchema.optional(),
  restaurantBookingSummary: restaurantBookingSummarySchema.optional(),
});

export type ExecutionAction = z.infer<typeof executionActionSchema>;
export type ExecutionSummary = z.infer<typeof executionSummarySchema>;
export type MovieTicketSummary = z.infer<typeof movieTicketSummarySchema>;
export type PerformanceTicketSummary = z.infer<typeof performanceTicketSummarySchema>;
export type VenueVisitSummary = z.infer<typeof venueVisitSummarySchema>;
export type KtvBookingSummary = z.infer<typeof ktvBookingSummarySchema>;
export type RestaurantBookingSummary = z.infer<typeof restaurantBookingSummarySchema>;
