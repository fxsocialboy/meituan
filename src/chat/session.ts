import {
  clearCurrentConversation,
  getCurrentConversation,
  getLatestLifecycleAggregate,
  setCurrentConversation,
} from "../agent/plan-store.js";

import { type ClarificationField, type ParsedIntent, type ResolvedLocation } from "../domain/intent.js";

export type ChatMode = "idle" | "clarifying" | "plans_shown" | "editing_plan" | "selected" | "confirmed" | "in_trip";

export type PendingClarificationKind = "missing_info" | "location_consent";

export type ClarificationDraft = {
  seedRequestText: string;
  groupDescription?: string;
  locationDescription?: string;
  timeDescription?: string;
  durationDescription?: string;
  preferenceDescriptions: string[];
  extraNotes: string[];
};

export type PendingClarification = {
  originalUserInput: string;
  lastQuestion: string;
  missingFields: ClarificationField[];
  turnCount: number;
  resumeMode: Exclude<ChatMode, "clarifying">;
  kind?: PendingClarificationKind;
  consentTarget?: "ip_geolocation";
  draft?: ClarificationDraft;
};

export type ChatSessionState = {
  activeRequestId?: string;
  activePlanId?: string;
  lastPresentedPlanIds: string[];
  mode: ChatMode;
  latestIntent?: ParsedIntent;
  latestPlanningInput?: string;
  pendingClarification?: PendingClarification;
  authorizedDeviceLocation?: ResolvedLocation;
  locationConsentState?: "granted" | "denied";
};

function deriveMode(): ChatMode {
  const currentConversation = getCurrentConversation();
  if (!currentConversation?.requestId) {
    return "idle";
  }

  const latest = getLatestLifecycleAggregate();
  if (!latest || latest.requestId !== currentConversation.requestId) {
    return currentConversation.planId ? "selected" : "idle";
  }

  switch (latest.lifecycleState) {
    case "planned":
      return "plans_shown";
    case "selected":
      return "selected";
    case "confirmed":
    case "booking_in_progress":
    case "ready_to_go":
    case "attention_needed":
      return "confirmed";
    case "in_trip":
    case "consumed":
    case "evaluated":
      return "in_trip";
    default:
      return currentConversation.planId ? "selected" : "idle";
  }
}

export function createChatSessionState(): ChatSessionState {
  const currentConversation = getCurrentConversation();
  const latest = getLatestLifecycleAggregate();
  const activeRequestId = currentConversation?.requestId ?? latest?.requestId;
  const activePlanId = currentConversation?.planId ?? latest?.confirmedPlanId ?? latest?.selectedPlanId;

  return {
    activeRequestId,
    activePlanId,
    lastPresentedPlanIds: [],
    mode: activeRequestId ? deriveMode() : "idle",
    latestIntent: latest?.intent,
    latestPlanningInput: latest?.intent?.request.rawText,
    pendingClarification: undefined,
    authorizedDeviceLocation: undefined,
    locationConsentState: undefined,
  };
}

export function setPendingClarification(
  session: ChatSessionState,
  clarification: PendingClarification,
): ChatSessionState {
  session.pendingClarification = clarification;
  session.mode = "clarifying";
  return session;
}

export function clearPendingClarification(session: ChatSessionState): ChatSessionState {
  const clarification = session.pendingClarification;
  session.pendingClarification = undefined;
  if (session.mode === "clarifying") {
    session.mode = clarification?.resumeMode ?? "idle";
  }
  return session;
}

export function setPresentedPlans(session: ChatSessionState, requestId: string, planIds: string[]): ChatSessionState {
  return setPresentedPlansWithContext(session, requestId, planIds);
}

export function setPresentedPlansWithContext(
  session: ChatSessionState,
  requestId: string,
  planIds: string[],
  intent?: ParsedIntent,
  planningInput?: string,
): ChatSessionState {
  session.activeRequestId = requestId;
  session.activePlanId = undefined;
  session.lastPresentedPlanIds = planIds;
  session.mode = "plans_shown";
  session.latestIntent = intent ?? session.latestIntent;
  session.latestPlanningInput = planningInput ?? intent?.request.rawText ?? session.latestPlanningInput;
  session.pendingClarification = undefined;
  setCurrentConversation({ requestId });
  return session;
}

export function markEditingPlan(session: ChatSessionState): ChatSessionState {
  session.lastPresentedPlanIds = session.lastPresentedPlanIds;
  session.mode = "editing_plan";
  return session;
}

export function setLatestPlanningContext(
  session: ChatSessionState,
  planningInput: string,
  intent?: ParsedIntent,
): ChatSessionState {
  session.latestPlanningInput = planningInput;
  session.latestIntent = intent ?? session.latestIntent;
  return session;
}

export function setActivePlan(session: ChatSessionState, planId: string): ChatSessionState {
  const requestId = session.activeRequestId ?? getCurrentConversation()?.requestId;
  if (!requestId) {
    throw new Error("No active request in session.");
  }

  session.activeRequestId = requestId;
  session.activePlanId = planId;
  session.pendingClarification = undefined;
  session.mode = session.mode === "in_trip" ? "in_trip" : "selected";
  setCurrentConversation({ requestId, planId });
  return session;
}

export function markConfirmed(session: ChatSessionState): ChatSessionState {
  if (!session.activeRequestId) {
    throw new Error("No active request in session.");
  }

  session.pendingClarification = undefined;
  session.mode = "confirmed";
  setCurrentConversation({
    requestId: session.activeRequestId,
    planId: session.activePlanId,
  });
  return session;
}

export function markInTrip(session: ChatSessionState): ChatSessionState {
  if (!session.activeRequestId) {
    throw new Error("No active request in session.");
  }

  session.pendingClarification = undefined;
  session.mode = "in_trip";
  setCurrentConversation({
    requestId: session.activeRequestId,
    planId: session.activePlanId,
  });
  return session;
}

export function resetChatSession(session: ChatSessionState): ChatSessionState {
  session.activeRequestId = undefined;
  session.activePlanId = undefined;
  session.lastPresentedPlanIds = [];
  session.latestIntent = undefined;
  session.latestPlanningInput = undefined;
  session.pendingClarification = undefined;
  session.authorizedDeviceLocation = undefined;
  session.locationConsentState = undefined;
  session.mode = "idle";
  clearCurrentConversation();
  return session;
}
