import { getAgendaPlanningContext } from "../agent/agenda-service.js";
import { getRelevantHistory, getRecentHistory } from "../agent/history-query.js";
import { logEvent } from "../agent/logger.js";
import { createRequestId, getCurrentConversation, getLatestLifecycleAggregate } from "../agent/plan-store.js";
import { buildPreferenceSummary } from "../agent/preference-engine.js";
import { callLlm } from "../agent/llm-client.js";
import { type AgendaPlanningContext } from "../domain/agenda.js";
import { type ClarificationField, type ParsedIntent, type ResolvedLocation, parsedIntentSchema } from "../domain/intent.js";
import { type RequestLifecycleAggregate } from "../domain/lifecycle.js";
import { parsedIntentModelSchema, type ParsedIntentModel } from "../domain/planning-agent.js";
import { getOutingProvider } from "../providers/index.js";

const parseIntentSystemPrompt = [
  "You extract a structured outing intent from one natural-language request.",
  "Return JSON only.",
  "Use only these scenarioHint values: family, friends, couple, mixed_group, unknown.",
  "Use only these groupType values: family, friends, couple, mixed_group.",
  "Use only these outingMode values: family, friends, couple, mixed_group.",
  "Use only these clarificationMissingFields values: outing_mode, group_size, children_ages, start_time, duration, preferences, location.",
  "Extract locationText whenever the user gives any place anchor such as 北京海淀, 海淀黄庄, 国贸附近, 东京涩谷, 巴黎11区, near me, nearby, close to me, around X, or 在X附近.",
  "If the user wants nearby recommendations but does not provide a usable place anchor, set needsReview to true and include location in clarificationMissingFields.",
  "Do not invent coordinates, districts, or exact addresses. Only extract the user's place text into locationText.",
  "Infer budgetLevel as low, medium, or high only when the user gave enough signal; otherwise keep the safest default and mark needsReview when that ambiguity would change the plan.",
  "Infer weatherPreference as indoor, outdoor, or flexible based on the user's stated preference. If unstated, flexible is acceptable unless weather sensitivity is central to the request.",
  "Infer celebrationType as none, birthday, or anniversary.",
  "Use mobilityNeeds only from: stroller-friendly, elder-friendly, accessible.",
  "Do not confidently guess critical missing details such as who is going, group size, child ages, start time, duration, location, or whether the user mainly wants activities, a meal, or both.",
  "If start time or duration is genuinely unknown, leave preferredStartTime or durationHours empty rather than inventing a precise value.",
  "Only include optionalAddOns from this set: cake, flowers, balloons, gift.",
  "When critical details are missing, set needsReview to true and provide a short clarificationQuestion plus clarificationMissingFields.",
  "When details are sufficient, set needsReview to false and leave clarificationQuestion empty with clarificationMissingFields as an empty array.",
].join(" ");

const parseIntentRepairPrompt = [
  "Return corrected JSON only.",
  "The JSON must match this shape:",
  '{"scenarioHint":"family|friends|couple|mixed_group|unknown","outingMode":"family|friends|couple|mixed_group","groupType":"family|friends|couple|mixed_group","adults":2,"children":1,"childAges":[5],"dietaryNotes":["dieting-friendly"],"socialNotes":["4 adults"],"locationText":"北京海淀","budgetLevel":"medium","weatherPreference":"flexible","celebrationType":"none","mobilityNeeds":["stroller-friendly"],"maxDistanceKm":5,"keywords":["..."],"optionalAddOns":["cake"],"needsReview":true,"clarificationQuestion":"还缺少谁同行和大概几个人？","clarificationMissingFields":["group_size"]}',
  "preferredStartTime and durationHours are optional. Leave them out when the request does not state them clearly.",
  "Do not invent a precise location, time, or duration just to satisfy the schema.",
  "Do not wrap the JSON in markdown fences.",
].join(" ");

const nearbyPattern = /(附近|近点|离我近|离我们近|就近|around|nearby|near me|close to me)/iu;
const todayContextPattern = /(今天|今晚|今夜|今天下午|今天晚上|下午|晚上|早上|上午|中午)/u;

type ResolutionSource = "llm" | "raw_text" | "agenda" | "provider" | "history" | "preference" | "conversation";

type ResolutionContext = {
  rawText: string;
  extracted: ParsedIntentModel;
  agendaContext?: AgendaPlanningContext;
  history: RequestLifecycleAggregate[];
  recentHistory: RequestLifecycleAggregate[];
  preferenceSummary?: ReturnType<typeof buildPreferenceSummary>;
  currentConversationLocation?: ResolvedLocation;
  authorizedDeviceLocation?: ResolvedLocation;
};

export type ParseIntentOptions = {
  authorizedDeviceLocation?: ResolvedLocation;
};

type ResolvedMissingFields = {
  locationText?: string;
  location?: ResolvedLocation;
  preferredStartTime?: string;
  durationHours?: number;
  budgetLevel: ParsedIntentModel["budgetLevel"];
  weatherPreference: ParsedIntentModel["weatherPreference"];
  mobilityNeeds: ParsedIntentModel["mobilityNeeds"];
  optionalAddOns: ParsedIntentModel["optionalAddOns"];
  outingMode: ParsedIntentModel["outingMode"];
  groupType: ParsedIntentModel["groupType"];
  adults: number;
  children: number;
  childAges: number[];
  needsReview: boolean;
  clarificationQuestion?: string;
  clarificationMissingFields: ClarificationField[];
  blockingFields: ClarificationField[];
  resolutionSources: Partial<Record<ClarificationField, ResolutionSource[]>>;
};

function extractJson(text: string): unknown {
  const trimmed = text.trim();

  if (!trimmed) {
    throw new Error("Intent parser returned an empty response.");
  }

  if (trimmed.startsWith("```") && trimmed.endsWith("```")) {
    return JSON.parse(trimmed.replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, ""));
  }

  return JSON.parse(trimmed);
}

function buildKeywords(rawText: string, modelKeywords: string[]): string[] {
  const fallbackKeywords = rawText
    .trim()
    .replace(/[，。、“”"'!！?？]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  return Array.from(new Set([...modelKeywords, ...fallbackKeywords]));
}

function dedupeClarificationFields(fields: ClarificationField[]): ClarificationField[] {
  return Array.from(new Set(fields));
}

function defaultClarificationQuestion(missingFields: ClarificationField[]): string {
  const normalizedMissingFields = dedupeClarificationFields(missingFields);

  if (normalizedMissingFields.includes("location")) {
    return "你现在大概在哪个位置，或者想按哪个地点附近来搜？比如北京海淀黄庄、东京涩谷、巴黎11区。";
  }

  if (normalizedMissingFields.includes("start_time") && normalizedMissingFields.includes("duration")) {
    return "你打算几点开始，大概玩多久？";
  }

  if (normalizedMissingFields.includes("group_size") && normalizedMissingFields.includes("children_ages")) {
    return "这次一共几个人？如果有小朋友，分别多大？";
  }

  if (normalizedMissingFields.includes("preferences")) {
    return "有没有更偏室内还是户外，或者更想吃饭、玩乐，还是两者结合？";
  }

  if (normalizedMissingFields.includes("start_time")) {
    return "你大概想几点开始？";
  }

  if (normalizedMissingFields.includes("duration")) {
    return "这次大概准备玩多久？";
  }

  if (normalizedMissingFields.includes("group_size")) {
    return "这次大概几个人同行？";
  }

  return "我还缺少几个关键信息，先补充一下再给你方案。";
}

function buildClarification(
  question: string | undefined,
  missingFields: ClarificationField[],
): { question: string; missingFields: ClarificationField[] } | undefined {
  const normalizedMissingFields = dedupeClarificationFields(missingFields);
  if (normalizedMissingFields.length === 0) {
    return undefined;
  }

  return {
    question: question?.trim() || defaultClarificationQuestion(normalizedMissingFields),
    missingFields: normalizedMissingFields,
  };
}

async function repairIntent(rawText: string, invalidResponse: string, errorMessage: string) {
  logEvent({
    component: "parse-intent",
    eventType: "llm.repair_attempt",
    payload: {
      rawText,
      invalidResponse,
      errorMessage,
    },
  });

  const response = await callLlm({
    system: parseIntentRepairPrompt,
    messages: [
      {
        role: "user",
        content: [
          "The previous intent extraction was invalid.",
          `Validation error: ${errorMessage}`,
          `Original request: ${rawText}`,
          "Previous response:",
          invalidResponse,
        ].join("\n"),
      },
    ],
    maxTokens: 1000,
  });

  return parsedIntentModelSchema.parse(extractJson(response.text));
}

function parseClock(value: string): number {
  const [hours, minutes] = value.split(":").map((part) => Number(part));
  return hours * 60 + minutes;
}

function formatClock(hours: number, minutes: number): string {
  return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}`;
}

function minutesToClock(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(totalMinutes, 23 * 60 + 59));
  return formatClock(Math.floor(clamped / 60), clamped % 60);
}

function normalizeClockFromRawText(rawText: string): string | undefined {
  const colonMatch = rawText.match(/\b(\d{1,2}):(\d{2})\b/u);
  if (colonMatch) {
    const hours = Number(colonMatch[1]);
    const minutes = Number(colonMatch[2]);
    if (hours <= 23 && minutes <= 59) {
      return formatClock(hours, minutes);
    }
  }

  const chineseTimeMatch = rawText.match(/(早上|上午|中午|下午|晚上|今晚|傍晚)?\s*(\d{1,2})点(?:(\d{1,2})分?)?/u);
  if (chineseTimeMatch) {
    const prefix = chineseTimeMatch[1] ?? "";
    let hours = Number(chineseTimeMatch[2]);
    const minutes = Number(chineseTimeMatch[3] ?? "0");
    if (minutes > 59) {
      return undefined;
    }

    if (["下午", "晚上", "今晚", "傍晚"].includes(prefix) && hours < 12) {
      hours += 12;
    }

    if (prefix === "中午" && hours < 11) {
      hours += 12;
    }

    if (hours <= 23) {
      return formatClock(hours, minutes);
    }
  }

  if (/今晚|今天晚上|晚上/u.test(rawText)) {
    return "19:00";
  }

  if (/今天下午|下午/u.test(rawText)) {
    return "14:00";
  }

  if (/中午/u.test(rawText)) {
    return "12:00";
  }

  if (/早上|上午/u.test(rawText)) {
    return "09:00";
  }

  return undefined;
}

function shouldUseAgendaContext(rawText: string, missingFields: ClarificationField[]): boolean {
  return todayContextPattern.test(rawText) && missingFields.some((field) => field === "start_time" || field === "duration");
}

function addResolutionSource(
  sources: Partial<Record<ClarificationField, ResolutionSource[]>>,
  field: ClarificationField,
  source: ResolutionSource,
) {
  const current = sources[field] ?? [];
  if (!current.includes(source)) {
    sources[field] = [...current, source];
  }
}

function findLatestResolvedLocation(aggregates: RequestLifecycleAggregate[]): ResolvedLocation | undefined {
  for (const aggregate of aggregates) {
    const location = aggregate.intent?.request.location;
    if (location) {
      return location;
    }
  }

  return undefined;
}

function inferDurationFromHistory(history: RequestLifecycleAggregate[]): number | undefined {
  const durations = history
    .map((aggregate) => aggregate.intent?.request.durationHours)
    .filter((value): value is number => value !== undefined);

  if (durations.length < 3) {
    return undefined;
  }

  const counts = new Map<number, number>();
  for (const duration of durations) {
    counts.set(duration, (counts.get(duration) ?? 0) + 1);
  }

  const [duration, count] = [...counts.entries()].sort((left, right) => right[1] - left[1])[0]!;
  return count >= 3 ? duration : undefined;
}

function inferStartTimeFromHistory(history: RequestLifecycleAggregate[]): string | undefined {
  const startTimes = history
    .map((aggregate) => aggregate.intent?.request.preferredStartTime)
    .filter((value): value is string => Boolean(value));

  if (startTimes.length < 3) {
    return undefined;
  }

  const counts = new Map<string, number>();
  for (const startTime of startTimes) {
    counts.set(startTime, (counts.get(startTime) ?? 0) + 1);
  }

  const [startTime, count] = [...counts.entries()].sort((left, right) => right[1] - left[1])[0]!;
  return count >= 3 ? startTime : undefined;
}

function shouldClarifyPreferences(extracted: ParsedIntentModel, context: ResolutionContext): boolean {
  if (!context.preferenceSummary) {
    return false;
  }

  return Boolean(
    extracted.clarificationMissingFields.includes("preferences")
    || extracted.socialNotes.some((note) => /吃饭|玩乐|先玩再吃|先吃再玩/u.test(note)),
  );
}

function inferModeFromHistory(
  extracted: ParsedIntentModel,
  history: RequestLifecycleAggregate[],
): Pick<ResolvedMissingFields, "outingMode" | "groupType"> | undefined {
  const modes = history
    .map((aggregate) => aggregate.intent)
    .filter((intent): intent is NonNullable<RequestLifecycleAggregate["intent"]> => Boolean(intent));

  if (modes.length < 3) {
    return undefined;
  }

  const counts = new Map<string, number>();
  for (const intent of modes) {
    const key = `${intent.outingMode}:${intent.groupProfile.groupType}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const [key, count] = [...counts.entries()].sort((left, right) => right[1] - left[1])[0]!;
  if (count < 3) {
    return undefined;
  }

  const [outingMode, groupType] = key.split(":") as [ResolvedMissingFields["outingMode"], ResolvedMissingFields["groupType"]];
  return {
    outingMode: extracted.outingMode ?? outingMode,
    groupType: extracted.groupType ?? groupType,
  };
}

function inferGroupFromHistory(
  extracted: ParsedIntentModel,
  history: RequestLifecycleAggregate[],
): Pick<ResolvedMissingFields, "adults" | "children" | "childAges"> | undefined {
  const latest = history.find((aggregate) => aggregate.intent);
  if (!latest?.intent || history.length < 3) {
    return undefined;
  }

  const { adults, children, childAges } = latest.intent.groupProfile;
  if (children > 0 && childAges.length === 0) {
    return undefined;
  }

  return {
    adults: extracted.adults || adults,
    children: extracted.children || children,
    childAges: extracted.childAges.length > 0 ? extracted.childAges : childAges,
  };
}

function computeCandidateMissingFields(rawText: string, extracted: ParsedIntentModel): ClarificationField[] {
  const missingFields = new Set<ClarificationField>(dedupeClarificationFields(extracted.clarificationMissingFields));

  if (nearbyPattern.test(rawText) || missingFields.has("location")) {
    missingFields.add("location");
  }

  if (!extracted.preferredStartTime) {
    missingFields.add("start_time");
  }

  if (extracted.durationHours === undefined) {
    missingFields.add("duration");
  }

  if (!extracted.outingMode || extracted.outingMode !== extracted.groupType) {
    missingFields.add("outing_mode");
  }

  if (extracted.adults + extracted.children <= 0) {
    missingFields.add("group_size");
  }

  if (extracted.children > 0 && extracted.childAges.length === 0) {
    missingFields.add("children_ages");
  }

  return dedupeClarificationFields(Array.from(missingFields));
}

async function buildResolutionContext(
  rawText: string,
  extracted: ParsedIntentModel,
  missingFields: ClarificationField[],
  options: ParseIntentOptions,
): Promise<ResolutionContext> {
  const draftIntent = parsedIntentSchema.parse({
    request: {
      requestId: createRequestId(),
      rawText: rawText.trim(),
      scenarioHint: extracted.scenarioHint,
      locationText: extracted.locationText,
      preferredStartTime: extracted.preferredStartTime,
      durationHours: extracted.durationHours,
      maxDistanceKm: extracted.maxDistanceKm,
      budgetLevel: extracted.budgetLevel,
      weatherPreference: extracted.weatherPreference,
      celebrationType: extracted.celebrationType,
      mobilityNeeds: extracted.mobilityNeeds,
      status: "received",
    },
    outingMode: extracted.outingMode,
    groupProfile: {
      groupType: extracted.groupType,
      adults: extracted.adults,
      children: extracted.children,
      childAges: extracted.childAges,
      dietaryNotes: extracted.dietaryNotes,
      socialNotes: extracted.socialNotes,
    },
    keywords: buildKeywords(rawText, extracted.keywords),
    optionalAddOns: extracted.optionalAddOns,
    needsReview: false,
  });

  const history = getRelevantHistory(draftIntent);
  const recentHistory = getRecentHistory();
  const currentConversation = getCurrentConversation();
  const latestAggregate = getLatestLifecycleAggregate();
  const currentConversationLocation = currentConversation?.requestId === latestAggregate?.requestId
    ? latestAggregate?.intent?.request.location
    : undefined;

  return {
    rawText,
    extracted,
    agendaContext: shouldUseAgendaContext(rawText, missingFields)
      ? await getAgendaPlanningContext().catch(() => undefined)
      : undefined,
    history,
    recentHistory,
    preferenceSummary: history.length ? buildPreferenceSummary(history) : undefined,
    currentConversationLocation,
    authorizedDeviceLocation: options.authorizedDeviceLocation,
  };
}

function inferStartTimeFromAgenda(rawText: string, context?: AgendaPlanningContext): string | undefined {
  if (!context || context.busyWindows.length === 0 || !todayContextPattern.test(rawText)) {
    return undefined;
  }

  const preferredBase = normalizeClockFromRawText(rawText);
  if (!preferredBase) {
    return undefined;
  }

  let candidateMinutes = parseClock(preferredBase);
  const windows = [...context.busyWindows].sort((left, right) => left.startTimeLabel.localeCompare(right.startTimeLabel));

  for (const window of windows) {
    const startMinutes = parseClock(window.startTimeLabel);
    const endMinutes = parseClock(window.endTimeLabel);
    if (candidateMinutes >= startMinutes && candidateMinutes < endMinutes) {
      candidateMinutes = endMinutes;
    }
  }

  return candidateMinutes <= 21 * 60 ? minutesToClock(candidateMinutes) : undefined;
}

function inferDurationFromAgenda(startTime: string | undefined, context?: AgendaPlanningContext): number | undefined {
  if (!startTime || !context || context.busyWindows.length === 0) {
    return undefined;
  }

  const startMinutes = parseClock(startTime);
  const nextBusyWindow = [...context.busyWindows]
    .filter((window) => parseClock(window.startTimeLabel) > startMinutes)
    .sort((left, right) => left.startTimeLabel.localeCompare(right.startTimeLabel))[0];
  const endBoundary = nextBusyWindow ? parseClock(nextBusyWindow.startTimeLabel) : 23 * 60;
  const availableMinutes = endBoundary - startMinutes;

  if (availableMinutes < 4 * 60) {
    return undefined;
  }

  return Math.max(4, Math.min(6, Math.floor(availableMinutes / 60)));
}

async function resolveLocationField(locationText: string | undefined): Promise<ResolvedLocation | undefined> {
  const normalizedLocationText = locationText?.trim();
  if (!normalizedLocationText) {
    return undefined;
  }

  const location = await getOutingProvider().resolveLocation({ queryText: normalizedLocationText }).catch(() => undefined);
  if (!location || location.confidence < 0.6) {
    return undefined;
  }

  return location;
}

async function resolveMissingFields(
  rawText: string,
  extracted: ParsedIntentModel,
  options: ParseIntentOptions = {},
): Promise<ResolvedMissingFields> {
  const initialMissingFields = computeCandidateMissingFields(rawText, extracted);
  const missingFields = new Set<ClarificationField>(initialMissingFields);
  const resolutionSources: Partial<Record<ClarificationField, ResolutionSource[]>> = {};
  const context = await buildResolutionContext(rawText, extracted, initialMissingFields, options);
  const normalizedLocationText = extracted.locationText?.trim();

  let locationText = normalizedLocationText;
  let location = normalizedLocationText ? await resolveLocationField(normalizedLocationText) : undefined;
  if (location) {
    missingFields.delete("location");
    addResolutionSource(resolutionSources, "location", normalizedLocationText ? "provider" : "conversation");
  } else if (context.authorizedDeviceLocation) {
    location = context.authorizedDeviceLocation;
    locationText = locationText ?? context.authorizedDeviceLocation.queryText;
    missingFields.delete("location");
    addResolutionSource(resolutionSources, "location", "conversation");
  } else {
    const fallbackLocation = context.currentConversationLocation
      ?? findLatestResolvedLocation(context.history)
      ?? findLatestResolvedLocation(context.recentHistory);
    if (fallbackLocation) {
      location = fallbackLocation;
      locationText = locationText ?? fallbackLocation.queryText;
      missingFields.delete("location");
      addResolutionSource(
        resolutionSources,
        "location",
        context.currentConversationLocation ? "conversation" : "history",
      );
    }
  }

  let preferredStartTime = extracted.preferredStartTime?.trim() || normalizeClockFromRawText(rawText);
  if (preferredStartTime) {
    missingFields.delete("start_time");
    addResolutionSource(resolutionSources, "start_time", extracted.preferredStartTime ? "llm" : "raw_text");
  } else {
    preferredStartTime = inferStartTimeFromAgenda(rawText, context.agendaContext);
    if (preferredStartTime) {
      missingFields.delete("start_time");
      addResolutionSource(resolutionSources, "start_time", "agenda");
    } else {
      preferredStartTime = inferStartTimeFromHistory(context.history);
      if (preferredStartTime) {
        missingFields.delete("start_time");
        addResolutionSource(resolutionSources, "start_time", "history");
      }
    }
  }

  let durationHours = extracted.durationHours;
  if (durationHours !== undefined) {
    missingFields.delete("duration");
    addResolutionSource(resolutionSources, "duration", "llm");
  } else {
    durationHours = inferDurationFromAgenda(preferredStartTime, context.agendaContext);
    if (durationHours !== undefined) {
      missingFields.delete("duration");
      addResolutionSource(resolutionSources, "duration", "agenda");
    } else {
      durationHours = inferDurationFromHistory(context.history);
      if (durationHours !== undefined) {
        missingFields.delete("duration");
        addResolutionSource(resolutionSources, "duration", "history");
      }
    }
  }

  let budgetLevel = extracted.budgetLevel;
  let weatherPreference = extracted.weatherPreference;
  let mobilityNeeds = extracted.mobilityNeeds;
  let optionalAddOns = extracted.optionalAddOns;
  if (context.preferenceSummary && shouldClarifyPreferences(extracted, context)) {
    if (budgetLevel === "medium" && context.preferenceSummary.preferredBudgetLevel) {
      budgetLevel = context.preferenceSummary.preferredBudgetLevel;
    }
    if (weatherPreference === "flexible" && context.preferenceSummary.preferredWeatherPreference) {
      weatherPreference = context.preferenceSummary.preferredWeatherPreference;
    }
    if (mobilityNeeds.length === 0 && context.preferenceSummary.mobilityDefaults.length > 0) {
      mobilityNeeds = context.preferenceSummary.mobilityDefaults;
    }
    if (optionalAddOns.length === 0 && context.preferenceSummary.preferredAddOns.length > 0) {
      optionalAddOns = context.preferenceSummary.preferredAddOns.filter(
        (addon) => !context.preferenceSummary?.dislikedAddOns.includes(addon),
      );
    }
    if (
      budgetLevel !== extracted.budgetLevel
      || weatherPreference !== extracted.weatherPreference
      || mobilityNeeds !== extracted.mobilityNeeds
      || optionalAddOns !== extracted.optionalAddOns
    ) {
      missingFields.delete("preferences");
      addResolutionSource(resolutionSources, "preferences", "preference");
    }
  }

  let outingMode = extracted.outingMode;
  let groupType = extracted.groupType;
  if (missingFields.has("outing_mode")) {
    const fallbackMode = inferModeFromHistory(extracted, context.history);
    if (fallbackMode) {
      outingMode = fallbackMode.outingMode;
      groupType = fallbackMode.groupType;
      missingFields.delete("outing_mode");
      addResolutionSource(resolutionSources, "outing_mode", "history");
    }
  }

  let adults = extracted.adults;
  let children = extracted.children;
  let childAges = extracted.childAges;
  if (missingFields.has("group_size") || missingFields.has("children_ages")) {
    const fallbackGroup = inferGroupFromHistory(extracted, context.history);
    if (fallbackGroup) {
      adults = fallbackGroup.adults;
      children = fallbackGroup.children;
      childAges = fallbackGroup.childAges;
      if (adults + children > 0) {
        missingFields.delete("group_size");
        addResolutionSource(resolutionSources, "group_size", "history");
      }
      if (children === 0 || childAges.length > 0) {
        missingFields.delete("children_ages");
        addResolutionSource(resolutionSources, "children_ages", "history");
      }
    }
  }

  const unresolvedFields = dedupeClarificationFields(Array.from(missingFields));
  const blockingFields = unresolvedFields.filter((field) => {
    if (field === "location" || field === "outing_mode") {
      return true;
    }
    if (field === "children_ages") {
      return children > 0;
    }
    if (field === "group_size") {
      return adults + children <= 1;
    }
    return false;
  });
  const shouldReuseOriginalQuestion =
    unresolvedFields.length > 0
    && extracted.clarificationMissingFields.length > 0
    && unresolvedFields.every((field) => extracted.clarificationMissingFields.includes(field));

  if (locationText && !location && unresolvedFields.includes("location")) {
    return {
      locationText,
      location: undefined,
      preferredStartTime,
      durationHours,
      budgetLevel,
      weatherPreference,
      mobilityNeeds,
      optionalAddOns,
      outingMode,
      groupType,
      adults,
      children,
      childAges,
      needsReview: true,
      clarificationQuestion: `我还不能准确定位“${locationText}”。请给我更具体一点的位置，比如商圈、地铁站、区县，或者直接发经纬度。`,
      clarificationMissingFields: unresolvedFields,
      blockingFields,
      resolutionSources,
    };
  }

  return {
    locationText,
    location,
    preferredStartTime,
    durationHours,
    budgetLevel,
    weatherPreference,
    mobilityNeeds,
    optionalAddOns,
    outingMode,
    groupType,
    adults,
    children,
    childAges,
    needsReview: unresolvedFields.length > 0,
    clarificationQuestion:
      unresolvedFields.length > 0
        ? shouldReuseOriginalQuestion
          ? extracted.clarificationQuestion
          : defaultClarificationQuestion(unresolvedFields)
        : undefined,
    clarificationMissingFields: unresolvedFields,
    blockingFields,
    resolutionSources,
  };
}

export async function parseIntent(rawText: string, options: ParseIntentOptions = {}): Promise<ParsedIntent> {
  const response = await callLlm({
    system: parseIntentSystemPrompt,
    messages: [
      {
        role: "user",
        content: rawText.trim(),
      },
    ],
    maxTokens: 1000,
  });

  let extracted: ParsedIntentModel;

  try {
    extracted = parsedIntentModelSchema.parse(extractJson(response.text));
  } catch (error) {
    logEvent({
      component: "parse-intent",
      eventType: "llm.validation_error",
      traceId: response.traceId,
      payload: {
        rawText,
        responseText: response.text,
        errorMessage: error instanceof Error ? error.message : "Intent output did not match the schema.",
      },
    });
    try {
      extracted = await repairIntent(
        rawText,
        response.text,
        error instanceof Error ? error.message : "Intent output did not match the schema.",
      );
    } catch {
      throw new Error("Could not parse request into a valid outing intent. Please rephrase with who is going, when, and any preferences.");
    }
  }

  const resolved = await resolveMissingFields(rawText, extracted, options);
  const clarification = buildClarification(resolved.clarificationQuestion, resolved.clarificationMissingFields);

  const parsedIntent = parsedIntentSchema.parse({
    request: {
      requestId: createRequestId(),
      rawText: rawText.trim(),
      scenarioHint: extracted.scenarioHint,
      locationText: resolved.locationText,
      location: resolved.location,
      preferredStartTime: resolved.preferredStartTime,
      durationHours: resolved.durationHours,
      maxDistanceKm: extracted.maxDistanceKm,
      budgetLevel: resolved.budgetLevel,
      weatherPreference: resolved.weatherPreference,
      celebrationType: extracted.celebrationType,
      mobilityNeeds: resolved.mobilityNeeds,
      status: "received",
    },
    outingMode: resolved.outingMode,
    groupProfile: {
      groupType: resolved.groupType,
      adults: resolved.adults,
      children: resolved.children,
      childAges: resolved.childAges,
      dietaryNotes: extracted.dietaryNotes,
      socialNotes: extracted.socialNotes,
    },
    keywords: buildKeywords(rawText, extracted.keywords),
    optionalAddOns: resolved.optionalAddOns,
    needsReview: resolved.needsReview,
    clarification,
  });

  logEvent({
    component: "parse-intent",
    eventType: "cli.command",
    requestId: parsedIntent.request.requestId,
    payload: {
      rawText: parsedIntent.request.rawText,
      parsedIntent,
      blockingFields: resolved.blockingFields,
      clarificationMissingFields: resolved.clarificationMissingFields,
      resolutionSources: resolved.resolutionSources,
    },
  });

  return parsedIntent;
}
