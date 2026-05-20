import { logEvent } from "./logger.js";
import { listLifecycleAggregates } from "./plan-store.js";
import { getAgendaProvider } from "../providers/agenda-provider.js";
import { getAgendaProviderConfig } from "../config/env.js";
import {
  agendaPlanningContextSchema,
  agendaSnapshotSchema,
  type AgendaItem,
  type AgendaPlanningContext,
  type AgendaSnapshot,
} from "../domain/agenda.js";
import { type LifecycleState, type RequestLifecycleAggregate } from "../domain/lifecycle.js";

const activeLocalStates = new Set<LifecycleState>([
  "selected",
  "confirmed",
  "booking_in_progress",
  "booked",
  "ready_to_go",
  "attention_needed",
  "in_trip",
]);

function isValidTimeZone(timezone?: string): boolean {
  if (!timezone) {
    return false;
  }

  try {
    Intl.DateTimeFormat("zh-CN", { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function getDayKey(value: string | Date, timezone?: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: isValidTimeZone(timezone) ? timezone : undefined,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(typeof value === "string" ? new Date(value) : value);
}

function isToday(timestamp: string | undefined, timezone?: string): boolean {
  if (!timestamp) {
    return false;
  }

  return getDayKey(timestamp, timezone) === getDayKey(new Date(), timezone);
}

function formatLifecycleStatus(state: LifecycleState): string {
  switch (state) {
    case "selected":
      return "已选中待确认";
    case "confirmed":
      return "已确认待执行";
    case "booking_in_progress":
      return "正在锁定资源";
    case "booked":
      return "资源已锁定";
    case "ready_to_go":
      return "现在可出发";
    case "attention_needed":
      return "仍需处理关键事项";
    case "in_trip":
      return "行程进行中";
    case "consumed":
      return "行程已完成";
    case "evaluated":
      return "已记录反馈";
    case "failed":
      return "执行失败";
    case "cancelled":
      return "已取消";
    case "planned":
      return "已生成方案";
    case "received":
      return "已收到需求";
  }
}

function pickActivePlan(aggregate: RequestLifecycleAggregate) {
  const activePlanId = aggregate.confirmedPlanId ?? aggregate.selectedPlanId;
  return activePlanId ? aggregate.plans.find((plan) => plan.planId === activePlanId) : undefined;
}

function isRelevantLocalAgenda(aggregate: RequestLifecycleAggregate, timezone?: string): boolean {
  if (!activeLocalStates.has(aggregate.lifecycleState)) {
    return false;
  }

  if (aggregate.lifecycleState === "in_trip") {
    return true;
  }

  const latestTripEventAt = aggregate.tripEvents.at(-1)?.createdAt;
  return [aggregate.updatedAt, aggregate.confirmedAt, latestTripEventAt, aggregate.createdAt].some((timestamp) => isToday(timestamp, timezone));
}

function compareStartTime(left?: string, right?: string): number {
  if (!left && !right) {
    return 0;
  }

  if (!left) {
    return 1;
  }

  if (!right) {
    return -1;
  }

  return left.localeCompare(right);
}

function buildLocalAgendaItems(aggregates: RequestLifecycleAggregate[], timezone?: string): AgendaItem[] {
  return aggregates
    .filter((aggregate) => isRelevantLocalAgenda(aggregate, timezone))
    .map((aggregate) => {
      const activePlan = pickActivePlan(aggregate);
      const firstStep = activePlan?.steps[0];
      const lastStep = activePlan?.steps.at(-1);
      const notes = [
        aggregate.intent?.request.location?.displayName,
        aggregate.executionSummary?.outcomeMessage,
        aggregate.fallbackReason,
      ].filter(Boolean) as string[];

      return {
        itemId: aggregate.requestId,
        title: activePlan?.title ?? aggregate.intent?.request.rawText ?? `出游安排 ${aggregate.requestId}`,
        startTimeLabel: firstStep?.startTime ?? aggregate.intent?.request.preferredStartTime,
        endTimeLabel: lastStep?.endTime,
        statusLabel: formatLifecycleStatus(aggregate.lifecycleState),
        source: "local_outing",
        requestId: aggregate.requestId,
        planId: activePlan?.planId,
        notes: notes.slice(0, 2),
      } satisfies AgendaItem;
    })
    .sort((left, right) => compareStartTime(left.startTimeLabel, right.startTimeLabel));
}

function toBusyWindows(items: AgendaItem[]) {
  return items
    .filter((item) => item.startTimeLabel && item.endTimeLabel)
    .map((item) => ({
      startTimeLabel: item.startTimeLabel!,
      endTimeLabel: item.endTimeLabel!,
      title: item.title,
      source: item.source,
    }));
}

export async function getAgendaPlanningContext(): Promise<AgendaPlanningContext> {
  const config = getAgendaProviderConfig();
  const provider = getAgendaProvider();
  const external = await provider.listTodayAgenda();
  const timezone = external.userContext?.timezone;
  const localItems = buildLocalAgendaItems(listLifecycleAggregates(), timezone);
  const externalSourceConfigured = config.mode === "external-api" && Boolean(config.apiUrl);
  const hasReliableAgendaSource = externalSourceConfigured && !external.errorMessage;

  return agendaPlanningContextSchema.parse({
    timezone,
    busyWindows: [...toBusyWindows(external.items), ...toBusyWindows(localItems)].sort((left, right) =>
      left.startTimeLabel.localeCompare(right.startTimeLabel),
    ),
    hasReliableAgendaSource,
  });
}

export async function getTodayAgenda(): Promise<AgendaSnapshot> {
  const config = getAgendaProviderConfig();
  const provider = getAgendaProvider();
  const external = await provider.listTodayAgenda();
  const timezone = external.userContext?.timezone;
  const localItems = buildLocalAgendaItems(listLifecycleAggregates(), timezone);
  const externalSourceConfigured = config.mode === "external-api" && Boolean(config.apiUrl);
  const externalSourceHealthy = externalSourceConfigured && !external.errorMessage;
  const notes: string[] = [];

  if (!externalSourceConfigured) {
    notes.push("当前仅能读取本系统内今天有更新或仍在进行中的 outing 安排，尚未接入个人日历。",
    );
  } else if (external.errorMessage) {
    notes.push(`外部日程源暂时不可用，先返回本地 outing 安排。原因：${external.errorMessage}`);
  }

  if (localItems.length === 0 && external.items.length === 0) {
    notes.unshift("暂未查到今天的安排。");
  }

  const snapshot = agendaSnapshotSchema.parse({
    generatedAt: new Date().toISOString(),
    localItems,
    externalItems: external.items,
    externalSourceConfigured,
    externalSourceHealthy,
    userContext: {
      displayName: external.userContext?.displayName,
      timezone: external.userContext?.timezone,
      todayAgendaSourceAvailable: externalSourceHealthy,
    },
    notes,
  });

  logEvent({
    component: "agenda-service",
    eventType: "agenda.snapshot",
    payload: {
      localCount: snapshot.localItems.length,
      externalCount: snapshot.externalItems.length,
      externalSourceConfigured: snapshot.externalSourceConfigured,
      externalSourceHealthy: snapshot.externalSourceHealthy,
    },
  });

  return snapshot;
}
