import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const logSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const logPath = resolve(process.cwd(), ".claude", "tmp", `outing-agent-events${logSuffix}.jsonl`);

export type LogEventType =
  | "cli.command"
  | "llm.request"
  | "llm.response"
  | "llm.error"
  | "llm.retry"
  | "llm.validation_error"
  | "llm.repair_attempt"
  | "llm.unavailable_fallback"
  | "judge.request"
  | "judge.response"
  | "judge.policy_applied"
  | "judge.llm_failed"
  | "judge.plan_failed"
  | "judge.plan_approved"
  | "judge.repair_failed"
  | "judge.degraded_fallback_used"
  | "agent.tool_call"
  | "agent.tool_result"
  | "provider.call"
  | "provider.result"
  | "provider.error"
  | "lifecycle.transition"
  | "execution.summary"
  | "execution.gate_passed"
  | "execution.gate_blocked"
  | "store.read"
  | "store.write"
  | "store.migration"
  | "planning.review_saved"
  | "planner.replan_requested"
  | "planner.replan_exhausted"
  | "feedback.recorded"
  | "history.preference_snapshot"
  | "agenda.snapshot"
  | "error";

export type LogEvent = {
  timestamp: string;
  component: string;
  eventType: LogEventType;
  requestId?: string;
  planId?: string;
  traceId?: string;
  payload: Record<string, unknown>;
};

function ensureLogDir() {
  const dir = dirname(logPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

function sanitize(value: unknown): unknown {
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }

  return value;
}

export function getEventLogPath(): string {
  return logPath;
}

export function logEvent(event: Omit<LogEvent, "timestamp">): void {
  ensureLogDir();

  const record: LogEvent = {
    timestamp: new Date().toISOString(),
    ...event,
    payload: Object.fromEntries(Object.entries(event.payload).map(([key, value]) => [key, sanitize(value)])),
  };

  appendFileSync(logPath, `${JSON.stringify(record)}\n`);
}
