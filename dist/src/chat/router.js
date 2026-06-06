import { getTodayAgenda } from "../agent/agenda-service.js";
import { routeConversationIntent } from "../agent/conversation-intent-router.js";
import { ExecutionGateError } from "../agent/execution-gate.js";
import { confirmPlan } from "../agent/executor.js";
import { getLifecycleStatusByRequestId, recordFeedback, selectPlan, trackTripEvent, } from "../agent/lifecycle-service.js";
import { analyzePlanningInput } from "../agent/input-gateway.js";
import { getCurrentConversation, getLatestLifecycleAggregate } from "../agent/plan-store.js";
import { formatAgendaPresentation, formatChatHelp, formatClarificationQuestion, formatExecutionPresentation, formatLifecyclePresentation, formatNoActiveConversation, formatPlanPresentation, formatSelectionAcknowledgement, } from "../cli/presenters.js";
import { formatPlanningReviewSummary } from "../cli/review-summary.js";
import { getAuthorizedCoarseLocation } from "../agent/ip-geolocation-service.js";
import { formatNoFeasiblePlanGuidance, isNoFeasiblePlanError } from "../agent/planning-failure-guidance.js";
import { runPlanningCycle } from "../agent/planning-orchestrator.js";
import { clearPendingClarification, markEditingPlan, markConfirmed, markInTrip, resetChatSession, setActivePlan, setLatestPlanningContext, setPendingClarification, setPresentedPlansWithContext, } from "./session.js";
function normalizeText(input) {
    return input.trim();
}
function isHelpCommand(input) {
    return /^(help|h|帮助|)$/iu.test(normalizeText(input));
}
function isExitCommand(input) {
    return /^(exit|quit|bye|退出)$/iu.test(normalizeText(input));
}
function isRestartCommand(input) {
    return /^(restart|reset|重新开始|重置)$/iu.test(normalizeText(input));
}
function isStatusCommand(input) {
    return /(status|现在状态|状态怎么样|当前状态|进展|怎么样了)/iu.test(input);
}
function isAgendaCommand(input) {
    return /(我今天有什么安排|我今天的安排|今天有什么安排|今天安排|今天日程)/iu.test(input);
}
function parseSelectionOrdinal(input) {
    if (/(备选|第二个|第2个|选2|option\s*2)/iu.test(input)) {
        return 2;
    }
    if (/(推荐|第一个|第1个|选1|option\s*1|第一条)/iu.test(input)) {
        return 1;
    }
    const match = input.match(/(?:选|choose|option)\s*([12])/iu);
    if (match) {
        return Number(match[1]);
    }
    return undefined;
}
function parseAddOns(input) {
    const lower = input.toLowerCase();
    const addOns = [];
    if (/(cake|蛋糕|买个蛋糕|带蛋糕)/u.test(lower)) {
        addOns.push("cake");
    }
    if (/(flowers|flower|鲜花|花束|一束花|带花|带鲜花|买花)/u.test(lower)) {
        addOns.push("flowers");
    }
    if (/(balloons|balloon|气球)/u.test(lower)) {
        addOns.push("balloons");
    }
    if (/(gift|礼物)/u.test(lower)) {
        addOns.push("gift");
    }
    return Array.from(new Set(addOns));
}
function isConfirmCommand(input) {
    return /(确认|confirm|book it|安排吧|就这个|定这个)/iu.test(input);
}
function parseTripEvent(input) {
    if (/(取消|cancel)/iu.test(input)) {
        return "cancelled";
    }
    if (/(完成了|结束了|completed|complete|玩完了)/iu.test(input)) {
        return "completed";
    }
    if (/(开始吃饭|开饭|入座|meal started)/iu.test(input)) {
        return "meal_started";
    }
    if (/(开始活动|开始玩|activity started)/iu.test(input)) {
        return "activity_started";
    }
    if (/(到了|到达|arrived|到店)/iu.test(input)) {
        return "arrived";
    }
    if (/(出发了|出发|departed|上路)/iu.test(input)) {
        return "departed";
    }
    if (/(有问题|出问题|异常|issue)/iu.test(input)) {
        return "issue_reported";
    }
    return undefined;
}
function parseFeedbackRating(input) {
    const directMatch = input.match(/(?:评分|打分|这次|反馈|rate|rating)\D*([1-5])(?:\s*\/\s*5|分)?/iu);
    if (directMatch) {
        return Number(directMatch[1]);
    }
    const shortMatch = normalizeText(input).match(/^([1-5])\s*分$/u);
    if (shortMatch) {
        return Number(shortMatch[1]);
    }
    return undefined;
}
function resolveBudgetFit(input) {
    if (/(太贵|偏贵|超预算)/u.test(input)) {
        return "over";
    }
    if (/(便宜|省钱)/u.test(input)) {
        return "under";
    }
    if (/(预算合适|价格合适|刚好)/u.test(input)) {
        return "good";
    }
    return undefined;
}
function resolvePacingFit(input) {
    if (/(太赶|太短|节奏太快)/u.test(input)) {
        return "too_short";
    }
    if (/(太久|太长|拖沓)/u.test(input)) {
        return "too_long";
    }
    if (/(节奏不错|节奏合适)/u.test(input)) {
        return "good";
    }
    return undefined;
}
function resolveSimpleFit(input, goodPatterns, badPatterns) {
    if (badPatterns.test(input)) {
        return "bad";
    }
    if (goodPatterns.test(input)) {
        return "good";
    }
    return undefined;
}
function buildFeedbackSignals(input) {
    const signals = [];
    if (/(排队|队太长)/u.test(input)) {
        signals.push("queue_too_long");
    }
    if (/(安静|氛围好)/u.test(input)) {
        signals.push("prefer_quiet_dinner");
    }
    return signals;
}
function resolveActiveRequestId(session) {
    return session.activeRequestId ?? getCurrentConversation()?.requestId ?? getLatestLifecycleAggregate()?.requestId;
}
function isLikelyLocationText(input) {
    return /(附近|周边|离我|地铁站|商圈|校区|大学|中学|公园|广场|上海|北京|杭州|阜新|海淀|闵行|西湖|外滩|静安寺)/u.test(input)
        || /\b(near|nearby|around|district|campus|school|park|mall|station|road|university)\b/iu.test(input);
}
function isLikelyGroupText(input) {
    return /(我自己|一个人|老婆|老公|孩子|朋友|同学|情侣|女朋友|男朋友|一家|亲子|几个人|\d+\s*个人)/u.test(input)
        || /\b(alone|myself|solo|wife|husband|kid|kids|friend|friends|couple|girlfriend|boyfriend|family|group)\b/iu.test(input);
}
function isLikelyTimeText(input) {
    return /(今天|明天|下午|晚上|早上|中午|今晚|今夜|\d+\s*点|\d+:\d+|开始|出发|玩到)/u.test(input)
        || /\b(today|tomorrow|afternoon|evening|morning|tonight|start|from|at\s+\d|pm|am)\b/iu.test(input);
}
function isLikelyDurationText(input) {
    return /(小时|个小时|半天|玩到|到.*点|两三个小时|4到5小时)/u.test(input)
        || /\b(hours?|for\s+\d+\s*hours?|until\s+\d|\d+\s*-\s*\d+\s*hours?)\b/iu.test(input);
}
function isLikelyPreferenceText(input) {
    return /(室内|室外|先玩再吃|先吃再玩|预算|清淡|烧烤|火锅|咖啡|夜宵|散步|热闹|安静|近一点|别太远)/u.test(input)
        || /\b(indoor|outdoor|budget|bbq|hotpot|coffee|dessert|walk|dinner|lunch|quiet|lively|closer)\b/iu.test(input);
}
function uniqueAppend(values, value) {
    const normalized = value.trim();
    if (normalized && !values.includes(normalized)) {
        values.push(normalized);
    }
}
function isLikelyGroupSignal(input) {
    return isLikelyGroupText(input)
        || /(一共\s*(?:\d+|一|二|两|三|四|五|六|七|八|九|十)\s*个?人|(?:\d+|一|二|两|三|四|五|六|七|八|九|十)\s*个?人|\d+\s*人\b|一个人|我自己|男大学生|女大学生|男生|女生|大人|成人)/u.test(input)
        || /\b(students?|adults?)\b/iu.test(input);
}
function createClarificationDraft(seedRequestText) {
    return {
        seedRequestText,
        preferenceDescriptions: [],
        extraNotes: [],
    };
}
function appendDraftField(currentValue, nextPart) {
    const normalized = nextPart.trim();
    if (!normalized) {
        return currentValue ?? "";
    }
    if (!currentValue) {
        return normalized;
    }
    const parts = currentValue.split(/[；;，,\n]/u).map((item) => item.trim()).filter(Boolean);
    if (parts.includes(normalized)) {
        return currentValue;
    }
    return `${currentValue}，${normalized}`;
}
function parseStructuredClarificationSegment(segment) {
    const trimmed = segment.trim();
    const match = trimmed.match(/^(group|location|start_time|duration|preferences|notes)\s*[:：]\s*(.+)$/iu);
    if (!match) {
        return { value: trimmed };
    }
    const [, rawField, rawValue] = match;
    const value = rawValue.trim();
    switch (rawField.toLowerCase()) {
        case "group":
            return { field: "group", value };
        case "location":
            return { field: "location", value };
        case "start_time":
            return { field: "time", value };
        case "duration":
            return { field: "duration", value };
        case "preferences":
            return { field: "preferences", value };
        case "notes":
            return { field: "notes", value };
        default:
            return { value: trimmed };
    }
}
function updateClarificationDraft(draft, input, missingFields) {
    const nextDraft = {
        ...draft,
        preferenceDescriptions: [...draft.preferenceDescriptions],
        extraNotes: [...draft.extraNotes],
    };
    const segments = input
        .split(/\r?\n|[，,；;]/u)
        .map((segment) => segment.trim())
        .filter(Boolean);
    for (const segment of segments) {
        const parsed = parseStructuredClarificationSegment(segment);
        const value = parsed.value.trim();
        if (!value) {
            continue;
        }
        if (parsed.field === "group") {
            nextDraft.groupDescription = appendDraftField(nextDraft.groupDescription, value);
            continue;
        }
        if (parsed.field === "location") {
            nextDraft.locationDescription = appendDraftField(nextDraft.locationDescription, value);
            continue;
        }
        if (parsed.field === "time") {
            nextDraft.timeDescription = appendDraftField(nextDraft.timeDescription, value);
            continue;
        }
        if (parsed.field === "duration") {
            nextDraft.durationDescription = appendDraftField(nextDraft.durationDescription, value);
            continue;
        }
        if (parsed.field === "preferences") {
            uniqueAppend(nextDraft.preferenceDescriptions, value);
            continue;
        }
        if (parsed.field === "notes") {
            uniqueAppend(nextDraft.extraNotes, value);
            continue;
        }
        const matchedGroup = isLikelyGroupSignal(value);
        const matchedTime = isLikelyTimeText(value);
        const matchedDuration = isLikelyDurationText(value);
        const matchedPreference = isLikelyPreferenceText(value);
        const matchedLocation = (!matchedGroup && isLikelyLocationText(value))
            || (missingFields.includes("location")
                && !matchedGroup
                && !matchedTime
                && !matchedDuration
                && !matchedPreference);
        if (matchedGroup) {
            nextDraft.groupDescription = appendDraftField(nextDraft.groupDescription, value);
        }
        if (matchedLocation) {
            nextDraft.locationDescription = appendDraftField(nextDraft.locationDescription, value);
        }
        if (matchedTime) {
            nextDraft.timeDescription = appendDraftField(nextDraft.timeDescription, value);
        }
        if (matchedDuration) {
            nextDraft.durationDescription = appendDraftField(nextDraft.durationDescription, value);
        }
        if (matchedPreference) {
            uniqueAppend(nextDraft.preferenceDescriptions, value);
        }
        if (!matchedGroup && !matchedLocation && !matchedTime && !matchedDuration && !matchedPreference) {
            uniqueAppend(nextDraft.extraNotes, value);
        }
    }
    return nextDraft;
}
function buildClarificationInputFromDraft(draft) {
    const lines = [draft.seedRequestText];
    if (draft.groupDescription) {
        lines.push(`同行信息：${draft.groupDescription}`);
    }
    if (draft.locationDescription) {
        lines.push(`地点：${draft.locationDescription}`);
    }
    if (draft.timeDescription) {
        lines.push(`开始时间：${draft.timeDescription}`);
    }
    if (draft.durationDescription) {
        lines.push(`时长：${draft.durationDescription}`);
    }
    if (draft.preferenceDescriptions.length > 0) {
        lines.push(`偏好：${draft.preferenceDescriptions.join("；")}`);
    }
    if (draft.extraNotes.length > 0) {
        lines.push(`补充说明：${draft.extraNotes.join("；")}`);
    }
    return lines.join("\n");
}
function mergeClarificationInputStructured(session, input) {
    if (!session.pendingClarification) {
        return input;
    }
    const baseDraft = session.pendingClarification.draft ?? createClarificationDraft(session.pendingClarification.originalUserInput);
    const updatedDraft = updateClarificationDraft(baseDraft, input, session.pendingClarification.missingFields);
    const mergedInput = [
        updatedDraft.seedRequestText,
        updatedDraft.groupDescription ? `group: ${updatedDraft.groupDescription}` : undefined,
        updatedDraft.locationDescription ? `location: ${updatedDraft.locationDescription}` : undefined,
        updatedDraft.timeDescription ? `start_time: ${updatedDraft.timeDescription}` : undefined,
        updatedDraft.durationDescription ? `duration: ${updatedDraft.durationDescription}` : undefined,
        updatedDraft.preferenceDescriptions.length > 0 ? `preferences: ${updatedDraft.preferenceDescriptions.join("; ")}` : undefined,
        updatedDraft.extraNotes.length > 0 ? `notes: ${updatedDraft.extraNotes.join("; ")}` : undefined,
    ].filter(Boolean).join("\n");
    session.pendingClarification.draft = updatedDraft;
    session.pendingClarification.originalUserInput = mergedInput;
    return mergedInput;
}
function mergeClarificationInput(session, input) {
    if (!session.pendingClarification) {
        return input;
    }
    return `${session.pendingClarification.originalUserInput}\n补充上下文：${input}`;
}
function hydrateSessionFromAggregate(session, requestId) {
    const aggregate = getLifecycleStatusByRequestId(requestId);
    session.activeRequestId = aggregate.requestId;
    session.activePlanId = aggregate.confirmedPlanId ?? aggregate.selectedPlanId;
    return aggregate;
}
function isNearbyIntent(input) {
    return /(附近|就近|周边|离我近|离这近|around here|nearby|close to me)/iu.test(input);
}
function isLikelyManualLocationReply(input) {
    const trimmed = input.trim();
    if (!trimmed) {
        return false;
    }
    if (/^(允许|同意|可以|好的|yes|yep|ok|拒绝|不要|不用|no|nope)$/iu.test(trimmed)) {
        return false;
    }
    if (/(今天|明天|今晚|想|去玩|安排|开始|几点|小时|预算|烧烤|火锅|咖啡|室内|室外|朋友|情侣|家人)/u.test(trimmed)) {
        return false;
    }
    if (/(附近|周边|商圈|广场|大学|校区|中学|地铁站|公园|万达|南京东路|海淀|静安寺|外滩|西湖|虹桥|解放广场)/u.test(trimmed)) {
        return true;
    }
    if (/\b(road|street|district|park|square|mall|plaza|university|campus|station|center|centre|bund|west lake|nanjing east road|shanghai|beijing|hangzhou|fuxin)\b/iu.test(trimmed)) {
        return true;
    }
    return /^[\u4e00-\u9fa5a-z0-9·,\-\s]{2,40}$/iu.test(trimmed)
        && !/(开始|几点|小时|预算|烧烤|火锅|咖啡|室内|室外|朋友|情侣|家人)/u.test(trimmed);
}
function mergeLocationReplyIntoPendingClarification(session, input) {
    if (!session.pendingClarification) {
        return input;
    }
    session.pendingClarification.kind = "missing_info";
    session.pendingClarification.missingFields = ["location"];
    session.pendingClarification.draft =
        session.pendingClarification.draft ?? createClarificationDraft(session.pendingClarification.originalUserInput);
    return mergeClarificationInputStructured(session, `location: ${input.trim()}`);
}
function isConsentGranted(input) {
    return /^(允许|同意|可以|好|yes|yep|ok|好的)$/iu.test(input.trim());
}
function isConsentDenied(input) {
    return /^(拒绝|不允许|不要|不用|no|nope)$/iu.test(input.trim());
}
async function replyWithPlanningInputResult(result, session) {
    if (result.status === "out_of_scope") {
        clearPendingClarification(session);
        return {
            text: [result.message, "你可以直接这样问我：", ...result.suggestions.map((item) => `- ${item}`)].join("\n"),
        };
    }
    if (result.status === "needs_clarification") {
        const draft = session.pendingClarification?.draft ?? createClarificationDraft(result.originalUserInput);
        setPendingClarification(session, {
            originalUserInput: result.originalUserInput,
            lastQuestion: result.question,
            missingFields: result.missingFields,
            turnCount: (session.pendingClarification?.turnCount ?? 0) + 1,
            resumeMode: session.mode === "clarifying" ? session.pendingClarification?.resumeMode ?? "idle" : session.mode,
            kind: "missing_info",
            draft,
        });
        return { text: formatClarificationQuestion(result.question, result.missingFields) };
    }
    clearPendingClarification(session);
    try {
        setLatestPlanningContext(session, result.intent.request.rawText, result.intent);
        const planningCycle = await runPlanningCycle({
            rawUserInput: result.intent.request.rawText,
            normalizedUserInputs: [result.intent.request.rawText],
            intent: result.intent,
        });
        const plans = planningCycle.candidatePlans;
        setPresentedPlansWithContext(session, result.intent.request.requestId, plans.map((plan) => plan.planId), result.intent, result.intent.request.rawText);
        const aggregateLike = {
            requestId: result.intent.request.requestId,
            intent: result.intent,
            lifecycleState: "planned",
            plans,
            planJudgements: planningCycle.planJudgements,
            planningCycle: planningCycle.planningCycle,
            selectedPlanId: undefined,
            securedReservationRefs: [],
            tripEvents: [],
            createdAt: planningCycle.planningCycle.createdAt,
            updatedAt: planningCycle.planningCycle.updatedAt,
        };
        const reviewSummary = formatPlanningReviewSummary(aggregateLike);
        const reviewPrefix = planningCycle.status === "approved"
            ? `已完成 ${planningCycle.round} 轮规划评审，以下是已审通过方案：`
            : `已完成 ${planningCycle.round} 轮规划评审，下面为你生成了 ${plans.length} 条可执行方案。你可以先查看并选择；如果想更贴合你的想法，也可以继续调整时间、地点、人数或偏好后重新生成。`;
        return {
            text: [reviewPrefix, reviewSummary, formatPlanPresentation(result.intent, plans)].filter(Boolean).join("\n\n"),
        };
    }
    catch (error) {
        setLatestPlanningContext(session, result.intent.request.rawText, result.intent);
        const message = error instanceof Error ? error.message : "Planning failed.";
        if (/resolved location is required|location/i.test(message)) {
            const question = "还缺地点。告诉我你想在哪附近出发，比如商圈、学校、地铁站或区县名称，我再继续规划。";
            setPendingClarification(session, {
                originalUserInput: result.intent.request.rawText,
                lastQuestion: question,
                missingFields: ["location"],
                turnCount: (session.pendingClarification?.turnCount ?? 0) + 1,
                resumeMode: session.mode === "clarifying" ? session.pendingClarification?.resumeMode ?? "idle" : session.mode,
                kind: "missing_info",
                draft: session.pendingClarification?.draft ?? createClarificationDraft(result.intent.request.rawText),
            });
            return { text: formatClarificationQuestion(question, ["location"]) };
        }
        if (isNoFeasiblePlanError(message)) {
            return {
                text: formatNoFeasiblePlanGuidance().join("\n"),
            };
        }
        return {
            text: [
                "我已经接收到你的要求，但这轮方案生成没有稳定完成。",
                "你可以继续在当前会话里改要求，比如换地点、缩小范围、改成人群或预算，我会基于当前需求继续重试。",
                `本轮原因：${message}`,
            ].join("\n"),
        };
    }
}
function shouldTreatAsRevision(session) {
    return ["plans_shown", "editing_plan", "selected", "confirmed"].includes(session.mode);
}
function isCliCommandText(input) {
    return /^(npm|pnpm|yarn|tsx)\b/i.test(input.trim());
}
function parseChatSelectionOrdinal(input) {
    const trimmed = input.trim();
    if (!trimmed || isCliCommandText(trimmed)) {
        return undefined;
    }
    const normalized = trimmed.toLowerCase();
    const secondPatterns = [
        /\b(?:option|choose|pick|select)\s*2\b/iu,
        /选\s*(?:方案)?\s*(?:2|二|两)/u,
        /第\s*(?:2|二|两)\s*(?:个|条|套)/u,
        /方案\s*(?:2|二|两)/u,
        /^备选$/u,
        /第二个/u,
        /第二条/u,
    ];
    if (secondPatterns.some((pattern) => pattern.test(normalized) || pattern.test(trimmed))) {
        return 2;
    }
    const firstPatterns = [
        /\b(?:option|choose|pick|select)\s*1\b/iu,
        /选\s*(?:方案)?\s*(?:1|一)/u,
        /第\s*(?:1|一)\s*(?:个|条|套)/u,
        /方案\s*(?:1|一)/u,
        /推荐的?(?:那个|這個|这个)?/u,
        /第一个/u,
        /第一条/u,
    ];
    if (firstPatterns.some((pattern) => pattern.test(normalized) || pattern.test(trimmed))) {
        return 1;
    }
    const match = normalized.match(/\b(?:choose|option|pick|select)\s*([12])\b/iu);
    if (match) {
        return Number(match[1]);
    }
    return undefined;
}
function parseChatAddOns(input) {
    const lower = input.toLowerCase();
    const addOns = [];
    if (/(cake|蛋糕|买个蛋糕|带蛋糕)/u.test(lower)) {
        addOns.push("cake");
    }
    if (/(flowers|flower|鲜花|花束|一束花|带花|带鲜花|买花)/u.test(lower)) {
        addOns.push("flowers");
    }
    if (/(balloons|balloon|气球)/u.test(lower)) {
        addOns.push("balloons");
    }
    if (/(gift|礼物)/u.test(lower)) {
        addOns.push("gift");
    }
    return Array.from(new Set(addOns));
}
function isChatConfirmCommand(input) {
    const trimmed = input.trim();
    if (!trimmed || isCliCommandText(trimmed)) {
        return false;
    }
    const normalized = trimmed.toLowerCase();
    const confirmPatterns = [
        /\bconfirm\b/iu,
        /\bbook it\b/iu,
        /^确认(?:这个|方案)?(?:吧)?/u,
        /^就这个(?:吧)?/u,
        /^就定这个(?:吧)?/u,
        /^确定这个方案(?:吧)?/u,
        /^按这个来(?:吧)?/u,
        /可以[，, ]*确认/u,
    ];
    return confirmPatterns.some((pattern) => pattern.test(normalized) || pattern.test(trimmed));
}
export async function handleChatTurn(input, session) {
    const trimmed = normalizeText(input);
    if (!trimmed) {
        return {
            text: "我在，直接输入你的出游需求，或者说 help 查看可用操作。",
        };
    }
    if (isHelpCommand(trimmed)) {
        return { text: formatChatHelp() };
    }
    if (isExitCommand(trimmed)) {
        return { text: "已退出 outing-agent 对话模式。", shouldExit: true };
    }
    if (isRestartCommand(trimmed)) {
        resetChatSession(session);
        return { text: "已清空当前会话。直接输入新的出游需求即可开始。" };
    }
    if (isStatusCommand(trimmed)) {
        const requestId = resolveActiveRequestId(session);
        if (!requestId) {
            return { text: formatNoActiveConversation() };
        }
        const aggregate = hydrateSessionFromAggregate(session, requestId);
        return { text: [formatPlanningReviewSummary(aggregate), formatLifecyclePresentation(aggregate)].filter(Boolean).join("\n") };
    }
    if (isAgendaCommand(trimmed)) {
        const agenda = await getTodayAgenda();
        return { text: formatAgendaPresentation(agenda) };
    }
    if (shouldTreatAsRevision(session)) {
        const routedIntent = routeConversationIntent(trimmed, session.latestIntent, session.latestPlanningInput);
        if (routedIntent.kind === "plan_revision") {
            markEditingPlan(session);
            setLatestPlanningContext(session, routedIntent.mergedRequest);
            const inputResult = await analyzePlanningInput(routedIntent.mergedRequest, {
                authorizedDeviceLocation: session.authorizedDeviceLocation,
            });
            const reply = await replyWithPlanningInputResult(inputResult, session);
            if (inputResult.status === "ready") {
                return {
                    text: `${routedIntent.revisionSummary}。这是更新后的方案：\n\n${reply.text}`,
                };
            }
            return {
                text: `${routedIntent.revisionSummary}，但我还需要先补一点信息：\n\n${reply.text}`,
            };
        }
    }
    const selectionOrdinal = parseChatSelectionOrdinal(trimmed);
    if (selectionOrdinal) {
        const candidateIds = session.lastPresentedPlanIds;
        const planId = candidateIds[selectionOrdinal - 1];
        if (!planId) {
            return { text: "当前没有可选方案。请先输入一个新的出游需求生成方案。" };
        }
        const aggregate = selectPlan(planId);
        const plan = aggregate.plans.find((candidate) => candidate.planId === planId);
        if (!plan) {
            throw new Error(`Plan ${planId} not found.`);
        }
        session.activeRequestId = aggregate.requestId;
        setActivePlan(session, planId);
        return { text: formatSelectionAcknowledgement(plan, selectionOrdinal) };
    }
    if (isChatConfirmCommand(trimmed)) {
        let planId = session.activePlanId;
        if (!planId) {
            planId = session.lastPresentedPlanIds[0];
        }
        if (!planId) {
            return { text: "当前没有可确认的方案。请先输入一个新的出游需求，或先说“选第一个”。" };
        }
        if (!session.activePlanId) {
            setActivePlan(session, planId);
        }
        try {
            const summary = await confirmPlan(planId, parseChatAddOns(trimmed));
            markConfirmed(session);
            const recoveryHint = summary.readyToGo
                ? undefined
                : "你可以继续直接说换方案、改时间、改地点、改人数，或去掉失败的附加项，我会基于当前会话继续处理。";
            return {
                text: [formatExecutionPresentation(summary), recoveryHint].filter(Boolean).join("\n"),
            };
        }
        catch (error) {
            if (error instanceof ExecutionGateError) {
                return { text: `当前不能确认这个方案。\n原因：${error.message}` };
            }
            throw error;
        }
    }
    const eventType = parseTripEvent(trimmed);
    if (eventType) {
        const requestId = resolveActiveRequestId(session);
        if (!requestId) {
            return { text: formatNoActiveConversation() };
        }
        const aggregate = trackTripEvent(requestId, eventType, trimmed);
        if (["departed", "arrived", "activity_started", "meal_started"].includes(eventType)) {
            markInTrip(session);
        }
        return { text: formatLifecyclePresentation(aggregate) };
    }
    const rating = parseFeedbackRating(trimmed);
    if (rating) {
        const requestId = resolveActiveRequestId(session);
        if (!requestId) {
            return { text: formatNoActiveConversation() };
        }
        const result = recordFeedback(requestId, {
            requestId,
            planId: session.activePlanId,
            overallRating: rating,
            wouldReuse: /(还会再来|还会用|会复用|would reuse)/iu.test(trimmed),
            liked: /(喜欢|不错|满意|挺好)/u.test(trimmed) ? [trimmed] : [],
            disliked: /(不喜欢|一般|太贵|排队|太吵)/u.test(trimmed) ? [trimmed] : [],
            stepFeedback: [],
            budgetFit: resolveBudgetFit(trimmed),
            pacingFit: resolvePacingFit(trimmed),
            weatherFit: resolveSimpleFit(trimmed, /(天气合适|天气不错)/u, /(天气不好|天气不合适)/u),
            mobilityFit: resolveSimpleFit(trimmed, /(方便|无障碍|推车方便)/u, /(不方便|不友好)/u),
            addOnFeedback: [],
            freeformNotes: trimmed,
            normalizedSignals: buildFeedbackSignals(trimmed),
        });
        return { text: formatLifecyclePresentation(result) };
    }
    if (session.pendingClarification?.kind === "location_consent") {
        if (isLikelyManualLocationReply(trimmed)) {
            const mergedLocationInput = mergeLocationReplyIntoPendingClarification(session, trimmed);
            clearPendingClarification(session);
            const inputResult = await analyzePlanningInput(mergedLocationInput, {
                authorizedDeviceLocation: session.authorizedDeviceLocation,
            });
            return replyWithPlanningInputResult(inputResult, session);
        }
        if (isConsentGranted(trimmed)) {
            const originalUserInput = session.pendingClarification.originalUserInput;
            clearPendingClarification(session);
            session.locationConsentState = "granted";
            const coarseLocation = await getAuthorizedCoarseLocation();
            if (!coarseLocation) {
                setPendingClarification(session, {
                    originalUserInput,
                    lastQuestion: "我没有拿到粗定位，你直接发一个地点名就行，比如“北京海淀”或“望京”。",
                    missingFields: ["location"],
                    turnCount: 1,
                    resumeMode: "idle",
                    kind: "missing_info",
                    draft: createClarificationDraft(originalUserInput),
                });
                return {
                    text: formatClarificationQuestion("我没有拿到粗定位，你直接发一个地点名就行，比如“北京海淀”或“望京”。", ["location"]),
                };
            }
            session.authorizedDeviceLocation = coarseLocation;
            const inputResult = await analyzePlanningInput(originalUserInput, {
                authorizedDeviceLocation: coarseLocation,
            });
            return replyWithPlanningInputResult(inputResult, session);
        }
        if (isConsentDenied(trimmed)) {
            const originalUserInput = session.pendingClarification.originalUserInput;
            clearPendingClarification(session);
            session.locationConsentState = "denied";
            setPendingClarification(session, {
                originalUserInput,
                lastQuestion: "你发一个地点名就行，比如“北京海淀”或“国贸”。",
                missingFields: ["location"],
                turnCount: 1,
                resumeMode: "idle",
                kind: "missing_info",
                draft: createClarificationDraft(originalUserInput),
            });
            return {
                text: formatClarificationQuestion("你发一个地点名就行，比如“北京海淀”或“国贸”。", ["location"]),
            };
        }
    }
    const mergedInput = mergeClarificationInputStructured(session, trimmed);
    const inputResult = await analyzePlanningInput(mergedInput, {
        authorizedDeviceLocation: session.authorizedDeviceLocation,
    });
    const manualLocationReply = isLikelyManualLocationReply(trimmed);
    const needsLocation = inputResult.status === "needs_clarification"
        && Boolean(inputResult.missingFields.includes("location"))
        && isNearbyIntent(mergedInput)
        && !manualLocationReply;
    if (needsLocation && !session.authorizedDeviceLocation && session.locationConsentState !== "denied") {
        const question = "你还没提供位置。是否允许我基于当前公网 IP 获取粗定位（城市/区县级，不是精确定位）来继续推荐？回复“允许”或“拒绝”，也可以直接发地点名。";
        setPendingClarification(session, {
            originalUserInput: mergedInput,
            lastQuestion: question,
            missingFields: ["location"],
            turnCount: (session.pendingClarification?.turnCount ?? 0) + 1,
            resumeMode: session.mode === "clarifying" ? session.pendingClarification?.resumeMode ?? "idle" : session.mode,
            kind: "location_consent",
            consentTarget: "ip_geolocation",
            draft: session.pendingClarification?.draft,
        });
        return { text: question };
    }
    return replyWithPlanningInputResult(inputResult, session);
}
