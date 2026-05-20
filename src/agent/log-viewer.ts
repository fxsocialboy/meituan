import { existsSync, readFileSync } from "node:fs";

import { getEventLogPath, type LogEvent } from "./logger.js";

export type LogViewerFilter = {
  requestId?: string;
  planId?: string;
  eventType?: string;
  component?: string;
  limit?: number;
};

export type RequestLogGroup = {
  requestId: string;
  eventCount: number;
  planIds: string[];
  components: string[];
  eventTypes: string[];
  events: LogEvent[];
};

function matchesFilter(event: LogEvent, filter: LogViewerFilter): boolean {
  if (filter.requestId && event.requestId !== filter.requestId) {
    return false;
  }

  if (filter.planId && event.planId !== filter.planId) {
    return false;
  }

  if (filter.eventType && event.eventType !== filter.eventType) {
    return false;
  }

  if (filter.component && event.component !== filter.component) {
    return false;
  }

  return true;
}

export function readLoggedEvents(): LogEvent[] {
  const logPath = getEventLogPath();

  if (!existsSync(logPath)) {
    return [];
  }

  const raw = readFileSync(logPath, "utf-8").trim();
  if (!raw) {
    return [];
  }

  return raw
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LogEvent);
}

export function buildLogReport(filter: LogViewerFilter = {}) {
  const allEvents = readLoggedEvents();
  const filteredEvents = allEvents.filter((event) => matchesFilter(event, filter));
  const limitedEvents = filter.limit ? filteredEvents.slice(-filter.limit) : filteredEvents;
  const requestGroups = new Map<string, RequestLogGroup>();
  const unscopedEvents: LogEvent[] = [];

  for (const event of limitedEvents) {
    if (!event.requestId) {
      unscopedEvents.push(event);
      continue;
    }

    const current = requestGroups.get(event.requestId);
    if (current) {
      current.events.push(event);
      current.eventCount += 1;
      if (event.planId && !current.planIds.includes(event.planId)) {
        current.planIds.push(event.planId);
      }
      if (!current.components.includes(event.component)) {
        current.components.push(event.component);
      }
      if (!current.eventTypes.includes(event.eventType)) {
        current.eventTypes.push(event.eventType);
      }
      continue;
    }

    requestGroups.set(event.requestId, {
      requestId: event.requestId,
      eventCount: 1,
      planIds: event.planId ? [event.planId] : [],
      components: [event.component],
      eventTypes: [event.eventType],
      events: [event],
    });
  }

  return {
    logPath: getEventLogPath(),
    totalEvents: allEvents.length,
    matchedEvents: limitedEvents.length,
    filters: {
      requestId: filter.requestId,
      planId: filter.planId,
      eventType: filter.eventType,
      component: filter.component,
      limit: filter.limit,
    },
    requests: Array.from(requestGroups.values()),
    unscopedEvents,
  };
}
