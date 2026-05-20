import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const DEFAULT_MODEL = "claude-sonnet-4-6";
const envPath = resolve(process.cwd(), ".env");

let fileEnvCache: Record<string, string> | undefined;

function loadFileEnv(): Record<string, string> {
  if (fileEnvCache) {
    return fileEnvCache;
  }

  if (!existsSync(envPath)) {
    fileEnvCache = {};
    return fileEnvCache;
  }

  const raw = readFileSync(envPath, "utf-8");
  fileEnvCache = raw.split(/\r?\n/u).reduce<Record<string, string>>((values, line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      return values;
    }

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) {
      return values;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim().replace(/^("|')(.*)\1$/u, "$2");
    if (key && value) {
      values[key] = value;
    }

    return values;
  }, {});

  return fileEnvCache;
}

function readEnvValue(...names: string[]): string | undefined {
  const fileEnv = loadFileEnv();

  for (const name of names) {
    const processValue = process.env[name]?.trim();
    if (processValue) {
      return processValue;
    }

    const fileValue = fileEnv[name]?.trim();
    if (fileValue) {
      return fileValue;
    }
  }

  return undefined;
}

function readNumberEnvValue(name: string, fallback: number): number {
  const value = readEnvValue(name);
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function hasAnthropicApiKey(): boolean {
  return Boolean(readEnvValue("ANTHROPIC_API_KEY"));
}

export function getAnthropicConfig(): { apiKey: string; model: string; baseUrl?: string } {
  const apiKey = readEnvValue("ANTHROPIC_API_KEY");

  if (!apiKey) {
    throw new Error("Missing ANTHROPIC_API_KEY. Add it to your local .env before running plan.");
  }

  return {
    apiKey,
    model: readEnvValue("ANTHROPIC_MODEL", "LLM_MODEL") ?? DEFAULT_MODEL,
    baseUrl: readEnvValue("ANTHROPIC_BASE_URL", "LLM_BASE_URL"),
  };
}

export type VenueProviderMode = "mock" | "amap" | "composite";
export type AgendaProviderMode = "local-only" | "external-api";

export function getIpGeolocationConfig(): {
  enabled: boolean;
  provider: string;
  apiUrl?: string;
  apiKey?: string;
  timeoutMs: number;
  defaultRadiusKm: number;
  minConfidence: number;
} {
  const enabled = readEnvValue("IP_GEOLOCATION_ENABLED") !== "false";

  return {
    enabled,
    provider: readEnvValue("IP_GEOLOCATION_PROVIDER") ?? "ip-geolocation",
    apiUrl: readEnvValue("IP_GEOLOCATION_API_URL"),
    apiKey: readEnvValue("IP_GEOLOCATION_API_KEY"),
    timeoutMs: readNumberEnvValue("IP_GEOLOCATION_TIMEOUT_MS", 3000),
    defaultRadiusKm: readNumberEnvValue("IP_GEOLOCATION_DEFAULT_RADIUS_KM", 8),
    minConfidence: readNumberEnvValue("IP_GEOLOCATION_MIN_CONFIDENCE", 0.55),
  };
}

export function getVenueProviderConfig(): {
  mode: VenueProviderMode;
  amapApiKey?: string;
  defaultSearchRadiusKm: number;
  maxSearchRadiusKm: number;
  nominatimBaseUrl: string;
  overpassBaseUrl: string;
} {
  const requestedMode = readEnvValue("OUTING_PROVIDER") as VenueProviderMode | undefined;
  const mode = requestedMode ?? (process.env.VITEST_WORKER_ID ? "mock" : "composite");

  return {
    mode,
    amapApiKey: readEnvValue("AMAP_API_KEY"),
    defaultSearchRadiusKm: readNumberEnvValue("DEFAULT_SEARCH_RADIUS_KM", 5),
    maxSearchRadiusKm: readNumberEnvValue("MAX_SEARCH_RADIUS_KM", 12),
    nominatimBaseUrl: readEnvValue("NOMINATIM_BASE_URL") ?? "https://nominatim.openstreetmap.org",
    overpassBaseUrl: readEnvValue("OVERPASS_BASE_URL") ?? "https://overpass-api.de/api/interpreter",
  };
}

export function hasAmapApiKey(): boolean {
  return Boolean(getVenueProviderConfig().amapApiKey);
}

export function getAgendaProviderConfig(): {
  mode: AgendaProviderMode;
  apiUrl?: string;
  apiToken?: string;
  timeoutMs: number;
} {
  const mode = (readEnvValue("AGENDA_PROVIDER") as AgendaProviderMode | undefined) ?? "local-only";

  return {
    mode,
    apiUrl: readEnvValue("AGENDA_API_URL"),
    apiToken: readEnvValue("AGENDA_API_TOKEN"),
    timeoutMs: readNumberEnvValue("AGENDA_API_TIMEOUT_MS", 5000),
  };
}
