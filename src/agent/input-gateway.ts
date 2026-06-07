import { type ClarificationField, type ParsedIntent } from "../domain/intent.js";
import { parseIntent, type ParseIntentOptions } from "../tools/parse-intent.js";

export type PlanningInputResult =
  | {
      status: "ready";
      intent: ParsedIntent;
    }
  | {
      status: "needs_clarification";
      question: string;
      missingFields: ClarificationField[];
      originalUserInput: string;
      reason: "empty" | "missing_info" | "parse_failure" | "ambiguous_scope";
    }
  | {
      status: "out_of_scope";
      message: string;
      suggestions: string[];
    };

const outingPositivePatterns = [
  /周末|下午|晚上|半天|几个小时|出游|出去玩|遛娃|亲子|老婆|老公|孩子|朋友|约会|聚会|先玩再吃|先吃再玩|餐厅|吃饭|乐园|展览|citywalk|附近|周边|室内|室外/u,
  /\b(weekend|afternoon|evening|family|friends|kid|kids|couple|outing|nearby|indoor|outdoor|restaurant|eat|dinner|lunch|activity|activities|plan)\b/iu,
];

const outingNegativePatterns = [
  /写代码|改代码|调试|报错|bug|接口|api|数据库|前端|后端|算法|排序|时间复杂度|论文|简历|翻译|总结|股票|基金|面试|数学题/u,
  /\b(code|coding|program|debug|bug|api|database|frontend|backend|algorithm|sort|complexity|paper|resume|translate|stock|fund|interview|math)\b/iu,
];

const locationPatterns = [
  /附近|周边|离家|离我|上海|北京|杭州|深圳|广州|南京|苏州|成都|西安|天津|重庆|武汉|阜新|海州|西湖|外滩|静安寺|交通大学|交大|国贸|闵行|海淀|朝阳/u,
  /\bnearby|near me|close to me|around\b/iu,
  /\bnear\s+[a-z0-9 ,.'-]{3,80}\b/iu,
  /\b(?:in|at)\s+[a-z][a-z0-9 ,.'&/-]{3,80}\b/iu,
  /(?:广场|商圈|商场|大学|校区|中学|公园|景区|地铁站|火车站|路|街|mall|plaza|square|park|campus|university|station|road|street)\b/iu,
];

const groupPatterns = [
  /老婆|老公|孩子|朋友|同学|家人|闺蜜|情侣|女朋友|男朋友|我们|一家|亲子|2个男生2个女生|\d+\s*个人|\d+\s*大\d+\s*小/u,
  /\bwife|husband|kids?|children|friends?|family|couple|girlfriend|boyfriend|we are|group of \d+\b/iu,
];

const timePatterns = [
  /今天|明天|周末|下午|晚上|早上|中午|今晚|今夜|\d+\s*点|\d+\s*小时|半天|两三个小时|4到5小时|4-5小时/u,
  /\b(today|tomorrow|weekend|afternoon|evening|morning|noon|tonight|\d+\s*(hours?|pm|am))\b/iu,
];

const preferencePatterns = [
  /室内|室外|轻松|安静|热闹|先玩再吃|先吃再玩|别太远|预算|减肥|亲子|拍照|逛展|吃饭|玩乐|清淡|烧烤|火锅|咖啡|夜宵|散步/u,
  /\b(indoor|outdoor|budget|quiet|lively|eat first|play first|not too far|family-friendly|bbq|hotpot|coffee|dessert)\b/iu,
];

function buildOutOfScopeMessage(): { message: string; suggestions: string[] } {
  return {
    message:
      "这是一个周末短时出游规划智能体，主要帮你安排几小时内的吃喝玩乐行程、推荐餐厅和活动，并推进预约或下单模拟。",
    suggestions: [
      "今天下午想和老婆孩子在西湖附近玩4到5小时，先玩再吃，室内一点，孩子5岁",
      "We have four friends and 5 free hours this afternoon near Jing'an Temple. Plan an indoor activity plus dinner.",
    ],
  };
}

function buildScopeClarification(originalUserInput: string): PlanningInputResult {
  return {
    status: "needs_clarification",
    reason: "ambiguous_scope",
    originalUserInput,
    question: "把出游需求再说完整一点：和谁去、想在哪附近、什么时候出发、玩多久，以及偏好室内/室外或先玩先吃。",
    missingFields: ["outing_mode", "location", "start_time", "duration", "preferences"],
  };
}

function matchesAny(patterns: RegExp[], input: string): boolean {
  return patterns.some((pattern) => pattern.test(input));
}

function classifyScope(input: string): "in_scope" | "ambiguous" | "out_of_scope" {
  const hasPositive = matchesAny(outingPositivePatterns, input);
  const hasNegative = matchesAny(outingNegativePatterns, input);
  const structureScore = [
    matchesAny(locationPatterns, input),
    matchesAny(groupPatterns, input),
    matchesAny(timePatterns, input),
    matchesAny(preferencePatterns, input),
  ].filter(Boolean).length;

  if (hasPositive) {
    return "in_scope";
  }

  if (hasNegative) {
    return "out_of_scope";
  }

  if (structureScore >= 2) {
    return "in_scope";
  }

  return "ambiguous";
}

function dedupeFields(fields: ClarificationField[]): ClarificationField[] {
  return Array.from(new Set(fields));
}

function inferFallbackMissingFields(input: string): ClarificationField[] {
  const missingFields: ClarificationField[] = [];
  const hasDurationSignal = /小时|hours?|hour|半天|两三个小时|(?:\d+|[一二两三四五六七八九十])\s*点到(?:\d+|[一二两三四五六七八九十])\s*点|\d{1,2}:\d{2}\s*(?:到|-|~|to)\s*\d{1,2}:\d{2}/iu.test(input);

  if (!matchesAny(groupPatterns, input)) {
    missingFields.push("outing_mode", "group_size");
  }

  if (!matchesAny(locationPatterns, input)) {
    missingFields.push("location");
  }

  if (!matchesAny(timePatterns, input)) {
    missingFields.push("start_time", "duration");
  } else if (!hasDurationSignal) {
    missingFields.push("duration");
  }

  if (!matchesAny(preferencePatterns, input)) {
    missingFields.push("preferences");
  }

  return dedupeFields(missingFields);
}

function buildFallbackClarificationQuestion(missingFields: ClarificationField[]): string {
  const normalizedMissingFields = dedupeFields(missingFields);
  const onlyMissing = (field: ClarificationField) => normalizedMissingFields.length === 1 && normalizedMissingFields[0] === field;

  if (onlyMissing("location")) {
    return "想在哪个地点附近安排？比如阜新市解放广场、上海南京东路，或者 Hangzhou West Lake。";
  }

  if (onlyMissing("outing_mode")) {
    return "这次同行人类型是什么？比如朋友、情侣、家庭、亲子或同事。";
  }

  if (onlyMissing("group_size")) {
    return "这次大概几个人同行？直接说 2 个人、4 个人，或我自己一个人都可以。";
  }

  if (onlyMissing("start_time")) {
    return "你打算几点开始？比如下午两点、今晚七点，或 today 7pm。";
  }

  if (onlyMissing("duration")) {
    return "这次准备玩多久？比如 2 小时、4 到 5 小时，或玩到晚上八点。";
  }

  if (onlyMissing("preferences")) {
    return "还有什么偏好吗？比如室内一点、先玩再吃、想吃烧烤、预算偏低。";
  }

  if (missingFields.includes("location") && missingFields.includes("group_size")) {
    return "我先能继续，但还缺关键信息：你想在哪附近出发，以及这次是谁一起去、几个人？";
  }

  if (missingFields.includes("location")) {
    return "我先需要一个地点锚点：你想在哪附近出发，或者离家/离某个商圈别太远？";
  }

    if (missingFields.includes("outing_mode") && !missingFields.includes("group_size")) {
      return "这次更像朋友一起、情侣约会，还是家人出游？告诉我一种同行场景，我就能按这个方向继续规划。";
    }

  if (missingFields.includes("group_size") || missingFields.includes("outing_mode")) {
    return "这次是谁一起去、几个人？是家庭、朋友、情侣，还是混合同行？";
  }

  if (missingFields.includes("start_time") || missingFields.includes("duration")) {
    return "你大概几点开始，准备玩多久？";
  }

  return "把需求再补一句：和谁去、在哪附近、几点开始、玩多久，以及想偏室内还是室外。";
}

function buildParseFailureClarification(input: string): PlanningInputResult {
  const missingFields = inferFallbackMissingFields(input);
  return {
    status: "needs_clarification",
    reason: "parse_failure",
    originalUserInput: input,
    question: missingFields.length > 0
      ? buildFallbackClarificationQuestion(missingFields)
      : "我已经识别到这是一条出游规划需求，但这一轮结构化解析还不够稳定。你可以只补一句更明确的时间表达，比如“晚上7点开始，玩2小时”，我会继续往下规划。",
    missingFields,
  };
}

function inferMissingFieldsFromReadyIntent(intent: ParsedIntent): ClarificationField[] {
  const missingFields: ClarificationField[] = [];

  if (!intent.request.location && !intent.request.locationText) {
    missingFields.push("location");
  }

  if (!intent.request.preferredStartTime) {
    missingFields.push("start_time");
  }

  if (intent.request.durationHours === undefined) {
    missingFields.push("duration");
  }

  if (!intent.outingMode || intent.outingMode !== intent.groupProfile.groupType) {
    missingFields.push("outing_mode");
  }

  if (intent.groupProfile.adults + intent.groupProfile.children <= 0) {
    missingFields.push("group_size");
  }

  if (intent.groupProfile.children > 0 && intent.groupProfile.childAges.length === 0) {
    missingFields.push("children_ages");
  }

  return dedupeFields(missingFields);
}

export async function analyzePlanningInput(
  rawText: string,
  options: ParseIntentOptions = {},
): Promise<PlanningInputResult> {
  const trimmed = rawText.trim();

  if (!trimmed) {
    return {
      status: "needs_clarification",
      reason: "empty",
      originalUserInput: "",
      question: "直接告诉我你的出游需求就行，比如和谁去、在哪附近、什么时候、玩几小时、想吃什么或玩什么。",
      missingFields: ["outing_mode", "location", "start_time", "duration", "preferences"],
    };
  }

  const scope = classifyScope(trimmed);
  if (scope === "out_of_scope") {
    return {
      status: "out_of_scope",
      ...buildOutOfScopeMessage(),
    };
  }

  if (scope === "ambiguous") {
    return buildScopeClarification(trimmed);
  }

  try {
    const intent = await parseIntent(trimmed, options);
    if (intent.needsReview && intent.clarification) {
      return {
        status: "needs_clarification",
        reason: "missing_info",
        originalUserInput: intent.request.rawText,
        question: intent.clarification.question,
        missingFields: intent.clarification.missingFields,
      };
    }

    const forcedMissingFields = inferMissingFieldsFromReadyIntent(intent);
    if (forcedMissingFields.length > 0) {
      return {
        status: "needs_clarification",
        reason: "missing_info",
        originalUserInput: intent.request.rawText,
        question: buildFallbackClarificationQuestion(forcedMissingFields),
        missingFields: forcedMissingFields,
      };
    }

    return {
      status: "ready",
      intent,
    };
  } catch {
    return buildParseFailureClarification(trimmed);
  }
}
