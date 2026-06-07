import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { type ExecutionSummary } from "../domain/execution.js";
import {
  requestLifecycleAggregateSchema,
  type LifecycleState,
  type RequestLifecycleAggregate,
  type TripFeedback,
  type TripEvent,
} from "../domain/lifecycle.js";
import { type ParsedIntent } from "../domain/intent.js";
import { type PlanCandidate } from "../domain/itinerary.js";
import { planJudgementSchema, type PlanJudgement } from "../domain/plan-judgement.js";
import { type PlanningCycleRecord } from "../domain/planning-cycle.js";
import { logEvent } from "./logger.js";

const storeSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const storePath = resolve(process.cwd(), ".claude", "tmp", `outing-plan-store${storeSuffix}.json`);

type StoredPlan = {
  requestId: string;
  plan: PlanCandidate;
  confirmedAt?: string;
  executionSummary?: ExecutionSummary;
  lifecycleState?: LifecycleState;
};

type LegacyStoreShape = Record<string, StoredPlan>;

type CurrentConversation = {
  requestId?: string;
  planId?: string;
  updatedAt?: string;
};

type StoreShape = {
  requests: Record<string, RequestLifecycleAggregate>;
  currentConversation?: CurrentConversation;
};

function ensureStoreDir(): void {
  const dir = dirname(storePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

function createEmptyStore(): StoreShape {
  return { requests: {}, currentConversation: undefined };
}

function dedupePlans(plans: PlanCandidate[]): PlanCandidate[] {
  const planMap = new Map(plans.map((plan) => [plan.planId, plan]));
  return Array.from(planMap.values());
}

function stateRank(state: LifecycleState): number {
  switch (state) {
    case "received":
      return 0;
    case "planned":
      return 1;
    case "selected":
      return 2;
    case "confirmed":
      return 3;
    case "booking_in_progress":
      return 4;
    case "attention_needed":
      return 5;
    case "booked":
      return 6;
    case "ready_to_go":
      return 7;
    case "in_trip":
      return 8;
    case "consumed":
      return 9;
    case "evaluated":
      return 10;
    case "failed":
      return 11;
    case "cancelled":
      return 12;
    default:
      return 0;
  }
}

function pickLaterState(left: LifecycleState, right: LifecycleState): LifecycleState {
  return stateRank(left) >= stateRank(right) ? left : right;
}

function deriveExecutionState(executionSummary?: ExecutionSummary, confirmedAt?: string): LifecycleState {
  if (executionSummary) {
    switch (executionSummary.executionStatus) {
      case "ready_to_go":
        return "ready_to_go";
      case "partially_ready":
      case "needs_attention":
        return "attention_needed";
      case "failed":
        return "failed";
      default:
        return executionSummary.actions.some((action) => action.status === "failed") ? "failed" : "booked";
    }
  }

  if (confirmedAt) {
    return "confirmed";
  }

  return "planned";
}

function normalizeAggregate(aggregate: RequestLifecycleAggregate): RequestLifecycleAggregate {
  return requestLifecycleAggregateSchema.parse({
    ...aggregate,
    plans: dedupePlans(aggregate.plans),
    planJudgements: aggregate.planJudgements ?? [],
    securedReservationRefs: aggregate.securedReservationRefs ?? [],
  });
}

function normalizeCurrentConversation(currentConversation?: CurrentConversation): CurrentConversation | undefined {
  if (!currentConversation?.requestId && !currentConversation?.planId) {
    return undefined;
  }

  return {
    requestId: currentConversation.requestId,
    planId: currentConversation.planId,
    updatedAt: currentConversation.updatedAt ?? new Date().toISOString(),
  };
}

function migrateLegacyStore(store: LegacyStoreShape): StoreShape {
  const requests: Record<string, RequestLifecycleAggregate> = {};
  const now = new Date().toISOString();

  for (const record of Object.values(store)) {
    const current = requests[record.requestId];
    const derivedState = record.lifecycleState ?? deriveExecutionState(record.executionSummary, record.confirmedAt);

    requests[record.requestId] = normalizeAggregate({
      requestId: record.requestId,
      intent: current?.intent,
      lifecycleState: current ? pickLaterState(current.lifecycleState, derivedState) : derivedState,
      plans: [...(current?.plans ?? []), record.plan],
      planJudgements: current?.planJudgements ?? [],
      planningCycle: current?.planningCycle,
      selectedPlanId: current?.selectedPlanId ?? record.executionSummary?.planId,
      confirmedPlanId: current?.confirmedPlanId ?? record.executionSummary?.planId,
      confirmedAt: current?.confirmedAt ?? record.confirmedAt,
      executionSummary: current?.executionSummary ?? record.executionSummary,
      fallbackReason: current?.fallbackReason,
      securedReservationRefs:
        current?.securedReservationRefs ??
        record.executionSummary?.actions.flatMap((action) => (action.referenceId ? [action.referenceId] : [])) ??
        [],
      tripEvents: current?.tripEvents ?? [],
      feedback: current?.feedback,
      preferenceSnapshot: current?.preferenceSnapshot,
      createdAt: current?.createdAt ?? record.confirmedAt ?? now,
      updatedAt: now,
      lastError: current?.lastError,
    });
  }

  return { requests, currentConversation: undefined };
}

function readStore(): StoreShape {
  ensureStoreDir();

  if (!existsSync(storePath)) {
    const store = createEmptyStore();
    logEvent({
      component: "plan-store",
      eventType: "store.read",
      payload: {
        storePath,
        exists: false,
        requestCount: 0,
      },
    });
    return store;
  }

  const raw = readFileSync(storePath, "utf-8");
  if (!raw) {
    const store = createEmptyStore();
    logEvent({
      component: "plan-store",
      eventType: "store.read",
      payload: {
        storePath,
        exists: true,
        requestCount: 0,
        emptyFile: true,
      },
    });
    return store;
  }

  const parsed = JSON.parse(raw) as StoreShape | LegacyStoreShape;
  if ("requests" in parsed) {
    const store = {
      requests: Object.fromEntries(
        Object.entries(parsed.requests).map(([requestId, aggregate]) => [requestId, normalizeAggregate(aggregate)]),
      ),
      currentConversation: normalizeCurrentConversation(parsed.currentConversation),
    };
    logEvent({
      component: "plan-store",
      eventType: "store.read",
      payload: {
        storePath,
        exists: true,
        requestCount: Object.keys(store.requests).length,
      },
    });
    return store;
  }

  const migrated = migrateLegacyStore(parsed);
  logEvent({
    component: "plan-store",
    eventType: "store.migration",
    payload: {
      storePath,
      requestCount: Object.keys(migrated.requests).length,
      sourceShape: "legacy-plan-map",
    },
  });
  return migrated;
}

function writeStore(store: StoreShape): void {
  ensureStoreDir();
  writeFileSync(storePath, JSON.stringify(store, null, 2));
  logEvent({
    component: "plan-store",
    eventType: "store.write",
    payload: {
      storePath,
      requestCount: Object.keys(store.requests).length,
    },
  });
}

function findAggregateByPlanId(store: StoreShape, planId: string): RequestLifecycleAggregate | undefined {
  return Object.values(store.requests).find((aggregate) => aggregate.plans.some((plan) => plan.planId === planId));
}

function upsertAggregate(requestId: string, updater: (current?: RequestLifecycleAggregate) => RequestLifecycleAggregate): RequestLifecycleAggregate {
  const store = readStore();
  const updated = normalizeAggregate(updater(store.requests[requestId]));
  store.requests[requestId] = updated;
  writeStore(store);
  return updated;
}

function updateAggregateByPlanId(
  planId: string,
  updater: (current: RequestLifecycleAggregate, plan: PlanCandidate) => RequestLifecycleAggregate,
): RequestLifecycleAggregate {
  const store = readStore();
  const current = findAggregateByPlanId(store, planId);

  if (!current) {
    throw new Error(`Plan ${planId} not found.`);
  }

  const plan = current.plans.find((candidate) => candidate.planId === planId);
  if (!plan) {
    throw new Error(`Plan ${planId} not found.`);
  }

  const updated = normalizeAggregate(updater(current, plan));
  store.requests[current.requestId] = updated;
  writeStore(store);
  return updated;
}

export function createRequestId(): string {
  return randomUUID();
}

export function listLifecycleAggregates(): RequestLifecycleAggregate[] {
  return Object.values(readStore().requests).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function getLatestLifecycleAggregate(): RequestLifecycleAggregate | undefined {
  return listLifecycleAggregates()[0];
}

export function getCurrentConversation(): CurrentConversation | undefined {
  return normalizeCurrentConversation(readStore().currentConversation);
}

export function setCurrentConversation(currentConversation: { requestId: string; planId?: string }): CurrentConversation {
  const store = readStore();
  const nextCurrentConversation = normalizeCurrentConversation({
    ...currentConversation,
    updatedAt: new Date().toISOString(),
  });
  store.currentConversation = nextCurrentConversation;
  writeStore(store);
  return nextCurrentConversation!;
}

export function clearCurrentConversation(): void {
  const store = readStore();
  store.currentConversation = undefined;
  writeStore(store);
}

export function getLifecycleAggregateByRequestId(requestId: string): RequestLifecycleAggregate | undefined {
  return readStore().requests[requestId];
}

export function getLifecycleAggregateByPlanId(planId: string): RequestLifecycleAggregate | undefined {
  return findAggregateByPlanId(readStore(), planId);
}

export function savePlans(intent: ParsedIntent, plans: PlanCandidate[]): RequestLifecycleAggregate {
  const now = new Date().toISOString();
  const aggregate = upsertAggregate(intent.request.requestId, (current) => ({
    requestId: intent.request.requestId,
    intent,
    lifecycleState: current?.lifecycleState === "evaluated" ? current.lifecycleState : "planned",
    plans,
    planJudgements: current?.planJudgements ?? [],
    planningCycle: current?.planningCycle,
    selectedPlanId: current?.selectedPlanId,
    confirmedPlanId: current?.confirmedPlanId,
    confirmedAt: current?.confirmedAt,
    executionSummary: current?.executionSummary,
    fallbackReason: current?.fallbackReason,
    securedReservationRefs: current?.securedReservationRefs ?? [],
    tripEvents: current?.tripEvents ?? [],
    feedback: current?.feedback,
    preferenceSnapshot: current?.preferenceSnapshot,
    createdAt: current?.createdAt ?? now,
    updatedAt: now,
    lastError: undefined,
  }));
  setCurrentConversation({
    requestId: intent.request.requestId,
    planId: aggregate.selectedPlanId,
  });

  logEvent({
    component: "plan-store",
    eventType: "lifecycle.transition",
    requestId: intent.request.requestId,
    payload: {
      lifecycleState: aggregate.lifecycleState,
      planIds: plans.map((plan) => plan.planId),
    },
  });

  return aggregate;
}

function normalizePlanJudgementsForStorage(planJudgements: PlanJudgement[]): PlanJudgement[] {
  return planJudgements.map((judgement) =>
    planJudgementSchema.parse({
      ...judgement,
      dimensionScores: judgement.dimensionScores?.length
        ? judgement.dimensionScores
        : [
            {
              key: "constraint_satisfaction",
              label: "Constraint Satisfaction",
              score: judgement.totalScore ?? 0,
              weightedScore: judgement.totalScore ?? 0,
              weight: 1,
              reasons: [],
              blocking: judgement.decision !== "pass",
            },
          ],
    }));
}

export function savePlanningReview(
  requestId: string,
  planningCycle: PlanningCycleRecord,
  planJudgements: PlanJudgement[],
): RequestLifecycleAggregate {
  const now = new Date().toISOString();
  const aggregate = upsertAggregate(requestId, (current) => {
    const normalizedPlanJudgements = normalizePlanJudgementsForStorage(planJudgements);
    return {
      requestId,
      intent: current?.intent,
      lifecycleState: current?.lifecycleState ?? "planned",
      plans: current?.plans ?? [],
      planJudgements: normalizedPlanJudgements,
      planningCycle,
      selectedPlanId: current?.selectedPlanId,
      confirmedPlanId: current?.confirmedPlanId,
      confirmedAt: current?.confirmedAt,
      executionSummary: current?.executionSummary,
      fallbackReason: current?.fallbackReason,
      securedReservationRefs: current?.securedReservationRefs ?? [],
      tripEvents: current?.tripEvents ?? [],
      feedback: current?.feedback,
      preferenceSnapshot: current?.preferenceSnapshot,
      createdAt: current?.createdAt ?? now,
      updatedAt: new Date().toISOString(),
      lastError: current?.lastError,
    };
  });

  logEvent({
    component: "plan-store",
    eventType: "planning.review_saved",
    requestId,
    planId: planningCycle.approvedPlanId,
    payload: {
      cycleId: planningCycle.cycleId,
      cycleStatus: planningCycle.status,
      approvedPlanId: planningCycle.approvedPlanId,
      judgedPlanIds: aggregate.planJudgements.map((item) => item.planId),
    },
  });

  return aggregate;
}

export function setCurrentPlanId(planId: string): CurrentConversation {
  const aggregate = getLifecycleAggregateByPlanId(planId);
  if (!aggregate) {
    throw new Error(`Plan ${planId} not found.`);
  }

  return setCurrentConversation({
    requestId: aggregate.requestId,
    planId,
  });
}

export function getStoredPlan(planId: string): StoredPlan | undefined {
  const aggregate = getLifecycleAggregateByPlanId(planId);
  const plan = aggregate?.plans.find((candidate) => candidate.planId === planId);

  if (!aggregate || !plan) {
    return undefined;
  }

  return {
    requestId: aggregate.requestId,
    plan,
    confirmedAt: aggregate.confirmedAt,
    executionSummary: aggregate.executionSummary,
    lifecycleState: aggregate.lifecycleState,
  };
}

export function updateLifecycleByRequestId(
  requestId: string,
  updater: (current: RequestLifecycleAggregate) => RequestLifecycleAggregate,
): RequestLifecycleAggregate {
  const current = getLifecycleAggregateByRequestId(requestId);
  if (!current) {
    throw new Error(`Request ${requestId} not found.`);
  }

  return upsertAggregate(requestId, () => updater(current));
}

export function updateLifecycleByPlanId(
  planId: string,
  updater: (current: RequestLifecycleAggregate, plan: PlanCandidate) => RequestLifecycleAggregate,
): RequestLifecycleAggregate {
  return updateAggregateByPlanId(planId, updater);
}

export function saveExecution(
  planId: string,
  executionSummary: ExecutionSummary,
  existingPlan?: { requestId: string; plan: PlanCandidate; confirmedAt?: string },
): void {
  try {
    const aggregate = updateAggregateByPlanId(planId, (current) => ({
      ...current,
      selectedPlanId: current.selectedPlanId ?? planId,
      confirmedPlanId: planId,
      confirmedAt: current.confirmedAt ?? existingPlan?.confirmedAt ?? new Date().toISOString(),
      executionSummary,
      lifecycleState: deriveExecutionState(executionSummary, current.confirmedAt ?? existingPlan?.confirmedAt),
      securedReservationRefs: executionSummary.actions.flatMap((action) => (action.referenceId ? [action.referenceId] : [])),
      updatedAt: new Date().toISOString(),
      lastError: executionSummary.actions.find((action) => action.status === "failed")?.failureReason,
    }));
    logEvent({
      component: "plan-store",
      eventType: "execution.summary",
      requestId: aggregate.requestId,
      planId,
      payload: {
        lifecycleState: aggregate.lifecycleState,
        actions: executionSummary.actions,
        receiptSummary: executionSummary.receiptSummary,
      },
    });
  } catch (error) {
    if (!existingPlan) {
      throw error;
    }

    const now = new Date().toISOString();
    const aggregate = upsertAggregate(existingPlan.requestId, (current) => ({
      requestId: existingPlan.requestId,
      intent: current?.intent,
      lifecycleState: deriveExecutionState(executionSummary, existingPlan.confirmedAt ?? now),
      plans: dedupePlans([...(current?.plans ?? []), existingPlan.plan]),
      planJudgements: current?.planJudgements ?? [],
      planningCycle: current?.planningCycle,
      selectedPlanId: current?.selectedPlanId ?? planId,
      confirmedPlanId: planId,
      confirmedAt: existingPlan.confirmedAt ?? now,
      executionSummary,
      fallbackReason: current?.fallbackReason,
      securedReservationRefs: executionSummary.actions.flatMap((action) => (action.referenceId ? [action.referenceId] : [])),
      tripEvents: current?.tripEvents ?? [],
      feedback: current?.feedback,
      preferenceSnapshot: current?.preferenceSnapshot,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
      lastError: executionSummary.actions.find((action) => action.status === "failed")?.failureReason,
    }));
    logEvent({
      component: "plan-store",
      eventType: "execution.summary",
      requestId: aggregate.requestId,
      planId,
      payload: {
        lifecycleState: aggregate.lifecycleState,
        actions: executionSummary.actions,
        receiptSummary: executionSummary.receiptSummary,
        recoveredFromMissingPlan: true,
      },
    });
  }
}

export function appendTripEvent(requestId: string, event: TripEvent): RequestLifecycleAggregate {
  const aggregate = updateLifecycleByRequestId(requestId, (current) => ({
    ...current,
    tripEvents: [...current.tripEvents, event],
    updatedAt: event.createdAt,
  }));

  logEvent({
    component: "plan-store",
    eventType: "store.write",
    requestId,
    planId: event.planId,
    payload: {
      operation: "appendTripEvent",
      event,
    },
  });

  return aggregate;
}

export function saveFeedback(requestId: string, feedback: TripFeedback): RequestLifecycleAggregate {
  const aggregate = updateLifecycleByRequestId(requestId, (current) => ({
    ...current,
    feedback,
    updatedAt: feedback.createdAt,
  }));

  logEvent({
    component: "plan-store",
    eventType: "feedback.recorded",
    requestId,
    planId: feedback.planId,
    payload: {
      feedback,
    },
  });

  return aggregate;
}

export function savePreferenceSnapshot(requestId: string, preferenceSnapshot: RequestLifecycleAggregate["preferenceSnapshot"]) {
  const aggregate = updateLifecycleByRequestId(requestId, (current) => ({
    ...current,
    preferenceSnapshot,
    updatedAt: new Date().toISOString(),
  }));

  logEvent({
    component: "plan-store",
    eventType: "history.preference_snapshot",
    requestId,
    payload: {
      preferenceSnapshot,
    },
  });

  return aggregate;
}
