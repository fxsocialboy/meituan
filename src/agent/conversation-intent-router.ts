import { type ParsedIntent } from "../domain/intent.js";

export type ConversationIntent =
  | { kind: "new_request" }
  | {
      kind: "plan_revision";
      mergedRequest: string;
      revisionSummary: string;
    };

const revisionPatterns = [
  /换个|换一家|换一个|改一下|改成|不要这个|别去这个|重新选餐厅|重新选活动/u,
  /预算|便宜一点|低一点|贵了|清淡|烧烤|火锅|咖啡|甜品|夜宵|不吃辣|室内|室外|近一点|先吃|先玩|几个人|孩子|适合孩子/u,
  /\b(change|switch|replace|different|cheaper|closer|indoor|outdoor|restaurant|activity|budget|bbq|hotpot|coffee|dessert)\b/iu,
];

const newRequestPatterns = [
  /重新来一个|重新规划|给我规划|换成明天|换成后天|别看这个了|新安排|新需求/u,
  /\b(start over|new plan|new request|plan for tomorrow|another plan)\b/iu,
];

const fullRequestSignals = [
  /今天|明天|下午|晚上|周末|时间|几点|小时|hour|afternoon|evening|tomorrow|today/iu,
  /附近|海淀|朝阳|西湖|静安寺|阜新|上海交通大学|location|near|nearby|haidian|chaoyang|shanghai/iu,
  /老婆|孩子|朋友|家人|女朋友|couple|family|friends|kid|kids|group/iu,
  /室内|室外|预算|先玩|先吃|indoor|outdoor|budget|dinner|activity/iu,
];

function matchesAny(patterns: RegExp[], input: string): boolean {
  return patterns.some((pattern) => pattern.test(input));
}

function buildRevisionSummary(input: string): string {
  const summaries: string[] = [];

  if (/餐厅|吃饭|夜宵|烧烤|火锅|咖啡|甜品|清淡|restaurant|dinner|lunch|bbq|hotpot|coffee|dessert/iu.test(input)) {
    summaries.push("调整了用餐偏好");
  }

  if (/活动|散步|citywalk|室内|室外|activity|indoor|outdoor|walk/iu.test(input)) {
    summaries.push("调整了活动偏好");
  }

  if (/预算|便宜一点|贵了|budget|cheaper/iu.test(input)) {
    summaries.push("调整了预算要求");
  }

  if (/近一点|别太远|公里|distance|closer/iu.test(input)) {
    summaries.push("调整了距离要求");
  }

  if (/先吃|先玩|顺序|first/iu.test(input)) {
    summaries.push("调整了先后顺序");
  }

  if (/几个人|孩子|老婆|女朋友|朋友|group|kid|friend|family|couple/iu.test(input)) {
    summaries.push("更新了同行信息");
  }

  return summaries.length > 0 ? summaries.join("，") : "已按你的新要求更新当前方案";
}

export function routeConversationIntent(
  input: string,
  latestIntent?: ParsedIntent,
  latestPlanningInput?: string,
): ConversationIntent {
  const trimmed = input.trim();

  if (!latestIntent || !latestPlanningInput) {
    return { kind: "new_request" };
  }

  if (matchesAny(newRequestPatterns, trimmed)) {
    return { kind: "new_request" };
  }

  const fullRequestSignalCount = fullRequestSignals.filter((pattern) => pattern.test(trimmed)).length;
  if (fullRequestSignalCount >= 3 && trimmed.length >= 20) {
    return { kind: "new_request" };
  }

  if (matchesAny(revisionPatterns, trimmed)) {
    return {
      kind: "plan_revision",
      mergedRequest: `${latestPlanningInput}\n修改要求：${trimmed}`,
      revisionSummary: buildRevisionSummary(trimmed),
    };
  }

  return { kind: "new_request" };
}
