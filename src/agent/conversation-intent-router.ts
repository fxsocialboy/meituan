import { type ParsedIntent } from "../domain/intent.js";

export type RoutedConversationIntent =
  | { kind: "new_request" }
  | { kind: "plan_revision"; mergedRequest: string; revisionSummary: string };

type InheritedFieldKey = "location" | "group" | "start_time" | "duration" | "preferences";
type ExplicitFieldSignals = Record<InheritedFieldKey, boolean>;

const explicitRestartPattern =
  /(重新来一个|重新来一版|重新规划|重新开始|重新来过|新开一个|new plan|start over|from scratch)/iu;

const explicitRevisionPattern =
  /(我改主意了|改主意|修改计划|调整一下|换个地方|换地方|换去|地点改成|位置改成|改到|不要这个|不想去这个|现在想去|预算改成|时间改成|人数改成|改成\d+\s*个?人|改成[一二两三四五六七八九十]+\s*个?人|改成下午|改成晚上|改成中午|改成明天|改成今天|晚一点出发|早点出发|晚点出发|提前一点|延后一点|还是改成|那就改成|换成)/iu;

const sameAsBeforePattern = /(和之前一样|和刚才一样|和上一个一样|其他不变|其余不变|剩下不变|时间人数不变|时间地点人数不变)/iu;

const weakRevisionPreferencePattern =
  /(改成室内|改成室外|预算低一点|预算高一点|清淡一点|热闹一点|安静一点|近一点|别太远|换个吃饭的地方|换个餐厅|换个活动|去ktv|看电影|吃烧烤|吃火锅|散步|逛街|想吃烧烤|想吃火锅|想去ktv|想看电影)/iu;

const genericFreshRequestPattern =
  /(今天|今晚|明天|周末|下午|晚上|想|要)?[^。\n]{0,24}(出去玩|出游|出去逛逛|安排一下|想玩一玩|想出去玩)/iu;

function normalizeText(input: string): string {
  return input.trim();
}

function hasLocationAnchor(text: string): boolean {
  return /(附近|周边|商圈|广场|大学|校区|中学|公园|万达|路|街|站|商场|中心|天地|外滩|西湖|解放广场|南京东路|海淀|静安寺|虹桥)/u
    .test(text);
}

function detectExplicitLocationText(input: string): string | undefined {
  const structuredMatch = input.match(/(?:^|\n)(?:location|地点|位置)\s*[:：]\s*(.+)$/imu);
  if (structuredMatch?.[1]) {
    return structuredMatch[1].trim();
  }

  const aroundMatch = input.match(/(?:去|到|在|改去|换去|地点改成|位置改成|现在想去)\s*([^，。；;\n]{2,80}?(?:附近|周边|商圈附近))/u);
  if (aroundMatch?.[1]) {
    return aroundMatch[1].trim();
  }

  const anchorMatch = input.match(/(?:去|到|在|改去|换去|地点改成|位置改成|现在想去)\s*([^，。；;\n]{2,40})/u);
  if (anchorMatch?.[1]) {
    const candidate = anchorMatch[1].trim();
    if (hasLocationAnchor(candidate)) {
      return candidate;
    }
  }

  const nearMatch = input.match(/\b(?:near|around|close to)\s+([a-z0-9 ,.'-]{2,80})/iu);
  if (nearMatch?.[1]) {
    return nearMatch[1].trim().replace(/[,.]+$/u, "");
  }

  return undefined;
}

function hasGroupSignal(input: string): boolean {
  return /((?:\d+|[一二两三四五六七八九十])\s*(?:个人|人)|自己一个人|我自己|老婆|老公|孩子|朋友|同学|情侣|女朋友|男朋友|一家|亲子|family|friends?|couple|kids?|children|wife|husband|girlfriend|boyfriend|solo|alone)/iu
    .test(input);
}

function hasStartTimeSignal(input: string): boolean {
  return /(今天|明天|今晚|今夜|下午|晚上|中午|早上|上午|\d{1,2}\s*点|\d{1,2}:\d{2}|开始|出发|from\s+\d|at\s+\d|\btonight\b|\btomorrow\b)/iu
    .test(input);
}

function hasDurationSignal(input: string): boolean {
  return /(小时|个小时|玩到|到晚上|到下午|到\d{1,2}点|4到5小时|5到6小时|for\s+\d+\s*hours?|until\s+\d|\b\d+\s*hours?\b)/iu
    .test(input);
}

function hasPreferenceSignal(input: string): boolean {
  return /(预算|室内|室外|先玩再吃|先吃再玩|散步|逛街|烧烤|火锅|咖啡|夜宵|清淡|热闹|安静|看展|电影|ktv|shopping|walk|bbq|hotpot|coffee|dessert|movie|museum|indoor|outdoor|budget)/iu
    .test(input);
}

function detectExplicitFieldSignals(input: string): ExplicitFieldSignals {
  return {
    location: Boolean(detectExplicitLocationText(input)),
    group: hasGroupSignal(input),
    start_time: hasStartTimeSignal(input),
    duration: hasDurationSignal(input),
    preferences: hasPreferenceSignal(input),
  };
}

function hasOutdoorPreferenceRevisionSignal(input: string): boolean {
  return /(户外|户外活动|想选户外|想要户外|改成户外)/u.test(input)
    || /\b(outdoor)\b/iu.test(input);
}

function countRequestSignals(input: string): number {
  return Object.values(detectExplicitFieldSignals(input)).filter(Boolean).length;
}

function looksLikeFreshFullRequest(input: string): boolean {
  const signals = detectExplicitFieldSignals(input);
  const majorFieldCount = Object.values(signals).filter(Boolean).length;
  return majorFieldCount >= 3 && !sameAsBeforePattern.test(input) && !explicitRevisionPattern.test(input);
}

function isRevisionInput(input: string): boolean {
  if (explicitRevisionPattern.test(input) || sameAsBeforePattern.test(input)) {
    return true;
  }

  if (looksLikeFreshFullRequest(input)) {
    return false;
  }

  if (genericFreshRequestPattern.test(input) && !weakRevisionPreferencePattern.test(input)) {
    return false;
  }

  return weakRevisionPreferencePattern.test(input) || hasOutdoorPreferenceRevisionSignal(input);
}

function shouldStartNewRequest(input: string): boolean {
  return explicitRestartPattern.test(input);
}

function formatGroupSummary(intent: ParsedIntent): string | undefined {
  const labelMap: Record<ParsedIntent["groupProfile"]["groupType"], string> = {
    family: "和家人一起",
    friends: "和朋友一起",
    couple: "和对象一起",
    mixed_group: "多人同行",
  };

  const parts: string[] = [labelMap[intent.groupProfile.groupType]];
  const totalPeople = intent.groupProfile.adults + intent.groupProfile.children;

  if (totalPeople > 0) {
    parts.push(`${totalPeople}个人`);
  }
  if (intent.groupProfile.children > 0) {
    parts.push(`${intent.groupProfile.children}个孩子`);
  }
  if (intent.groupProfile.childAges.length > 0) {
    parts.push(`孩子${intent.groupProfile.childAges.join("、")}岁`);
  }
  if (intent.groupProfile.socialNotes.length > 0) {
    parts.push(intent.groupProfile.socialNotes.join("；"));
  }

  return parts.filter(Boolean).join("，");
}

function formatLocationSummary(intent: ParsedIntent): string | undefined {
  return intent.request.locationText ?? intent.request.location?.queryText ?? intent.request.location?.displayName;
}

function formatStartTimeSummary(intent: ParsedIntent): string | undefined {
  return intent.request.preferredStartTime ? `${intent.request.preferredStartTime}开始` : undefined;
}

function formatDurationSummary(intent: ParsedIntent): string | undefined {
  return intent.request.durationHours !== undefined ? `${intent.request.durationHours}小时` : undefined;
}

function mapMealCategoryToText(category: string): string | undefined {
  const mapping: Record<string, string> = {
    bbq: "吃烧烤",
    hotpot: "吃火锅",
    coffee: "喝咖啡",
    tea: "喝茶",
    dessert: "吃甜品",
    snack: "吃小吃",
    night_market: "逛夜市",
    western: "吃西餐",
    chinese: "吃中餐",
    japanese: "吃日料",
    korean: "吃韩餐",
    vegetarian: "吃素食",
    seafood: "吃海鲜",
    buffet: "吃自助",
    drink: "喝饮品",
  };

  return mapping[category];
}

function mapActivityCategoryToText(category: string): string | undefined {
  const mapping: Record<string, string> = {
    walk: "散步",
    citywalk: "citywalk",
    shopping: "逛街",
    mall: "逛商场",
    park: "去公园",
    playground: "去游乐场",
    museum: "看博物馆",
    exhibition: "看展",
    movie: "看电影",
    sports: "做运动",
    indoor_play: "室内玩乐",
    outdoor_sightseeing: "户外逛景点",
    arcade: "去游戏厅",
    performance: "看演出",
    tea_house: "去茶馆",
  };

  return mapping[category];
}

function formatPreferenceSummary(intent: ParsedIntent): string | undefined {
  const parts: string[] = [];

  const budgetMap: Record<ParsedIntent["request"]["budgetLevel"], string> = {
    low: "预算偏低",
    medium: "预算中等",
    high: "预算偏高",
  };
  parts.push(budgetMap[intent.request.budgetLevel]);

  const weatherMap: Record<ParsedIntent["request"]["weatherPreference"], string> = {
    indoor: "偏室内",
    outdoor: "偏室外",
    flexible: "天气灵活",
  };
  parts.push(weatherMap[intent.request.weatherPreference]);

  const structureMap: Partial<Record<ParsedIntent["request"]["planStructurePreference"], string>> = {
    activity_then_meal: "先玩再吃",
    meal_then_activity: "先吃再玩",
    meal_only: "以吃饭为主",
    activity_only: "以活动为主",
  };
  const structure = structureMap[intent.request.planStructurePreference];
  if (structure) {
    parts.push(structure);
  }

  for (const category of intent.request.activityCategories) {
    const text = mapActivityCategoryToText(category);
    if (text) {
      parts.push(text);
    }
  }

  for (const category of intent.request.mealCategories) {
    const text = mapMealCategoryToText(category);
    if (text) {
      parts.push(text);
    }
  }

  parts.push(...intent.request.softPreferences);
  parts.push(...intent.request.hardConstraints);

  const uniqueParts = Array.from(new Set(parts.map((item) => item.trim()).filter(Boolean)));
  return uniqueParts.length > 0 ? uniqueParts.join("；") : undefined;
}

function buildInheritedFields(
  input: string,
  latestIntent: ParsedIntent,
): Partial<Record<InheritedFieldKey, string>> {
  const explicit = detectExplicitFieldSignals(input);
  const wantsSameEverything = sameAsBeforePattern.test(input);
  const inheritField = (field: InheritedFieldKey) => wantsSameEverything || !explicit[field];
  const inherited: Partial<Record<InheritedFieldKey, string>> = {};

  if (inheritField("location")) {
    const location = formatLocationSummary(latestIntent);
    if (location) {
      inherited.location = location;
    }
  }

  if (inheritField("group")) {
    const group = formatGroupSummary(latestIntent);
    if (group) {
      inherited.group = group;
    }
  }

  if (inheritField("start_time")) {
    const startTime = formatStartTimeSummary(latestIntent);
    if (startTime) {
      inherited.start_time = startTime;
    }
  }

  if (inheritField("duration")) {
    const duration = formatDurationSummary(latestIntent);
    if (duration) {
      inherited.duration = duration;
    }
  }

  if (inheritField("preferences")) {
    const preferences = formatPreferenceSummary(latestIntent);
    if (preferences) {
      inherited.preferences = preferences;
    }
  }

  return inherited;
}

function buildRevisionSummary(input: string): string {
  if (/(改成\d+\s*个?人|改成[一二两三四五六七八九十]+\s*个?人|几个人|个人|朋友|情侣|家人|孩子|同学)/iu.test(input)) {
    return "已调整同行人信息";
  }
  if (/(地点改成|位置改成|换个地方|换地方|换去|现在想去|改到)/iu.test(input)) {
    return "已按你的新地点调整方案";
  }
  if (/(预算|贵一点|便宜一点|吃好一点)/iu.test(input)) {
    return "已调整预算要求";
  }
  if (/(烧烤|火锅|咖啡|夜宵|清淡|口味|吃什么|餐厅|饭店)/iu.test(input)) {
    return "已调整用餐偏好";
  }
  if (/(散步|逛街|看展|电影|ktv|活动|玩什么)/iu.test(input)) {
    return "已调整活动偏好";
  }
  if (/(下午|晚上|中午|开始|出发|小时|玩到|晚一点|早点|提前|延后|明天|今天)/iu.test(input)) {
    return "已调整时间安排";
  }

  return "已根据你的新要求更新方案";
}

function buildMergedRevisionRequest(input: string, latestIntent: ParsedIntent): string {
  const normalizedInput = normalizeText(input);
  const lines: string[] = [`修改要求：${normalizedInput}`];
  const explicitLocation = detectExplicitLocationText(normalizedInput);

  if (explicitLocation) {
    lines.push(`location: ${explicitLocation}`);
  }

  const inherited = buildInheritedFields(normalizedInput, latestIntent);

  if (!explicitLocation && inherited.location) {
    lines.push(`location: ${inherited.location}`);
  }
  if (inherited.group) {
    lines.push(`group: ${inherited.group}`);
  }
  if (inherited.start_time) {
    lines.push(`start_time: ${inherited.start_time}`);
  }
  if (inherited.duration) {
    lines.push(`duration: ${inherited.duration}`);
  }
  if (inherited.preferences) {
    lines.push(`preferences: ${inherited.preferences}`);
  }

  return lines.join("\n");
}

export function routeConversationIntent(
  input: string,
  latestIntent?: ParsedIntent,
  latestPlanningInput?: string,
): RoutedConversationIntent {
  const normalizedInput = normalizeText(input);
  if (!normalizedInput || !latestIntent || !latestPlanningInput) {
    return { kind: "new_request" };
  }

  if (shouldStartNewRequest(normalizedInput)) {
    return { kind: "new_request" };
  }

  if (looksLikeFreshFullRequest(normalizedInput)) {
    return { kind: "new_request" };
  }

  if (isRevisionInput(normalizedInput)) {
    return {
      kind: "plan_revision",
      mergedRequest: buildMergedRevisionRequest(normalizedInput, latestIntent),
      revisionSummary: buildRevisionSummary(normalizedInput),
    };
  }

  return { kind: "new_request" };
}
