import { getTodayAgenda } from "../agent/agenda-service.js";
import { routeConversationIntent } from "../agent/conversation-intent-router.js";
import { confirmPlan } from "../agent/executor.js";
import { getLifecycleStatusByRequestId, recordFeedback, selectPlan, trackTripEvent, } from "../agent/lifecycle-service.js";
import { analyzePlanningInput } from "../agent/input-gateway.js";
import { getCurrentConversation, getLatestLifecycleAggregate } from "../agent/plan-store.js";
import { formatAgendaPresentation, formatChatHelp, formatClarificationQuestion, formatExecutionPresentation, formatLifecyclePresentation, formatNoActiveConversation, formatPlanPresentation, formatSelectionAcknowledgement, } from "../cli/presenters.js";
import { getAuthorizedCoarseLocation } from "../agent/ip-geolocation-service.js";
import { generatePlans } from "../agent/planner.js";
import { clearPendingClarification, markEditingPlan, markConfirmed, markInTrip, resetChatSession, setActivePlan, setPendingClarification, setPresentedPlansWithContext, } from "./session.js";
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
    if (/(cake|蛋糕)/u.test(lower)) {
        addOns.push("cake");
    }
    if (/(flowers|flower|鲜花)/u.test(lower)) {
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
        setPendingClarification(session, {
            originalUserInput: result.originalUserInput,
            lastQuestion: result.question,
            missingFields: result.missingFields,
            turnCount: (session.pendingClarification?.turnCount ?? 0) + 1,
            resumeMode: session.mode === "clarifying" ? session.pendingClarification?.resumeMode ?? "idle" : session.mode,
            kind: "missing_info",
        });
        return { text: formatClarificationQuestion(result.question, result.missingFields) };
    }
    clearPendingClarification(session);
    try {
        const plans = await generatePlans(result.intent);
        setPresentedPlansWithContext(session, result.intent.request.requestId, plans.map((plan) => plan.planId), result.intent, result.intent.request.rawText);
        return { text: formatPlanPresentation(result.intent, plans) };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : "Planning failed.";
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
        return { text: formatLifecyclePresentation(aggregate) };
    }
    if (isAgendaCommand(trimmed)) {
        const agenda = await getTodayAgenda();
        return { text: formatAgendaPresentation(agenda) };
    }
    if (shouldTreatAsRevision(session)) {
        const routedIntent = routeConversationIntent(trimmed, session.latestIntent, session.latestPlanningInput);
        if (routedIntent.kind === "plan_revision") {
            markEditingPlan(session);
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
    const selectionOrdinal = parseSelectionOrdinal(trimmed);
    if (selectionOrdinal) {
        const candidateIds = session.lastPresentedPlanIds.length > 0
            ? session.lastPresentedPlanIds
            : resolveActiveRequestId(session)
                ? hydrateSessionFromAggregate(session, resolveActiveRequestId(session)).plans.map((plan) => plan.planId)
                : [];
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
    if (isConfirmCommand(trimmed)) {
        let planId = session.activePlanId;
        if (!planId) {
            planId = session.lastPresentedPlanIds[0];
        }
        if (!planId) {
            const requestId = resolveActiveRequestId(session);
            if (requestId) {
                const aggregate = hydrateSessionFromAggregate(session, requestId);
                planId = aggregate.selectedPlanId ?? aggregate.confirmedPlanId ?? aggregate.plans[0]?.planId;
            }
        }
        if (!planId) {
            return { text: "当前没有可确认的方案。请先输入一个新的出游需求，或先说“选第一个”。" };
        }
        if (!session.activePlanId) {
            setActivePlan(session, planId);
        }
        const summary = await confirmPlan(planId, parseAddOns(trimmed));
        markConfirmed(session);
        return { text: formatExecutionPresentation(summary) };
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
            });
            return {
                text: formatClarificationQuestion("你发一个地点名就行，比如“北京海淀”或“国贸”。", ["location"]),
            };
        }
    }
    const mergedInput = mergeClarificationInput(session, trimmed);
    const inputResult = await analyzePlanningInput(mergedInput, {
        authorizedDeviceLocation: session.authorizedDeviceLocation,
    });
    const needsLocation = inputResult.status === "needs_clarification"
        && Boolean(inputResult.missingFields.includes("location"))
        && isNearbyIntent(mergedInput);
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
        });
        return { text: question };
    }
    return replyWithPlanningInputResult(inputResult, session);
}
