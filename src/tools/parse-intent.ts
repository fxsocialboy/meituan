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
  "Use only these mealCategories values: bbq, hotpot, coffee, tea, dessert, snack, night_market, western, chinese, japanese, korean, vegetarian, seafood, buffet, drink, unspecified.",
  "Use only these activityCategories values: walk, citywalk, shopping, mall, park, playground, museum, exhibition, movie, sports, indoor_play, outdoor_sightseeing, arcade, ktv, performance, tea_house, unspecified.",
  "Use only these planStructurePreference values: activity_then_meal, meal_then_activity, meal_only, activity_only, either.",
  "When the user explicitly names a food type, meal style, or activity style, capture it in mealCategories or activityCategories.",
  "Put must-have constraints into hardConstraints and nice-to-have preferences into softPreferences.",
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

const nearbyPattern = /(\u9644\u8fd1|\u8fd1\u70b9|\u79bb\u6211\u8fd1|\u79bb\u6211\u4eec\u8fd1|\u5c31\u8fd1|around|nearby|near me|close to me)/iu;
const todayContextPattern = /(\u4eca\u5929|\u4eca\u665a|\u4eca\u591c|\u4eca\u5929\u4e0b\u5348|\u4eca\u5929\u665a\u4e0a|\u4e0b\u5348|\u665a\u4e0a|\u65e9\u4e0a|\u4e0a\u5348|\u4e2d\u5348)/u;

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
  durationConstraintMode: "strict" | "approximate";
  durationToleranceHours: number;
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

type DetectedPreferenceFields = Pick<
  ParsedIntentModel,
  "mealCategories" | "activityCategories" | "planStructurePreference" | "hardConstraints" | "softPreferences"
>;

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

function dedupeStringList(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function mergeEnumList<T extends string>(primary: T[], fallback: T[]): T[] {
  return Array.from(new Set([...primary, ...fallback]));
}

function detectStructuredPreferences(rawText: string): DetectedPreferenceFields {
  const mealCategories = new Set<ParsedIntentModel["mealCategories"][number]>();
  const activityCategories = new Set<ParsedIntentModel["activityCategories"][number]>();
  const hardConstraints: string[] = [];
  const softPreferences: string[] = [];

  const addHard = (value: string) => hardConstraints.push(value);
  const addSoft = (value: string) => softPreferences.push(value);

  if (/烧烤|bbq|barbecue/iu.test(rawText)) {
    mealCategories.add("bbq");
    addHard("meal_category:bbq");
  }
  if (/火锅|hotpot/iu.test(rawText)) {
    mealCategories.add("hotpot");
    addHard("meal_category:hotpot");
  }
  if (/咖啡|coffee|cafe/iu.test(rawText)) {
    mealCategories.add("coffee");
  }
  if (/茶馆|tea|下午茶|喝茶/u.test(rawText)) {
    mealCategories.add("tea");
  }
  if (/甜品|dessert/u.test(rawText)) {
    mealCategories.add("dessert");
  }
  if (/小吃|snack|夜宵/u.test(rawText)) {
    mealCategories.add("snack");
  }
  if (/夜市|night market/iu.test(rawText)) {
    mealCategories.add("night_market");
  }
  if (/西餐|western/iu.test(rawText)) {
    mealCategories.add("western");
  }
  if (/中餐|chinese/iu.test(rawText)) {
    mealCategories.add("chinese");
  }
  if (/日料|寿司|japanese|sushi/iu.test(rawText)) {
    mealCategories.add("japanese");
  }
  if (/韩餐|烤肉|korean/iu.test(rawText)) {
    mealCategories.add("korean");
  }
  if (/素食|vegetarian/iu.test(rawText)) {
    mealCategories.add("vegetarian");
  }
  if (/海鲜|seafood/iu.test(rawText)) {
    mealCategories.add("seafood");
  }
  if (/自助|buffet/u.test(rawText)) {
    mealCategories.add("buffet");
  }
  if (/喝点东西|饮品|drink/u.test(rawText)) {
    mealCategories.add("drink");
  }

  if (/散步|walk/u.test(rawText)) {
    activityCategories.add("walk");
    addHard("activity_category:walk");
  }
  if (/citywalk/iu.test(rawText)) {
    activityCategories.add("citywalk");
  }
  if (/逛街|shopping/u.test(rawText)) {
    activityCategories.add("shopping");
  }
  if (/商场|mall/u.test(rawText)) {
    activityCategories.add("mall");
  }
  if (/公园|park/u.test(rawText)) {
    activityCategories.add("park");
  }
  if (/乐园|playground/u.test(rawText)) {
    activityCategories.add("playground");
  }
  if (/博物馆|museum/u.test(rawText)) {
    activityCategories.add("museum");
  }
  if (/展览|展|exhibition/u.test(rawText)) {
    activityCategories.add("exhibition");
  }
  if (/电影|影院|movie/u.test(rawText)) {
    activityCategories.add("movie");
  }
  if (/运动|sports|打球|羽毛球|篮球/iu.test(rawText)) {
    activityCategories.add("sports");
  }
  if (/室内乐园|亲子乐园|indoor play/u.test(rawText)) {
    activityCategories.add("indoor_play");
  }
  if (/景点|观景|sightseeing/u.test(rawText)) {
    activityCategories.add("outdoor_sightseeing");
  }
  if (/游戏厅|arcade/u.test(rawText)) {
    activityCategories.add("arcade");
  }
  if (/ktv|karaoke|唱歌|唱k|歌城|量贩/iu.test(rawText)) {
    activityCategories.add("ktv");
    addHard("activity_category:ktv");
  }
  if (/演出|脱口秀|剧场|performance/u.test(rawText)) {
    activityCategories.add("performance");
  }
  if (/茶馆|茶舍|tea house/u.test(rawText)) {
    activityCategories.add("tea_house");
  }

  let planStructurePreference: ParsedIntentModel["planStructurePreference"] = "either";
  if (/先玩再吃|先逛再吃/u.test(rawText)) {
    planStructurePreference = "activity_then_meal";
    addHard("plan_structure:activity_then_meal");
  } else if (/先吃再玩|先吃后玩/u.test(rawText)) {
    planStructurePreference = "meal_then_activity";
    addHard("plan_structure:meal_then_activity");
  } else if (/只吃饭|只吃点东西/u.test(rawText)) {
    planStructurePreference = "meal_only";
  } else if (/只玩|只逛|只散步/u.test(rawText)) {
    planStructurePreference = "activity_only";
  }

  if (/预算高一点|预算提高|贵一点|好一点/u.test(rawText)) {
    addHard("budget:raise");
  }
  if (/别太远|不要太远|离家别太远/u.test(rawText)) {
    addHard("distance:nearby");
  }
  if (/室内一点|室内为主/u.test(rawText)) {
    addSoft("prefer:indoor");
  }
  if (/室外一点|户外为主/u.test(rawText)) {
    addSoft("prefer:outdoor");
  }
  if (/安静一点|轻松一点/u.test(rawText)) {
    addSoft("pace:relaxed");
  }

  return {
    mealCategories: mealCategories.size ? Array.from(mealCategories) : ["unspecified"],
    activityCategories: activityCategories.size ? Array.from(activityCategories) : ["unspecified"],
    planStructurePreference,
    hardConstraints: dedupeStringList(hardConstraints),
    softPreferences: dedupeStringList(softPreferences),
  };
}

function extractLocationTextFromRawText(rawText: string): string | undefined {
  const normalized = rawText.trim();

  const structuredLocationMatch = normalized.match(/(?:^|\n)(?:location|地点|位置)\s*[:：]\s*(.+)$/imu);
  if (structuredLocationMatch?.[1]) {
    return normalizeLocationCandidate(structuredLocationMatch[1]);
  }

  const aroundMatch = normalized.match(/(?:在|去|到)\s*([^，。,.；;\n]{2,60}?)(?:附近|周边|旁边|一带)/u);
  if (aroundMatch?.[1]) {
    return normalizeLocationCandidate(aroundMatch[1]);
  }

  const suffixMatch = normalized.match(/([^，。,.；;\n]{2,60}?)(?:附近|周边|旁边|一带)/u);
  if (suffixMatch?.[1]) {
    return normalizeLocationCandidate(suffixMatch[1]);
  }

  const nearMatch = normalized.match(/\bnear\s+([a-z0-9 ,.'-]{3,80})/iu);
  if (nearMatch?.[1]) {
    return normalizeLocationCandidate(nearMatch[1]);
  }

  const prepositionMatch = normalized.match(/\b(?:in|at|around|close to)\s+([a-z][a-z0-9 ,.'&/-]{2,80})/iu);
  if (prepositionMatch?.[1]) {
    return normalizeLocationCandidate(prepositionMatch[1]);
  }

  return undefined;
}

function normalizeLocationCandidate(locationText: string | undefined): string | undefined {
  if (!locationText) {
    return undefined;
  }

  const normalized = locationText
    .trim()
    .replace(/^(?:location|place)\s*:\s*/iu, "")
    .replace(/^(?:在|去|到|near|nearby|around|close to|at|in)\s+/iu, "")
    .replace(/\s+(?:for|with|walk|dinner|lunch|brunch|supper|bbq|hotpot|coffee|movie|ktv|shopping|activity|activities).*$/iu, "")
    .replace(/[，。,.；;:\s]+$/gu, "")
    .replace(/\s+/gu, " ")
    .trim();

  return normalized || undefined;
}

function isLikelyConcreteLocationText(locationText: string | undefined): boolean {
  const normalized = normalizeLocationCandidate(locationText);
  if (!normalized || isPlaceholderLocationText(normalized)) {
    return false;
  }

  if (extractExplicitCityHints(normalized).length > 0) {
    return true;
  }

  if (/(广场|商圈|商场|大学|校区|中学|小学|公园|博物馆|地铁站|火车站|高铁站|路|街|mall|plaza|square|park|campus|university|station|road|street)/iu.test(normalized)) {
    return true;
  }

  if (/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,}\b/u.test(normalized)) {
    return true;
  }

  if (/[想去玩吃喝约和朋友孩子老婆老公]/u.test(normalized)) {
    return false;
  }

  return normalized.length >= 3;
}

function applyRawLocationFallback(rawText: string, extracted: ParsedIntentModel): ParsedIntentModel {
  if (normalizeLocationCandidate(extracted.locationText)) {
    return extracted;
  }

  const rawLocationText = extractLocationTextFromRawText(rawText);
  if (!isLikelyConcreteLocationText(rawLocationText)) {
    return extracted;
  }

  return {
    ...extracted,
    locationText: normalizeLocationCandidate(rawLocationText),
  };
}

const placeholderLocationPatterns = [
  /^待确定$/u,
  /^未定$/u,
  /^附近$/u,
  /^周边$/u,
  /^就近$/u,
  /^nearby$/iu,
  /^near me$/iu,
  /^close to me$/iu,
];

function isPlaceholderLocationText(locationText: string | undefined): boolean {
  const normalized = locationText?.trim();
  if (!normalized) {
    return false;
  }

  return placeholderLocationPatterns.some((pattern) => pattern.test(normalized));
}

function isPotentiallyAmbiguousShortLocation(locationText: string | undefined): boolean {
  const normalized = locationText?.trim();
  if (!normalized) {
    return false;
  }

  if (extractExplicitCityHints(normalized).length > 0) {
    return false;
  }

  return normalized.length <= 8 && /(东路|西路|南路|北路|中路|大道|大街|路|街)$/u.test(normalized);
}

function normalizeComparableText(value: string | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/\b(?:location|place|near|nearby|near me|close to me|close to|around|at|in|the)\b/giu, "")
    .replace(/(?:附近|周边|旁边|一带|around|nearby|near me|close to me|near)/giu, "")
    .replace(/[，。,.；;:'"\-_/\\()\[\]\s]/gu, "")
    .trim();
}

function buildLocationResolutionCandidates(locationText: string | undefined): string[] {
  const normalized = normalizeLocationCandidate(locationText);
  if (!normalized) {
    return [];
  }

  const candidates = new Set<string>([normalized]);
  const inMatch = normalized.match(/^(.+?)\s+in\s+(.+)$/iu);
  if (inMatch) {
    candidates.add(`${inMatch[2].trim()} ${inMatch[1].trim()}`);
  }

  const commaMatch = normalized.match(/^(.+?),\s*(.+)$/u);
  if (commaMatch) {
    candidates.add(`${commaMatch[2].trim()} ${commaMatch[1].trim()}`);
  }

  return Array.from(candidates).filter(Boolean);
}

function isLocationTextGroundedInRawText(rawText: string, locationText: string | undefined): boolean {
  const normalizedLocation = normalizeComparableText(locationText);
  if (!normalizedLocation) {
    return false;
  }

  const explicitLocation = extractLocationTextFromRawText(rawText);
  const normalizedExplicitLocation = normalizeComparableText(explicitLocation);
  if (normalizedExplicitLocation) {
    return normalizedLocation.includes(normalizedExplicitLocation) || normalizedExplicitLocation.includes(normalizedLocation);
  }

  const normalizedRawText = normalizeComparableText(rawText);
  return normalizedRawText.includes(normalizedLocation);
}

function hasExplicitGroupSizeSignal(rawText: string): boolean {
  return /(\d+\s*个人|\d+\s*人\b|group of\s+\d+|with\s+\d+\s+(friends?|people)|我自己|一个人|alone|solo|myself|我和女朋友|我和男朋友|我和老婆|我和老公|我和对象|couple|girlfriend|boyfriend|wife|husband|partner|老婆孩子|老公孩子|一家|family|和一个朋友|和1个朋友|with a friend)/iu.test(rawText);
}

function hasExplicitGroupModeSignal(rawText: string): boolean {
  return /(老婆孩子|老公孩子|一家|亲子|family|女朋友|男朋友|对象|情侣|约会|couple|date|partner|朋友|同学|闺蜜|兄弟|friends?|classmates?|buddies)/iu.test(rawText);
}

function extractExplicitHeadcount(rawText: string): number | undefined {
  const countMatch = rawText.match(/(?:一共|我们|就我们)?\s*(\d{1,2}|一|二|两|三|四|五|六|七|八|九|十)\s*个?(?:人|位)?/u);
  if (!countMatch?.[1]) {
    return undefined;
  }

  return parseChineseNumber(countMatch[1]) ?? Number(countMatch[1]) ?? undefined;
}

function inferGroupProfileFromRawText(rawText: string): Pick<
  ParsedIntentModel,
  "scenarioHint" | "outingMode" | "groupType" | "adults" | "children" | "childAges" | "socialNotes"
> {
  const childAgeMatches = [...rawText.matchAll(/(\d{1,2})\s*岁/gu)];
  const childAges = childAgeMatches.map((match) => Number(match[1])).filter((age) => Number.isFinite(age));

  if (/(老婆孩子|老公孩子|一家|亲子|家人)/u.test(rawText)) {
    return {
      scenarioHint: "family",
      outingMode: "family",
      groupType: "family",
      adults: 2,
      children: Math.max(1, childAges.length || (/(孩子|小朋友)/u.test(rawText) ? 1 : 0)),
      childAges,
      socialNotes: [],
    };
  }

  if (/(女朋友|男朋友|对象|情侣|约会)/u.test(rawText)) {
    return {
      scenarioHint: "couple",
      outingMode: "couple",
      groupType: "couple",
      adults: 2,
      children: 0,
      childAges: [],
      socialNotes: [],
    };
  }

  const friendCountMatch = rawText.match(/和\s*(\d{1,2}|一|二|两|三|四|五|六|七|八|九|十)\s*个?(?:朋友|同学)/u);
  if (friendCountMatch) {
    const extraFriends = parseChineseNumber(friendCountMatch[1]) ?? Number(friendCountMatch[1]) ?? 0;
    return {
      scenarioHint: "friends",
      outingMode: "friends",
      groupType: "friends",
      adults: Math.max(2, 1 + extraFriends),
      children: 0,
      childAges: [],
      socialNotes: [],
    };
  }

  if (/(朋友|同学|闺蜜|兄弟)/u.test(rawText)) {
    return {
      scenarioHint: "friends",
      outingMode: "friends",
      groupType: "friends",
      adults: 2,
      children: 0,
      childAges: [],
      socialNotes: [],
    };
  }

  return {
    scenarioHint: "unknown",
    outingMode: "friends",
    groupType: "friends",
    adults: 1,
    children: 0,
    childAges: [],
    socialNotes: [],
  };
}

function inferBudgetLevelFromRawText(rawText: string): ParsedIntentModel["budgetLevel"] {
  if (/(预算高|贵一点|吃好一点|豪华|high budget)/iu.test(rawText)) {
    return "high";
  }

  if (/(便宜点|省钱|预算低|别太贵|不太贵|low budget)/iu.test(rawText)) {
    return "medium";
  }

  return "medium";
}

function inferEnglishGroupProfileFromRawText(rawText: string): Pick<
  ParsedIntentModel,
  "scenarioHint" | "outingMode" | "groupType" | "adults" | "children" | "childAges" | "socialNotes"
> | undefined {
  const childAgeMatches = [...rawText.matchAll(/(\d{1,2})\s*(?:years? old|yo)\b/giu)];
  const childAges = childAgeMatches.map((match) => Number(match[1])).filter((age) => Number.isFinite(age));

  if (/\b(wife|husband|family|kid|kids|child|children)\b/iu.test(rawText)) {
    return {
      scenarioHint: "family",
      outingMode: "family",
      groupType: "family",
      adults: 2,
      children: Math.max(1, childAges.length || (/\b(kid|kids|child|children)\b/iu.test(rawText) ? 1 : 0)),
      childAges,
      socialNotes: [],
    };
  }

  if (/\b(couple|girlfriend|boyfriend|date|dating)\b/iu.test(rawText)) {
    return {
      scenarioHint: "couple",
      outingMode: "couple",
      groupType: "couple",
      adults: 2,
      children: 0,
      childAges: [],
      socialNotes: [],
    };
  }

  const englishFriendCountMatch = rawText.match(/\b(group of|with)\s+(\d{1,2})\s+(friends?|classmates?|people)\b/iu);
  if (englishFriendCountMatch) {
    const parsedCount = Number(englishFriendCountMatch[2]);
    return {
      scenarioHint: "friends",
      outingMode: "friends",
      groupType: "friends",
      adults: Number.isFinite(parsedCount) ? Math.max(2, parsedCount) : 2,
      children: 0,
      childAges: [],
      socialNotes: [],
    };
  }

  if (/\b(friends?|classmates?|buddies)\b/iu.test(rawText)) {
    return {
      scenarioHint: "friends",
      outingMode: "friends",
      groupType: "friends",
      adults: 2,
      children: 0,
      childAges: [],
      socialNotes: [],
    };
  }

  return undefined;
}

function inferWeatherPreferenceFromRawText(rawText: string): ParsedIntentModel["weatherPreference"] {
  if (/(室内|indoor)/iu.test(rawText)) {
    return "indoor";
  }
  if (/(室外|户外|outdoor)/iu.test(rawText)) {
    return "outdoor";
  }
  return "flexible";
}

function inferCelebrationTypeFromRawText(rawText: string): ParsedIntentModel["celebrationType"] {
  if (/(生日|birthday)/iu.test(rawText)) {
    return "birthday";
  }
  if (/(纪念日|anniversary)/iu.test(rawText)) {
    return "anniversary";
  }
  return "none";
}

function extractExplicitHeadcountStable(rawText: string): number | undefined {
  const countMatch = rawText.match(/(?:一共\s*|我们|就我们)?\s*(\d{1,2}|一|二|两|三|四|五|六|七|八|九|十)\s*(?:个(?:人|位)?|人|位)/u);
  if (!countMatch?.[1]) {
    return undefined;
  }

  return parseChineseNumber(countMatch[1]) ?? Number(countMatch[1]) ?? undefined;
}

function applyExplicitHeadcount<
  T extends Pick<ParsedIntentModel, "scenarioHint" | "outingMode" | "groupType" | "adults" | "children" | "childAges" | "socialNotes">
>(rawText: string, group: T): T {
  const explicitHeadcount = extractExplicitHeadcountStable(rawText);
  if (!explicitHeadcount || group.children > 0) {
    return group;
  }

  return {
    ...group,
    adults: Math.max(1, explicitHeadcount),
  };
}

function buildRuleBasedIntentModel(rawText: string): ParsedIntentModel {
  const group = applyExplicitHeadcount(
    rawText,
    inferEnglishGroupProfileFromRawText(rawText) ?? inferGroupProfileFromRawText(rawText),
  );
  const detectedPreferences = detectStructuredPreferences(rawText);
  const locationText = extractLocationTextFromRawText(rawText);
  const preferredStartTime = normalizeClockFromRawText(rawText);
  const durationHours = inferDurationFromRawText(rawText, preferredStartTime);
  const clarificationMissingFields: ClarificationField[] = [];

  if (!locationText) {
    clarificationMissingFields.push("location");
  }
  if (!preferredStartTime) {
    clarificationMissingFields.push("start_time");
  }
  if (durationHours === undefined) {
    clarificationMissingFields.push("duration");
  }
  if (group.scenarioHint === "unknown") {
    clarificationMissingFields.push("outing_mode", "group_size");
  }
  if (group.children > 0 && group.childAges.length === 0) {
    clarificationMissingFields.push("children_ages");
  }

  return parsedIntentModelSchema.parse({
    scenarioHint: group.scenarioHint,
    outingMode: group.outingMode,
    groupType: group.groupType,
    adults: group.adults,
    children: group.children,
    childAges: group.childAges,
    dietaryNotes: [],
    socialNotes: group.socialNotes,
    locationText,
    budgetLevel: inferBudgetLevelFromRawText(rawText),
    weatherPreference: inferWeatherPreferenceFromRawText(rawText),
    celebrationType: inferCelebrationTypeFromRawText(rawText),
    mobilityNeeds: [],
    mealCategories: detectedPreferences.mealCategories,
    activityCategories: detectedPreferences.activityCategories,
    planStructurePreference: detectedPreferences.planStructurePreference,
    preferredStartTime,
    durationHours,
    maxDistanceKm: 5,
    keywords: [],
    optionalAddOns: [],
    hardConstraints: detectedPreferences.hardConstraints,
    softPreferences: detectedPreferences.softPreferences,
    needsReview: clarificationMissingFields.length > 0,
    clarificationQuestion: clarificationMissingFields.length > 0 ? defaultClarificationQuestion(clarificationMissingFields) : "",
    clarificationMissingFields,
  });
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

  if (normalizedMissingFields.includes("outing_mode") && !normalizedMissingFields.includes("group_size")) {
    return "这次更像朋友一起、情侣约会，还是家人出游？告诉我一种同行场景，我就能按这个方向规划。";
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

function normalizeHourWithPrefix(prefix: string, rawHour: number): number | undefined {
  let hours = rawHour;

  if (["\u4e0b\u5348", "\u665a\u4e0a", "\u4eca\u665a", "\u508d\u665a"].includes(prefix) && hours < 12) {
    hours += 12;
  }

  if (prefix === "\u4e2d\u5348" && hours < 11) {
    hours += 12;
  }

  return hours >= 0 && hours <= 23 ? hours : undefined;
}

function parseChineseNumber(value: string | undefined): number | undefined {
  const normalized = value?.trim() ?? "";
  if (!normalized) {
    return undefined;
  }

  if (/^\d{1,2}$/u.test(normalized)) {
    return Number(normalized);
  }

  const digitMap = new Map<string, number>([
    ["\u96f6", 0],
    ["\u4e00", 1],
    ["\u4e8c", 2],
    ["\u4e24", 2],
    ["\u4e09", 3],
    ["\u56db", 4],
    ["\u4e94", 5],
    ["\u516d", 6],
    ["\u4e03", 7],
    ["\u516b", 8],
    ["\u4e5d", 9],
  ]);

  if (normalized === "\u5341") {
    return 10;
  }

  if (normalized.startsWith("\u5341")) {
    const ones = digitMap.get(normalized.slice(1));
    return ones === undefined ? undefined : 10 + ones;
  }

  if (normalized.endsWith("\u5341")) {
    const tens = digitMap.get(normalized[0]);
    return tens === undefined ? undefined : tens * 10;
  }

  const tenIndex = normalized.indexOf("\u5341");
  if (tenIndex > 0) {
    const tens = digitMap.get(normalized.slice(0, tenIndex));
    const ones = digitMap.get(normalized.slice(tenIndex + 1));
    if (tens === undefined || ones === undefined) {
      return undefined;
    }

    return tens * 10 + ones;
  }

  return digitMap.get(normalized);
}

function toMinuteValue(value: string | undefined): number {
  if (!value) {
    return 0;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 59) {
    return 0;
  }

  return parsed;
}

function formatClock(hours: number, minutes: number): string {
  return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}`;
}

function isNormalizedClock(value: string | undefined): value is string {
  return Boolean(value && /^\d{2}:\d{2}$/u.test(value));
}

function minutesToClock(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(totalMinutes, 23 * 60 + 59));
  return formatClock(Math.floor(clamped / 60), clamped % 60);
}

function normalizeClockFromRawText(rawText: string): string | undefined {
  const meridiemMatch = rawText.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/iu);
  if (meridiemMatch) {
    let hours = Number(meridiemMatch[1]);
    const minutes = Number(meridiemMatch[2] ?? "0");
    const meridiem = meridiemMatch[3].toLowerCase();
    if (meridiem === "pm" && hours < 12) {
      hours += 12;
    }
    if (meridiem === "am" && hours === 12) {
      hours = 0;
    }
    if (hours <= 23 && minutes <= 59) {
      return formatClock(hours, minutes);
    }
  }

  const colonMatch = rawText.match(/\b(\d{1,2}):(\d{2})\b/u);
  if (colonMatch) {
    const hours = Number(colonMatch[1]);
    const minutes = Number(colonMatch[2]);
    if (hours <= 23 && minutes <= 59) {
      return formatClock(hours, minutes);
    }
  }

  const chineseTimeMatch = rawText.match(
    /(\u65e9\u4e0a|\u4e0a\u5348|\u4e2d\u5348|\u4e0b\u5348|\u665a\u4e0a|\u4eca\u665a|\u508d\u665a)?\s*(\d{1,2}|\u96f6|\u4e00|\u4e8c|\u4e24|\u4e09|\u56db|\u4e94|\u516d|\u4e03|\u516b|\u4e5d|\u5341|\u5341\u4e00|\u5341\u4e8c)\u70b9(?:(\d{1,2})\u5206?)?/u,
  );
  if (chineseTimeMatch) {
    const prefix = chineseTimeMatch[1] ?? "";
    const hoursValue = parseChineseNumber(chineseTimeMatch[2]);
    const minutes = Number(chineseTimeMatch[3] ?? "0");
    if (hoursValue === undefined || minutes > 59) {
      return undefined;
    }

    const hours = normalizeHourWithPrefix(prefix, hoursValue);
    if (hours === undefined) {
      return undefined;
    }

    return formatClock(hours, minutes);
  }

  if (/\u4eca\u665a|\u4eca\u5929\u665a\u4e0a|\u665a\u4e0a/u.test(rawText)) {
    return "19:00";
  }

  if (/\u4eca\u5929\u4e0b\u5348|\u4e0b\u5348/u.test(rawText)) {
    return "14:00";
  }

  if (/\u4e2d\u5348/u.test(rawText)) {
    return "12:00";
  }

  if (/\u65e9\u4e0a|\u4e0a\u5348/u.test(rawText)) {
    return "09:00";
  }

  return undefined;
}

function inferDurationFromRawText(rawText: string, startTime?: string): number | undefined {
  const rangeDurationMatch = rawText.match(/(\d{1,2})\s*(?:到|-|~)\s*(\d{1,2})\s*(?:个?\s*小时|hours?|hour)/iu);
  if (rangeDurationMatch) {
    const lower = Number(rangeDurationMatch[1]);
    const upper = Number(rangeDurationMatch[2]);
    if (Number.isFinite(lower) && Number.isFinite(upper)) {
      return Math.max(1, Math.min(8, Math.round((lower + upper) / 2)));
    }
  }

  const directDurationMatch = rawText.match(/(\d+(?:\.\d+)?)\s*(?:\u4e2a?\u5c0f\u65f6|hours?|hour)/iu);
  if (directDurationMatch) {
    const parsed = Number(directDurationMatch[1]);
    if (Number.isFinite(parsed)) {
      return Math.max(1, Math.min(8, Math.round(parsed)));
    }
  }

  const chineseDurationMatch = rawText.match(/(\u4e24|\u4e00|\u4e8c|\u4e09|\u56db|\u4e94|\u516d|\u4e03|\u516b)\u4e2a?\u5c0f\u65f6/u);
  if (chineseDurationMatch) {
    const parsed = parseChineseNumber(chineseDurationMatch[1]);
    if (parsed !== undefined) {
      return Math.max(1, Math.min(8, parsed));
    }
  }

  const fuzzyChineseDurationMatch = rawText.match(/(两|二|三|四|五|六|七|八)\s*三?个?\s*小时/u);
  if (fuzzyChineseDurationMatch) {
    const parsed = parseChineseNumber(fuzzyChineseDurationMatch[1]);
    if (parsed !== undefined) {
      return Math.max(1, Math.min(8, parsed + 1));
    }
  }

  const colonRangeMatch = rawText.match(/\b(\d{1,2}):(\d{2})\s*(?:\u5230|-|~|to)\s*(\d{1,2}):(\d{2})\b/iu);
  if (colonRangeMatch) {
    const startMinutes = Number(colonRangeMatch[1]) * 60 + Number(colonRangeMatch[2]);
    let endMinutes = Number(colonRangeMatch[3]) * 60 + Number(colonRangeMatch[4]);
    if (endMinutes <= startMinutes) {
      endMinutes += 12 * 60;
    }

    const diffHours = Math.round((endMinutes - startMinutes) / 60);
    if (diffHours >= 1 && diffHours <= 8) {
      return diffHours;
    }
  }

  const prefixPattern = "(\\u65e9\\u4e0a|\\u4e0a\\u5348|\\u4e2d\\u5348|\\u4e0b\\u5348|\\u665a\\u4e0a|\\u4eca\\u665a|\\u508d\\u665a)?";
  const hourPattern = "(\\d{1,2}|\\u96f6|\\u4e00|\\u4e8c|\\u4e24|\\u4e09|\\u56db|\\u4e94|\\u516d|\\u4e03|\\u516b|\\u4e5d|\\u5341|\\u5341\\u4e00|\\u5341\\u4e8c)";
  const rangePattern = new RegExp(
    `${prefixPattern}\s*${hourPattern}\u70b9(?:(\d{1,2})\u5206?)?\s*(?:\u5230|-|~|to)\s*${prefixPattern}\s*${hourPattern}\u70b9(?:(\d{1,2})\u5206?)?`,
    "iu",
  );
  const rangeMatch = rawText.match(rangePattern);
  if (rangeMatch) {
    const startPrefix = rangeMatch[1] ?? "";
    const startHour = parseChineseNumber(rangeMatch[2]);
    const startMinute = toMinuteValue(rangeMatch[3]);
    const endPrefix = rangeMatch[4] ?? startPrefix;
    const endHour = parseChineseNumber(rangeMatch[5]);
    const endMinute = toMinuteValue(rangeMatch[6]);
    if (startHour !== undefined && endHour !== undefined) {
      const normalizedStart = normalizeHourWithPrefix(startPrefix, startHour);
      const normalizedEnd = normalizeHourWithPrefix(endPrefix, endHour);
      if (normalizedStart !== undefined && normalizedEnd !== undefined) {
        const startMinutes = normalizedStart * 60 + startMinute;
        let endMinutes = normalizedEnd * 60 + endMinute;
        if (endMinutes <= startMinutes) {
          endMinutes += 12 * 60;
        }

        const diffHours = Math.round((endMinutes - startMinutes) / 60);
        if (diffHours >= 1 && diffHours <= 8) {
          return diffHours;
        }
      }
    }
  }

  if (startTime) {
    const untilPattern = new RegExp(
      `(?:\u73a9\u5230|\u5230)\s*${prefixPattern}\s*${hourPattern}\u70b9(?:(\d{1,2})\u5206?)?`,
      "iu",
    );
    const untilMatch = rawText.match(untilPattern);
    if (untilMatch) {
      const endPrefix = untilMatch[1] ?? "";
      const endHour = parseChineseNumber(untilMatch[2]);
      const endMinute = toMinuteValue(untilMatch[3]);
      const startMinutes = parseClock(startTime);
      if (endHour !== undefined) {
        const normalizedEnd = normalizeHourWithPrefix(endPrefix, endHour);
        if (normalizedEnd !== undefined) {
          let endMinutes = normalizedEnd * 60 + endMinute;
          if (endMinutes <= startMinutes) {
            endMinutes += 12 * 60;
          }

          const diffHours = Math.round((endMinutes - startMinutes) / 60);
          if (diffHours >= 1 && diffHours <= 8) {
            return diffHours;
          }
        }
      }
    }
  }

  return undefined;
}

function hasExplicitTimeWindow(rawText: string): boolean {
  if (/\b\d{1,2}:\d{2}\s*(?:到|-|~|to)\s*\d{1,2}:\d{2}\b/iu.test(rawText)) {
    return true;
  }

  const prefixPattern = "(\\u65e9\\u4e0a|\\u4e0a\\u5348|\\u4e2d\\u5348|\\u4e0b\\u5348|\\u665a\\u4e0a|\\u4eca\\u665a|\\u508d\\u665a)?";
  const hourPattern = "(\\d{1,2}|\\u96f6|\\u4e00|\\u4e8c|\\u4e24|\\u4e09|\\u56db|\\u4e94|\\u516d|\\u4e03|\\u516b|\\u4e5d|\\u5341|\\u5341\\u4e00|\\u5341\\u4e8c)";
  const rangePattern = new RegExp(
    `${prefixPattern}\\s*${hourPattern}\\u70b9(?:(\\d{1,2})\\u5206?)?\\s*(?:\\u5230|-|~|to)\\s*${prefixPattern}\\s*${hourPattern}\\u70b9(?:(\\d{1,2})\\u5206?)?`,
    "iu",
  );
  return rangePattern.test(rawText);
}

function detectApproximateDuration(rawText: string): boolean {
  if (!/(大约|约|左右|差不多)/u.test(rawText)) {
    return false;
  }

  return /(大约|约|左右|差不多).{0,8}(\d+(?:\.\d+)?\s*(?:个?\s*小时|hours?|hour)|[两一二三四五六七八]\s*个?\s*小时)|(\d+(?:\.\d+)?\s*(?:个?\s*小时|hours?|hour)|[两一二三四五六七八]\s*个?\s*小时).{0,8}(左右|差不多)/iu.test(rawText);
}

function resolveDurationConstraint(
  rawText: string,
  durationHours: number | undefined,
): { durationConstraintMode: "strict" | "approximate"; durationToleranceHours: number } {
  if (durationHours === undefined) {
    return {
      durationConstraintMode: "strict",
      durationToleranceHours: 0,
    };
  }

  if (hasExplicitTimeWindow(rawText)) {
    return {
      durationConstraintMode: "strict",
      durationToleranceHours: 0,
    };
  }

  if (detectApproximateDuration(rawText)) {
    return {
      durationConstraintMode: "approximate",
      durationToleranceHours: 1,
    };
  }

  return {
    durationConstraintMode: "strict",
    durationToleranceHours: 0,
  };
}

function normalizePreferredStartTimeValue(rawText: string, extractedValue?: string): string | undefined {
  const normalizedFromRawText = normalizeClockFromRawText(rawText);
  const trimmedExtractedValue = extractedValue?.trim();

  if (!trimmedExtractedValue) {
    return normalizedFromRawText;
  }

  if (isNormalizedClock(trimmedExtractedValue)) {
    return trimmedExtractedValue;
  }

  const normalizedFromExtractedValue = normalizeClockFromRawText(trimmedExtractedValue);
  if (normalizedFromExtractedValue) {
    return normalizedFromExtractedValue;
  }

  return normalizedFromRawText ?? trimmedExtractedValue;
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

function hasExplicitGroupSizeSignalStable(rawText: string): boolean {
  return hasExplicitGroupSizeSignal(rawText)
    || extractExplicitHeadcountStable(rawText) !== undefined
    || /我们两个|就我们两个|两个人/u.test(rawText);
}

function computeCandidateMissingFields(rawText: string, extracted: ParsedIntentModel): ClarificationField[] {
  const missingFields = new Set<ClarificationField>();
  const hasUsableLocationText = Boolean(extracted.locationText?.trim()) && !isPlaceholderLocationText(extracted.locationText);
  const hasExplicitGroupMode = hasExplicitGroupModeSignal(rawText);
  const hasExplicitGroupSize = hasExplicitGroupSizeSignalStable(rawText);

  for (const field of dedupeClarificationFields(extracted.clarificationMissingFields)) {
    if (field === "outing_mode" && extracted.outingMode && extracted.groupType && extracted.outingMode === extracted.groupType) {
      if (hasExplicitGroupMode) {
        continue;
      }
    }

    if (field === "group_size" && extracted.adults + extracted.children > 0 && hasExplicitGroupSize) {
      continue;
    }

    if (field === "children_ages" && (extracted.children === 0 || extracted.childAges.length > 0)) {
      continue;
    }

    if (field === "start_time" && extracted.preferredStartTime) {
      continue;
    }

    if (field === "duration" && extracted.durationHours !== undefined) {
      continue;
    }

    if (field === "location" && hasUsableLocationText) {
      continue;
    }

    missingFields.add(field);
  }

  if (!hasUsableLocationText || nearbyPattern.test(rawText) || missingFields.has("location")) {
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

  if (!hasExplicitGroupMode) {
    missingFields.add("outing_mode");
  }

  if (extracted.adults + extracted.children <= 0 || (!hasExplicitGroupSize && !hasExplicitGroupMode)) {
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

const cityHintPatterns: Array<{ aliases: string[]; pattern: RegExp }> = [
  { aliases: ["上海", "shanghai"], pattern: /\bshanghai\b|上海/iu },
  { aliases: ["北京", "beijing"], pattern: /\bbeijing\b|北京/iu },
  { aliases: ["杭州", "hangzhou"], pattern: /\bhangzhou\b|杭州/iu },
  { aliases: ["阜新", "fuxin"], pattern: /\bfuxin\b|阜新/iu },
  { aliases: ["广州", "guangzhou"], pattern: /\bguangzhou\b|广州/iu },
  { aliases: ["深圳", "shenzhen"], pattern: /\bshenzhen\b|深圳/iu },
  { aliases: ["南京", "nanjing"], pattern: /\bnanjing\b|南京/iu },
  { aliases: ["苏州", "suzhou"], pattern: /\bsuzhou\b|苏州/iu },
  { aliases: ["成都", "chengdu"], pattern: /\bchengdu\b|成都/iu },
  { aliases: ["武汉", "wuhan"], pattern: /\bwuhan\b|武汉/iu },
  { aliases: ["天津", "tianjin"], pattern: /\btianjin\b|天津/iu },
  { aliases: ["重庆", "chongqing"], pattern: /\bchongqing\b|重庆/iu },
];

function extractExplicitCityHints(text: string | undefined): string[][] {
  if (!text) {
    return [];
  }

  return cityHintPatterns.filter(({ pattern }) => pattern.test(text)).map(({ aliases }) => aliases);
}

function resolvedLocationConflictsWithText(locationText: string | undefined, location: ResolvedLocation | undefined): boolean {
  if (!locationText || !location) {
    return false;
  }

  const hints = extractExplicitCityHints(locationText);
  if (hints.length === 0) {
    return false;
  }

  const resolvedText = `${location.displayName} ${location.city ?? ""} ${location.district ?? ""} ${location.province ?? ""}`;
  const normalizedResolvedText = resolvedText.toLowerCase();
  return hints.some((aliases) => !aliases.some((alias) => normalizedResolvedText.includes(alias.toLowerCase())));
}

function isMobilityNeedExplicitlyRequested(rawText: string, need: ParsedIntentModel["mobilityNeeds"][number]): boolean {
  switch (need) {
    case "stroller-friendly":
      return /婴儿车|推车|童车|stroller|pram|buggy/iu.test(rawText);
    case "elder-friendly":
      return /老人|长辈|elder|senior/iu.test(rawText);
    case "accessible":
      return /无障碍|轮椅|accessible|wheelchair/iu.test(rawText);
  }
}

function normalizeMobilityNeeds(rawText: string, mobilityNeeds: ParsedIntentModel["mobilityNeeds"]): ParsedIntentModel["mobilityNeeds"] {
  return mobilityNeeds.filter((need) => need !== "stroller-friendly" || isMobilityNeedExplicitlyRequested(rawText, need));
}

async function resolveLocationField(locationText: string | undefined): Promise<ResolvedLocation | undefined> {
  const normalizedLocationText = normalizeLocationCandidate(locationText);
  if (
    !normalizedLocationText
    || isPlaceholderLocationText(normalizedLocationText)
    || isPotentiallyAmbiguousShortLocation(normalizedLocationText)
  ) {
    return undefined;
  }

  for (const candidate of buildLocationResolutionCandidates(normalizedLocationText)) {
    const location = await getOutingProvider().resolveLocation({ queryText: candidate }).catch(() => undefined);
    if (location && location.confidence >= 0.6) {
      return location;
    }
  }

  return undefined;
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
  const rawLocationText = extractLocationTextFromRawText(rawText);
  const fallbackLocationText = extracted.locationText ? rawLocationText : (
    isLikelyConcreteLocationText(rawLocationText) ? rawLocationText : undefined
  );
  const normalizedLocationText = normalizeLocationCandidate(extracted.locationText ?? fallbackLocationText);
  const normalizedRawLocationText = isLikelyConcreteLocationText(rawLocationText)
    ? normalizeLocationCandidate(rawLocationText)
    : undefined;
  const groundedLocationText = normalizedLocationText && isLocationTextGroundedInRawText(rawText, normalizedLocationText)
    ? normalizedLocationText
    : normalizedRawLocationText && isLocationTextGroundedInRawText(rawText, normalizedRawLocationText)
      ? normalizedRawLocationText
      : undefined;

  let locationText = groundedLocationText;
  let location = groundedLocationText ? await resolveLocationField(groundedLocationText) : undefined;
  const hasExplicitLocationConflict = Boolean(location && resolvedLocationConflictsWithText(locationText, location));
  if (hasExplicitLocationConflict) {
    location = undefined;
    missingFields.add("location");
  }
  if (location) {
    missingFields.delete("location");
    addResolutionSource(resolutionSources, "location", groundedLocationText ? "provider" : "conversation");
  } else if (!groundedLocationText && context.authorizedDeviceLocation) {
    location = context.authorizedDeviceLocation;
    locationText = locationText ?? context.authorizedDeviceLocation.queryText;
    missingFields.delete("location");
    addResolutionSource(resolutionSources, "location", "conversation");
  } else if (normalizedLocationText && !groundedLocationText) {
    missingFields.add("location");
  }

  let preferredStartTime = normalizePreferredStartTimeValue(rawText, extracted.preferredStartTime);
  if (preferredStartTime) {
    missingFields.delete("start_time");
    addResolutionSource(
      resolutionSources,
      "start_time",
      isNormalizedClock(extracted.preferredStartTime?.trim())
        ? "llm"
        : "raw_text",
    );
  }

  let durationHours = extracted.durationHours ?? inferDurationFromRawText(rawText, preferredStartTime);
  if (durationHours !== undefined) {
    missingFields.delete("duration");
    addResolutionSource(
      resolutionSources,
      "duration",
      extracted.durationHours !== undefined ? "llm" : "raw_text",
    );
  }
  const { durationConstraintMode, durationToleranceHours } = resolveDurationConstraint(rawText, durationHours);

  let budgetLevel = extracted.budgetLevel;
  let weatherPreference = extracted.weatherPreference;
  let mobilityNeeds = normalizeMobilityNeeds(rawText, extracted.mobilityNeeds);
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
  mobilityNeeds = normalizeMobilityNeeds(rawText, mobilityNeeds);

  let outingMode = extracted.outingMode;
  let groupType = extracted.groupType;
  if (missingFields.has("outing_mode")) {
    const fallbackMode = inferModeFromHistory(extracted, context.history);
    if (fallbackMode && hasExplicitGroupModeSignal(rawText)) {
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
    if (fallbackGroup && hasExplicitGroupSizeSignalStable(rawText)) {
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
    if (field === "location" || field === "outing_mode" || field === "start_time" || field === "duration") {
      return true;
    }
    if (field === "children_ages") {
      return children > 0;
    }
    if (field === "group_size") {
      return true;
    }
    return false;
  });
  const shouldReuseOriginalQuestion =
    unresolvedFields.length > 0
    && extracted.clarificationMissingFields.length > 0
    && unresolvedFields.length === dedupeClarificationFields(extracted.clarificationMissingFields).length
    && unresolvedFields.every((field) => extracted.clarificationMissingFields.includes(field));

  if (locationText && !location && unresolvedFields.includes("location") && !isPlaceholderLocationText(locationText)) {
    return {
      locationText,
      location: undefined,
      preferredStartTime,
      durationHours,
      durationConstraintMode,
      durationToleranceHours,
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
    durationConstraintMode,
    durationToleranceHours,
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
  let extracted: ParsedIntentModel;
  let response: Awaited<ReturnType<typeof callLlm>> | undefined;

  try {
    response = await callLlm({
      system: parseIntentSystemPrompt,
      messages: [
        {
          role: "user",
          content: rawText.trim(),
        },
      ],
      maxTokens: 1000,
    });
  } catch (error) {
    logEvent({
      component: "parse-intent",
      eventType: "llm.unavailable_fallback",
      payload: {
        rawText,
        errorMessage: error instanceof Error ? error.message : "LLM request failed before intent extraction.",
      },
    });
    extracted = buildRuleBasedIntentModel(rawText);
    const resolved = await resolveMissingFields(rawText, extracted, options);
    const detectedPreferences = detectStructuredPreferences(rawText);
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
        durationConstraintMode: resolved.durationConstraintMode,
        durationToleranceHours: resolved.durationToleranceHours,
        maxDistanceKm: extracted.maxDistanceKm,
        budgetLevel: resolved.budgetLevel,
        weatherPreference: resolved.weatherPreference,
        celebrationType: extracted.celebrationType,
        mobilityNeeds: resolved.mobilityNeeds,
        mealCategories: mergeEnumList(extracted.mealCategories, detectedPreferences.mealCategories),
        activityCategories: mergeEnumList(extracted.activityCategories, detectedPreferences.activityCategories),
        planStructurePreference:
          extracted.planStructurePreference === "either"
            ? detectedPreferences.planStructurePreference
            : extracted.planStructurePreference,
        hardConstraints: dedupeStringList([...extracted.hardConstraints, ...detectedPreferences.hardConstraints]),
        softPreferences: dedupeStringList([...extracted.softPreferences, ...detectedPreferences.softPreferences]),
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
      extracted = buildRuleBasedIntentModel(rawText);
    }
  }

  extracted = applyRawLocationFallback(rawText, extracted);
  const resolved = await resolveMissingFields(rawText, extracted, options);
  const detectedPreferences = detectStructuredPreferences(rawText);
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
      durationConstraintMode: resolved.durationConstraintMode,
      durationToleranceHours: resolved.durationToleranceHours,
      maxDistanceKm: extracted.maxDistanceKm,
      budgetLevel: resolved.budgetLevel,
      weatherPreference: resolved.weatherPreference,
      celebrationType: extracted.celebrationType,
      mobilityNeeds: resolved.mobilityNeeds,
      mealCategories: mergeEnumList(extracted.mealCategories, detectedPreferences.mealCategories),
      activityCategories: mergeEnumList(extracted.activityCategories, detectedPreferences.activityCategories),
      planStructurePreference:
        extracted.planStructurePreference === "either"
          ? detectedPreferences.planStructurePreference
          : extracted.planStructurePreference,
      hardConstraints: dedupeStringList([...extracted.hardConstraints, ...detectedPreferences.hardConstraints]),
      softPreferences: dedupeStringList([...extracted.softPreferences, ...detectedPreferences.softPreferences]),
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
