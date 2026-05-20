import { z } from "zod";

export const agendaSourceSchema = z.enum(["local_outing", "external_calendar"]);

export const agendaItemSchema = z.object({
  itemId: z.string(),
  title: z.string(),
  startTimeLabel: z.string().optional(),
  endTimeLabel: z.string().optional(),
  statusLabel: z.string(),
  source: agendaSourceSchema,
  requestId: z.string().optional(),
  planId: z.string().optional(),
  notes: z.array(z.string()).default([]),
});

export const userContextSchema = z.object({
  displayName: z.string().optional(),
  timezone: z.string().optional(),
  todayAgendaSourceAvailable: z.boolean(),
});

export const agendaSnapshotSchema = z.object({
  generatedAt: z.string(),
  localItems: z.array(agendaItemSchema).default([]),
  externalItems: z.array(agendaItemSchema).default([]),
  externalSourceConfigured: z.boolean(),
  externalSourceHealthy: z.boolean(),
  userContext: userContextSchema.optional(),
  notes: z.array(z.string()).default([]),
});

export const agendaBusyWindowSchema = z.object({
  startTimeLabel: z.string(),
  endTimeLabel: z.string(),
  title: z.string(),
  source: agendaSourceSchema,
});

export const agendaPlanningContextSchema = z.object({
  timezone: z.string().optional(),
  busyWindows: z.array(agendaBusyWindowSchema).default([]),
  hasReliableAgendaSource: z.boolean(),
});

export type AgendaSource = z.infer<typeof agendaSourceSchema>;
export type AgendaItem = z.infer<typeof agendaItemSchema>;
export type UserContext = z.infer<typeof userContextSchema>;
export type AgendaSnapshot = z.infer<typeof agendaSnapshotSchema>;
export type AgendaBusyWindow = z.infer<typeof agendaBusyWindowSchema>;
export type AgendaPlanningContext = z.infer<typeof agendaPlanningContextSchema>;
