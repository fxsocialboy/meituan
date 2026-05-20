import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
const logSuffix = process.env.VITEST_WORKER_ID ? `-${process.env.VITEST_WORKER_ID}` : "";
const logPath = resolve(process.cwd(), ".claude", "tmp", `outing-agent-events${logSuffix}.jsonl`);
function ensureLogDir() {
    const dir = dirname(logPath);
    if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
    }
}
function sanitize(value) {
    if (value instanceof Error) {
        return {
            name: value.name,
            message: value.message,
            stack: value.stack,
        };
    }
    return value;
}
export function getEventLogPath() {
    return logPath;
}
export function logEvent(event) {
    ensureLogDir();
    const record = {
        timestamp: new Date().toISOString(),
        ...event,
        payload: Object.fromEntries(Object.entries(event.payload).map(([key, value]) => [key, sanitize(value)])),
    };
    appendFileSync(logPath, `${JSON.stringify(record)}\n`);
}
