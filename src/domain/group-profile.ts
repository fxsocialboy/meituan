import { z } from "zod";

export const groupTypeSchema = z.enum(["family", "friends", "couple", "mixed_group"]);

export const groupProfileSchema = z.object({
  groupType: groupTypeSchema,
  adults: z.number().int().min(1),
  children: z.number().int().min(0),
  childAges: z.array(z.number().int().min(0)).default([]),
  dietaryNotes: z.array(z.string()).default([]),
  socialNotes: z.array(z.string()).default([]),
});

export type GroupType = z.infer<typeof groupTypeSchema>;
export type GroupProfile = z.infer<typeof groupProfileSchema>;
