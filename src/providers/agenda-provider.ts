import { randomUUID } from "node:crypto";

import { z } from "zod";

import { getAgendaProviderConfig, type AgendaProviderMode } from "../config/env.js";
import { type AgendaItem } from "../domain/agenda.js";
import { fetchJson } from "../lib/http.js";

const externalAgendaApiSchema = z.object({
  items: z.array(z.object({
    itemId: z.string().optional(),
    title: z.string(),
    startTimeLabel: z.string().optional(),
    endTimeLabel: z.string().optional(),
    statusLabel: z.string().optional(),
    requestId: z.string().optional(),
    planId: z.string().optional(),
    notes: z.array(z.string()).default([]),
  })).default([]),
  userContext: z.object({
    displayName: z.string().optional(),
    timezone: z.string().optional(),
  }).optional(),
});

export type ExternalAgendaResult = {
  items: AgendaItem[];
  userContext?: {
    displayName?: string;
    timezone?: string;
  };
  errorMessage?: string;
};

export interface AgendaProvider {
  listTodayAgenda(): Promise<ExternalAgendaResult>;
}

class LocalOnlyAgendaProvider implements AgendaProvider {
  async listTodayAgenda(): Promise<ExternalAgendaResult> {
    return { items: [] };
  }
}

class ExternalApiAgendaProvider implements AgendaProvider {
  constructor(
    private readonly config: {
      apiUrl: string;
      apiToken?: string;
      timeoutMs: number;
    },
  ) {}

  async listTodayAgenda(): Promise<ExternalAgendaResult> {
    try {
      const payload = externalAgendaApiSchema.parse(
        await fetchJson(this.config.apiUrl, {
          headers: this.config.apiToken
            ? {
                Authorization: `Bearer ${this.config.apiToken}`,
              }
            : undefined,
          timeoutMs: this.config.timeoutMs,
        }),
      );

      return {
        items: payload.items.map((item) => ({
          itemId: item.itemId ?? randomUUID(),
          title: item.title,
          startTimeLabel: item.startTimeLabel,
          endTimeLabel: item.endTimeLabel,
          statusLabel: item.statusLabel ?? "已安排",
          source: "external_calendar",
          requestId: item.requestId,
          planId: item.planId,
          notes: item.notes,
        })),
        userContext: payload.userContext,
      };
    } catch (error) {
      return {
        items: [],
        errorMessage: error instanceof Error ? error.message : "Unknown external agenda error.",
      };
    }
  }
}

function buildProvider(mode: AgendaProviderMode, config: ReturnType<typeof getAgendaProviderConfig>): AgendaProvider {
  if (mode === "external-api" && config.apiUrl) {
    return new ExternalApiAgendaProvider({
      apiUrl: config.apiUrl,
      apiToken: config.apiToken,
      timeoutMs: config.timeoutMs,
    });
  }

  return new LocalOnlyAgendaProvider();
}

let cachedProvider: AgendaProvider | undefined;
let cachedSignature: string | undefined;

export function getAgendaProvider(): AgendaProvider {
  const config = getAgendaProviderConfig();
  const signature = JSON.stringify(config);
  if (!cachedProvider || cachedSignature !== signature) {
    cachedProvider = buildProvider(config.mode, config);
    cachedSignature = signature;
  }

  return cachedProvider;
}
