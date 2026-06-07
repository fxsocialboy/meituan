import { randomUUID } from "node:crypto";

import {
  appendTripEvent,
  getLifecycleAggregateByPlanId,
  getLifecycleAggregateByRequestId,
  saveFeedback,
  savePreferenceSnapshot,
  setCurrentConversation,
  updateLifecycleByPlanId,
  updateLifecycleByRequestId,
} from "./plan-store.js";
import { buildPreferenceSummary } from "./preference-engine.js";
import { logEvent } from "./logger.js";
import { type ExecutionSummary } from "../domain/execution.js";
import { type LifecycleState, type RequestLifecycleAggregate, type TripEventType, type TripFeedback } from "../domain/lifecycle.js";

function touchState(current: RequestLifecycleAggregate, lifecycleState: LifecycleState, lastError?: string): RequestLifecycleAggregate {
  return {
    ...current,
    lifecycleState,
    updatedAt: new Date().toISOString(),
    lastError,
  };
}

function logLifecycleTransition(component: string, aggregate: RequestLifecycleAggregate, payload: Record<string, unknown>) {
  logEvent({
    component,
    eventType: "lifecycle.transition",
    requestId: aggregate.requestId,
    planId: aggregate.confirmedPlanId ?? aggregate.selectedPlanId,
    payload: {
      lifecycleState: aggregate.lifecycleState,
      selectedPlanId: aggregate.selectedPlanId,
      confirmedPlanId: aggregate.confirmedPlanId,
      ...payload,
    },
  });
}

function deriveExecutionLifecycleState(summary: ExecutionSummary): LifecycleState {
  switch (summary.executionStatus) {
    case "ready_to_go":
      return "ready_to_go";
    case "partially_ready":
    case "needs_attention":
      return "attention_needed";
    case "failed":
      return "failed";
  }
}

export function selectPlan(planId: string): RequestLifecycleAggregate {
  const aggregate = updateLifecycleByPlanId(planId, (current) => ({
    ...touchState(current, "selected"),
    selectedPlanId: planId,
  }));
  setCurrentConversation({ requestId: aggregate.requestId, planId });
  logLifecycleTransition("lifecycle-service", aggregate, { cause: "selectPlan" });
  return aggregate;
}

export function markPlanConfirmed(planId: string): RequestLifecycleAggregate {
  const aggregate = updateLifecycleByPlanId(planId, (current) => ({
    ...touchState(current, "confirmed"),
    selectedPlanId: current.selectedPlanId ?? planId,
    confirmedPlanId: planId,
    confirmedAt: current.confirmedAt ?? new Date().toISOString(),
  }));
  setCurrentConversation({ requestId: aggregate.requestId, planId });
  logLifecycleTransition("lifecycle-service", aggregate, { cause: "markPlanConfirmed" });
  return aggregate;
}

export function markBookingInProgress(planId: string): RequestLifecycleAggregate {
  const aggregate = updateLifecycleByPlanId(planId, (current) => ({
    ...touchState(current, "booking_in_progress"),
    selectedPlanId: current.selectedPlanId ?? planId,
    confirmedPlanId: current.confirmedPlanId ?? planId,
    confirmedAt: current.confirmedAt ?? new Date().toISOString(),
  }));
  setCurrentConversation({ requestId: aggregate.requestId, planId });
  logLifecycleTransition("lifecycle-service", aggregate, { cause: "markBookingInProgress" });
  return aggregate;
}

export function finalizeExecution(planId: string, summary: ExecutionSummary): RequestLifecycleAggregate {
  const aggregate = updateLifecycleByPlanId(planId, (current) => ({
    ...touchState(current, deriveExecutionLifecycleState(summary), summary.blockingIssues[0] ?? summary.actions.find((action) => action.status === "failed")?.failureReason),
    selectedPlanId: current.selectedPlanId ?? planId,
    confirmedPlanId: planId,
    confirmedAt: current.confirmedAt ?? new Date().toISOString(),
    executionSummary: summary,
    fallbackReason: summary.readyToGo ? current.fallbackReason : summary.blockingIssues[0] ?? current.fallbackReason,
    securedReservationRefs: summary.actions.flatMap((action) => (action.referenceId ? [action.referenceId] : [])),
  }));
  setCurrentConversation({ requestId: aggregate.requestId, planId });
  logLifecycleTransition("lifecycle-service", aggregate, {
    cause: "finalizeExecution",
    executionStatus: summary.executionStatus,
    readyToGo: summary.readyToGo,
    failedActions: summary.actions.filter((action) => action.status === "failed").map((action) => action.actionType),
  });
  return aggregate;
}

function deriveStateFromEvent(eventType: TripEventType): LifecycleState | undefined {
  switch (eventType) {
    case "departed":
    case "arrived":
    case "activity_started":
    case "meal_started":
      return "in_trip";
    case "completed":
      return "consumed";
    case "cancelled":
      return "cancelled";
    case "issue_reported":
      return undefined;
  }
}

export function trackTripEvent(requestId: string, eventType: TripEventType, note = "", stepId?: string) {
  const aggregate = getLifecycleAggregateByRequestId(requestId);
  if (!aggregate) {
    throw new Error(`Request ${requestId} not found.`);
  }

  const event = {
    eventId: randomUUID(),
    requestId,
    planId: aggregate.confirmedPlanId ?? aggregate.selectedPlanId,
    stepId,
    eventType,
    note,
    createdAt: new Date().toISOString(),
  };

  const updated = appendTripEvent(requestId, event);
  const nextState = deriveStateFromEvent(eventType);
  const result = nextState
    ? updateLifecycleByRequestId(requestId, (current) => ({ ...current, lifecycleState: nextState, updatedAt: event.createdAt }))
    : updated;

  logLifecycleTransition("lifecycle-service", result, {
    cause: "trackTripEvent",
    event,
  });

  return result;
}

function inferNormalizedSignals(feedback: Omit<TripFeedback, "createdAt">): string[] {
  const signals = new Set(feedback.normalizedSignals);

  if (feedback.budgetFit === "over") {
    signals.add("budget_too_high");
  }

  if (feedback.pacingFit === "too_long") {
    signals.add("pace_too_long");
  }

  if (feedback.weatherFit === "bad") {
    signals.add("weather_mismatch");
  }

  if (feedback.mobilityFit === "bad") {
    signals.add("mobility_mismatch");
  }

  if (feedback.wouldReuse) {
    signals.add("prefer_repeat_style");
  }

  for (const liked of feedback.liked) {
    signals.add(`prefer_${liked}`);
  }

  for (const disliked of feedback.disliked) {
    signals.add(`avoid_${disliked}`);
  }

  return Array.from(signals);
}

export function recordFeedback(requestId: string, feedback: Omit<TripFeedback, "createdAt">) {
  const aggregate = getLifecycleAggregateByRequestId(requestId);
  if (!aggregate) {
    throw new Error(`Request ${requestId} not found.`);
  }

  const completedFeedback: TripFeedback = {
    ...feedback,
    normalizedSignals: inferNormalizedSignals(feedback),
    createdAt: new Date().toISOString(),
  };

  const updated = saveFeedback(requestId, completedFeedback);
  const preferenceSnapshot = buildPreferenceSummary([updated]);
  savePreferenceSnapshot(requestId, preferenceSnapshot);

  const result = updateLifecycleByRequestId(requestId, (current) => ({
    ...current,
    lifecycleState: "evaluated",
    feedback: completedFeedback,
    preferenceSnapshot,
    updatedAt: completedFeedback.createdAt,
  }));

  logLifecycleTransition("lifecycle-service", result, {
    cause: "recordFeedback",
    overallRating: completedFeedback.overallRating,
    normalizedSignals: completedFeedback.normalizedSignals,
  });

  return result;
}

export function getLifecycleStatusByRequestId(requestId: string) {
  const aggregate = getLifecycleAggregateByRequestId(requestId);

  if (!aggregate) {
    throw new Error(`Request ${requestId} not found.`);
  }

  return aggregate;
}

export function getLifecycleStatusByPlanId(planId: string) {
  const aggregate = getLifecycleAggregateByPlanId(planId);

  if (!aggregate) {
    throw new Error(`Plan ${planId} not found.`);
  }

  return aggregate;
}
