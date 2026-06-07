import { z } from "zod";

export const planningCycleStatusSchema = z.enum([
  "draft_generated",
  "under_review",
  "needs_replan",
  "approved",
  "failed_after_max_rounds",
]);

export const planningCycleRecordSchema = z.object({
  cycleId: z.string().min(1),
  requestId: z.string().min(1),
  round: z.number().int().min(1),
  status: planningCycleStatusSchema,
  candidatePlanIds: z.array(z.string()).default([]),
  approvedPlanId: z.string().optional(),
  judgeSummary: z.string().optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type PlanningCycleStatus = z.infer<typeof planningCycleStatusSchema>;
export type PlanningCycleRecord = z.infer<typeof planningCycleRecordSchema>;
