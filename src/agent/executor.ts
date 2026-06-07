import {
  executionSummarySchema,
  type ExecutionAction,
  type ExecutionSummary,
  type KtvBookingSummary,
  type MovieTicketSummary,
  type PerformanceTicketSummary,
  type RestaurantBookingSummary,
  type VenueVisitSummary,
} from "../domain/execution.js";
import { ensurePlanApprovedForExecution, ExecutionGateError, logExecutionGateBlocked } from "./execution-gate.js";
import { finalizeExecution, markBookingInProgress, markPlanConfirmed, selectPlan } from "./lifecycle-service.js";
import { logEvent } from "./logger.js";
import { getLifecycleAggregateByPlanId, getStoredPlan, saveExecution } from "./plan-store.js";
import { getOutingProvider } from "../providers/index.js";
import { bookActivity } from "../tools/book-activity.js";
import { buildExecutionAction } from "../tools/build-execution-action.js";
import { orderAddon } from "../tools/order-addon.js";
import { reserveRestaurant } from "../tools/reserve.js";

function getPlanTargets(planId: string) {
  const stored = getStoredPlan(planId);
  const activityStep = stored?.plan.steps.find((candidate) => candidate.stepType === "activity");
  const mealStep = stored?.plan.steps.find((candidate) => candidate.stepType === "meal");

  if (!stored || !activityStep || !mealStep) {
    throw new Error(`Plan ${planId} is missing required execution steps.`);
  }

  return {
    stored,
    activityStep,
    mealStep,
  };
}

function buildActionMessage(actionType: ExecutionAction["actionType"], success: boolean, target: string): string {
  if (!success) {
    switch (actionType) {
      case "join_waitlist":
        return `加入排队队列失败：${target}`;
      case "reserve_restaurant":
        return `餐厅预订失败：${target}`;
      case "hold_activity_slot":
        return `活动名额锁定失败：${target}`;
      case "book_activity":
        return `活动预订失败：${target}`;
      case "order_addon":
        return `附加服务下单失败：${target}`;
      case "send_share":
        return `分享行程失败：${target}`;
      case "queue":
        return `排队状态更新失败：${target}`;
    }
  }

  switch (actionType) {
    case "join_waitlist":
      return `已加入排队队列：${target}`;
    case "reserve_restaurant":
      return `已提交餐厅预订：${target}`;
    case "hold_activity_slot":
      return `已锁定活动名额：${target}`;
    case "book_activity":
      return `已提交活动预订：${target}`;
    case "order_addon":
      return `已提交附加服务：${target}`;
    case "send_share":
      return `已生成并发送分享文案：${target}`;
    case "queue":
      return `已更新排队状态：${target}`;
  }
}

async function runProviderAction(
  actionType: ExecutionAction["actionType"],
  planId: string,
  referenceId: string,
  targetLabel: string,
  failureReason: string,
) {
  const executionConfig = await getOutingProvider().getExecutionConfig(actionType);

  if (!executionConfig) {
    return buildExecutionAction({
      actionType,
      planId,
      success: false,
      message: buildActionMessage(actionType, false, targetLabel),
      failureReason: `${actionType} configuration was missing.`,
      blocking: true,
      retryable: false,
      outcomeCode: "rejected",
      degraded: false,
    });
  }

  return buildExecutionAction({
    actionType,
    planId,
    success: executionConfig.success,
    referenceId: `${executionConfig.prefix}-${referenceId}`,
    message: buildActionMessage(actionType, executionConfig.success, targetLabel),
    failureReason: executionConfig.failureReason ?? failureReason,
    blocking: executionConfig.blocksReadyToGo,
    degraded: executionConfig.degradesPlan,
    retryable: executionConfig.retryable,
    outcomeCode: executionConfig.success ? executionConfig.outcomeCode : "rejected",
  });
}

function buildReceiptSummary(summary: {
  actions: ExecutionAction[];
  executionStatus: ExecutionSummary["executionStatus"];
  blockingIssues: string[];
  degradedExperienceNotes: string[];
}): string[] {
  const succeeded = summary.actions.filter((action) => action.status === "succeeded");
  const failed = summary.actions.filter((action) => action.status === "failed");
  const blockingFailed = failed.filter((action) => action.blocking);
  const addonFailed = failed.filter((action) => action.actionType === "order_addon");
  const activityFailed = failed.filter((action) => action.actionType === "book_activity" || action.actionType === "hold_activity_slot");
  const mealFailed = failed.filter((action) => action.actionType === "reserve_restaurant" || action.actionType === "join_waitlist");
  const lines = [
    `已完成 ${succeeded.length} 个动作`,
    failed.length ? `${failed.length} 个动作失败` : "所有核心动作都已处理完成",
  ];

  if (summary.executionStatus === "ready_to_go") {
    lines.push("当前方案已达到可直接出发状态");
  } else if (blockingFailed.length > 0) {
    lines.push("当前还有核心步骤未锁定，暂时不能按原计划直接出发");
  }

  if (mealFailed.length > 0) {
    lines.push("餐厅环节存在失败，需要先处理用餐安排");
  }

  if (activityFailed.length > 0) {
    lines.push("活动环节存在失败，需要先确认主活动名额或票务");
  }

  if (addonFailed.length > 0 && blockingFailed.length === 0) {
    lines.push("失败主要集中在附加项，主计划仍可继续推进");
  }

  if (summary.blockingIssues.length) {
    lines.push(...summary.blockingIssues.slice(0, 3));
  }

  if (summary.degradedExperienceNotes.length) {
    lines.push(...summary.degradedExperienceNotes.slice(0, 2));
  }

  return lines;
}

function buildOutcomeMessage(summary: {
  executionStatus: ExecutionSummary["executionStatus"];
  actions: ExecutionAction[];
  blockingIssues: string[];
  degradedExperienceNotes: string[];
}): string {
  const failed = summary.actions.filter((action) => action.status === "failed");
  const blockingFailed = failed.filter((action) => action.blocking);
  const addonOnlyFailure = failed.length > 0 && blockingFailed.length === 0 && failed.every((action) => action.actionType === "order_addon");

  switch (summary.executionStatus) {
    case "ready_to_go":
      return summary.degradedExperienceNotes.length
        ? `核心动作已完成，可以出发；但仍有体验降级项：${summary.degradedExperienceNotes[0]}`
        : "主要预订和分享动作都已提交完成，可以直接把行程发给同行人。";
    case "partially_ready":
      if (addonOnlyFailure) {
        return "主计划已经锁定完成，可以按原计划出发；当前失败只影响附加项。";
      }
      return "大部分动作已完成，核心行程可执行，但有部分非阻塞项未达成。";
    case "needs_attention":
      return summary.blockingIssues.length
        ? `还有关键动作需要处理，当前不能直接出发：${summary.blockingIssues[0]}`
        : "还有关键动作需要处理后再出发。";
    case "failed":
      return "关键预订未完成，当前方案还不能直接出发。";
  }
}

function buildNextSteps(summary: {
  executionStatus: ExecutionSummary["executionStatus"];
  actions: ExecutionAction[];
  departureAdvice: string[];
}): string[] {
  const failed = summary.actions.filter((action) => action.status === "failed");
  const blockingFailed = failed.filter((action) => action.blocking);
  const nextSteps: string[] = [...summary.departureAdvice];

  if (failed.some((action) => action.actionType === "order_addon")) {
    nextSteps.push("如需附加服务，建议改用其他商家或去掉失败的 add-on 后重试。");
  }

  if (failed.some((action) => action.actionType === "reserve_restaurant" || action.actionType === "join_waitlist")) {
    nextSteps.push("餐厅环节有异常，建议优先切换到 fallback 方案或提前电话确认。");
  }

  if (failed.some((action) => action.actionType === "book_activity" || action.actionType === "hold_activity_slot")) {
    nextSteps.push("活动预订未完全成功，建议先确认名额再出发。");
  }

  if (summary.executionStatus === "ready_to_go") {
    nextSteps.push("直接把分享文案发给同行人即可。");
  } else if (blockingFailed.length > 0) {
    nextSteps.push("你也可以直接改时间、地点、人数或偏好，我会基于当前会话重新规划。");
    nextSteps.push("如果只是想换一版方案，可以直接说换一个方案或改需求后重试。");
  } else if (failed.length > 0) {
    nextSteps.push("如果不在意失败的附加项，可以直接按主计划出发。");
  }

  return Array.from(new Set(nextSteps));
}

function resolveSelectedAddOns(storedAddOns: ExecutionSummary["selectedAddOns"], selectedAddOns: string[]) {
  if (selectedAddOns.length > 0) {
    return {
      addOns: selectedAddOns,
      usedRecommendedAddOns: false,
    };
  }

  return {
    addOns: storedAddOns,
    usedRecommendedAddOns: storedAddOns.length > 0,
  };
}

function buildActivitySearchText(
  activityStep: ReturnType<typeof getPlanTargets>["activityStep"],
  activity?: Awaited<ReturnType<ReturnType<typeof getOutingProvider>["getActivity"]>>,
): string {
  return [
    activityStep.targetName,
    ...(activityStep.notes ?? []),
    activity?.name,
    activity?.type,
    ...(activity?.ambienceTags ?? []),
  ]
    .filter(Boolean)
    .join(" ");
}

function isMovieLikeActivity(
  activityStep: ReturnType<typeof getPlanTargets>["activityStep"],
  activity?: Awaited<ReturnType<ReturnType<typeof getOutingProvider>["getActivity"]>>,
): boolean {
  return /(电影|影院|cinema|movie)/iu.test(buildActivitySearchText(activityStep, activity));
}

function isPerformanceLikeActivity(
  activityStep: ReturnType<typeof getPlanTargets>["activityStep"],
  activity?: Awaited<ReturnType<ReturnType<typeof getOutingProvider>["getActivity"]>>,
): boolean {
  if (isMovieLikeActivity(activityStep, activity)) {
    return false;
  }

  return /(剧场|演出|音乐会|话剧|theatre|theater|performance|livehouse)/iu.test(buildActivitySearchText(activityStep, activity));
}

function isVenueVisitLikeActivity(
  activityStep: ReturnType<typeof getPlanTargets>["activityStep"],
  activity?: Awaited<ReturnType<ReturnType<typeof getOutingProvider>["getActivity"]>>,
): boolean {
  const text = buildActivitySearchText(activityStep, activity);
  return /(博物馆|美术馆|展览|科技馆|museum|gallery|exhibition)/iu.test(text)
    && !isMovieLikeActivity(activityStep, activity)
    && !isPerformanceLikeActivity(activityStep, activity);
}

function isKtvLikeActivity(
  activityStep: ReturnType<typeof getPlanTargets>["activityStep"],
  activity?: Awaited<ReturnType<ReturnType<typeof getOutingProvider>["getActivity"]>>,
): boolean {
  const text = buildActivitySearchText(activityStep, activity);
  return /(KTV|ktv|唱歌|包厢)/u.test(text);
}

function buildMovieTicketSummary(
  planId: string,
  activityStep: ReturnType<typeof getPlanTargets>["activityStep"],
  activity?: Awaited<ReturnType<ReturnType<typeof getOutingProvider>["getActivity"]>>,
): MovieTicketSummary | undefined {
  if (!isMovieLikeActivity(activityStep, activity)) {
    return undefined;
  }

  const aggregate = getLifecycleAggregateByPlanId(planId);
  const ticketCount = (aggregate?.intent?.groupProfile.adults ?? 0) + (aggregate?.intent?.groupProfile.children ?? 0);

  return {
    venueName: activityStep.targetName,
    mockShowTime: activityStep.startTime,
    ticketCount: Math.max(ticketCount, 1),
    arrivalHint: "建议开场前 15 分钟到场取票或检票",
  };
}

function buildPerformanceTicketSummary(
  planId: string,
  activityStep: ReturnType<typeof getPlanTargets>["activityStep"],
  activity?: Awaited<ReturnType<ReturnType<typeof getOutingProvider>["getActivity"]>>,
): PerformanceTicketSummary | undefined {
  if (!isPerformanceLikeActivity(activityStep, activity)) {
    return undefined;
  }

  const aggregate = getLifecycleAggregateByPlanId(planId);
  const ticketCount = (aggregate?.intent?.groupProfile.adults ?? 0) + (aggregate?.intent?.groupProfile.children ?? 0);

  return {
    venueName: activityStep.targetName,
    mockShowTime: activityStep.startTime,
    ticketCount: Math.max(ticketCount, 1),
    arrivalHint: "建议开场前 20 分钟到场检票",
  };
}

function buildVenueVisitSummary(
  planId: string,
  activityStep: ReturnType<typeof getPlanTargets>["activityStep"],
  activity?: Awaited<ReturnType<ReturnType<typeof getOutingProvider>["getActivity"]>>,
): VenueVisitSummary | undefined {
  if (!isVenueVisitLikeActivity(activityStep, activity)) {
    return undefined;
  }

  const aggregate = getLifecycleAggregateByPlanId(planId);
  const visitorCount = (aggregate?.intent?.groupProfile.adults ?? 0) + (aggregate?.intent?.groupProfile.children ?? 0);

  return {
    venueName: activityStep.targetName,
    mockEntryWindow: activityStep.startTime,
    visitorCount: Math.max(visitorCount, 1),
    entryHint: "建议提前 10 分钟到场核验预约信息",
  };
}

function resolveKtvRoomType(partySize: number): string {
  if (partySize <= 2) {
    return "小包";
  }
  if (partySize <= 6) {
    return "中包";
  }
  return "大包";
}

function buildKtvBookingSummary(
  planId: string,
  activityStep: ReturnType<typeof getPlanTargets>["activityStep"],
  activity?: Awaited<ReturnType<ReturnType<typeof getOutingProvider>["getActivity"]>>,
): KtvBookingSummary | undefined {
  if (!isKtvLikeActivity(activityStep, activity)) {
    return undefined;
  }

  const aggregate = getLifecycleAggregateByPlanId(planId);
  const partySize = (aggregate?.intent?.groupProfile.adults ?? 0) + (aggregate?.intent?.groupProfile.children ?? 0);
  const safePartySize = Math.max(partySize, 1);
  const roomType = resolveKtvRoomType(safePartySize);

  return {
    venueName: activityStep.targetName,
    mockRoomWindow: `${activityStep.startTime}-${activityStep.endTime}`,
    roomType,
    partySizeHint: `当前 ${safePartySize} 人，适合${roomType}`,
    arrivalHint: "建议提前 10 分钟到店确认包厢与时段",
  };
}

function buildRestaurantBookingSummary(
  planId: string,
  mealStep: ReturnType<typeof getPlanTargets>["mealStep"],
  actions: ExecutionAction[],
): RestaurantBookingSummary {
  const aggregate = getLifecycleAggregateByPlanId(planId);
  const partySize = (aggregate?.intent?.groupProfile.adults ?? 0) + (aggregate?.intent?.groupProfile.children ?? 0);
  const joinedQueue = actions.some((action) => action.actionType === "join_waitlist" && action.status === "succeeded");

  return {
    venueName: mealStep.targetName,
    mockArrivalTime: mealStep.startTime,
    partySize: Math.max(partySize, 1),
    arrivalHint: joinedQueue
      ? "已加入队列，建议到店前再确认当前叫号进度"
      : "建议按预订时间前后 10-15 分钟内到店",
  };
}

function summarizeExecution(actions: ExecutionAction[], storedPlan: ReturnType<typeof getPlanTargets>["stored"]["plan"]) {
  const failedBlocking = actions.filter((action) => action.status === "failed" && action.blocking);
  const failedDegraded = actions.filter((action) => action.status === "failed" && !action.blocking);
  const degradedExperienceNotes = failedDegraded.map((action) => action.failureReason ?? action.message);
  const blockingIssues = failedBlocking.map((action) => action.failureReason ?? action.message);
  const coreReady = failedBlocking.length === 0;

  const executionStatus: ExecutionSummary["executionStatus"] = !coreReady
    ? "needs_attention"
    : failedDegraded.length > 0
      ? "partially_ready"
      : "ready_to_go";

  const departureAdvice = coreReady
    ? [
        `按计划在 ${storedPlan.steps[0]?.startTime ?? "出发时间"} 左右出发即可。`,
        "出发前再看一次排队和到店情况。",
      ]
    : ["先补齐失败的关键预订，再决定是否按原计划出发。"];

  return {
    executionStatus,
    readyToGo: coreReady,
    blockingIssues,
    degradedExperienceNotes,
    departureAdvice,
  };
}

export async function confirmPlan(planId: string, selectedAddOns: string[] = []): Promise<ExecutionSummary> {
  logEvent({
    component: "executor",
    eventType: "cli.command",
    planId,
    payload: {
      command: "confirm",
      selectedAddOns,
    },
  });

  try {
    ensurePlanApprovedForExecution(planId);
  } catch (error) {
    if (error instanceof ExecutionGateError) {
      logExecutionGateBlocked(error);
    }
    throw error;
  }

  selectPlan(planId);
  markPlanConfirmed(planId);
  markBookingInProgress(planId);

  const { stored, activityStep, mealStep } = getPlanTargets(planId);
  const provider = getOutingProvider();
  const restaurantAvailability = await provider.getRestaurantAvailability(mealStep.targetId);
  const activity = await provider.getActivity(activityStep.targetId);

  const { addOns, usedRecommendedAddOns } = resolveSelectedAddOns(stored.plan.recommendedAddOns, selectedAddOns);
  const actions: ExecutionAction[] = [];

  if (restaurantAvailability?.queueRequired) {
    actions.push(
      await runProviderAction(
        "join_waitlist",
        planId,
        restaurantAvailability.referenceId,
        mealStep.targetName,
        "Restaurant waitlist join failed.",
      ),
    );
  }

  const reserveAction = await reserveRestaurant(planId, mealStep.targetId);
  actions.push({
    ...reserveAction,
    message: buildActionMessage("reserve_restaurant", reserveAction.status === "succeeded", mealStep.targetName),
  });

  if (activity?.bookingRequired) {
    actions.push(
      await runProviderAction(
        "hold_activity_slot",
        planId,
        activity.activityId,
        activityStep.targetName,
        "Activity slot hold failed.",
      ),
    );
  }

  const bookAction = await bookActivity(planId, activityStep.targetId);
  actions.push({
    ...bookAction,
    message: buildActionMessage("book_activity", bookAction.status === "succeeded", activityStep.targetName),
  });

  const executionState = summarizeExecution(actions, stored.plan);

  const addonActions = executionState.readyToGo ? await Promise.all(addOns.map((addon) => orderAddon(planId, addon))) : [];
  actions.push(
    ...addonActions.map((action, index) => ({
      ...action,
      message: action.message || buildActionMessage("order_addon", action.status === "succeeded", addOns[index] ?? "addon"),
    })),
  );

  actions.push(await runProviderAction("send_share", planId, stored.plan.planId, stored.plan.title, "Plan share handoff failed."));

  const finalState = summarizeExecution(actions, stored.plan);
  const movieTicketSummary = bookAction.status === "succeeded" ? buildMovieTicketSummary(planId, activityStep, activity) : undefined;
  const performanceTicketSummary = bookAction.status === "succeeded"
    ? buildPerformanceTicketSummary(planId, activityStep, activity)
    : undefined;
  const venueVisitSummary = bookAction.status === "succeeded" ? buildVenueVisitSummary(planId, activityStep, activity) : undefined;
  const ktvBookingSummary = bookAction.status === "succeeded" ? buildKtvBookingSummary(planId, activityStep, activity) : undefined;
  const restaurantBookingSummary = reserveAction.status === "succeeded"
    ? buildRestaurantBookingSummary(planId, mealStep, actions)
    : undefined;

  const summary = executionSummarySchema.parse({
    planId,
    actions,
    shareMessage: stored.plan.shareMessage,
    selectedAddOns: addOns,
    usedRecommendedAddOns,
    executionStatus: finalState.executionStatus,
    readyToGo: finalState.readyToGo,
    blockingIssues: finalState.blockingIssues,
    degradedExperienceNotes: finalState.degradedExperienceNotes,
    departureAdvice: finalState.departureAdvice,
    receiptSummary: buildReceiptSummary({ ...finalState, actions }),
    outcomeMessage: buildOutcomeMessage({ ...finalState, actions }),
    nextSteps: buildNextSteps({ ...finalState, actions }),
    movieTicketSummary,
    performanceTicketSummary,
    venueVisitSummary,
    ktvBookingSummary,
    restaurantBookingSummary,
  });

  saveExecution(planId, summary, {
    requestId: stored.requestId,
    plan: stored.plan,
    confirmedAt: stored.confirmedAt,
  });
  finalizeExecution(planId, summary);
  logEvent({
    component: "executor",
    eventType: "execution.summary",
    requestId: stored.requestId,
    planId,
    payload: {
      executionStatus: summary.executionStatus,
      readyToGo: summary.readyToGo,
      usedRecommendedAddOns,
      selectedAddOns: addOns,
      actionTypes: actions.map((action) => action.actionType),
      failedActions: actions.filter((action) => action.status === "failed").map((action) => action.actionType),
      receiptSummary: summary.receiptSummary,
    },
  });
  return summary;
}
