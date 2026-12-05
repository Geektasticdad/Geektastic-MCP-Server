import { AsyncLocalStorage } from "node:async_hooks";
import type { ServerLogEntry, ServerLogLevel } from "@geektastic/shared";
import { setUpstreamLogger, type UpstreamRequestEvent } from "@geektastic/connectors";
import { env } from "../env.js";

/**
 * The server's operational log. Each entry is written to stdout/stderr as one
 * line (so `docker logs` / Portainer show it) and kept in a ring buffer that
 * the Web UI reads (Activity -> Server Log). The buffer is in memory only: it
 * starts empty after a restart. Never pass secrets, tokens or tool arguments.
 */

const LEVELS: Record<ServerLogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const BUFFER_SIZE = 500;

const buffer: ServerLogEntry[] = [];
let nextId = 1;

/** Which connection the current async work is for, so upstream requests can be attributed. */
interface LogContext {
  connectionId: string;
  connectionName: string;
  /** The tool, prompt, or "health check" that triggered the work. */
  action: string;
  /**
   * Log this work's upstream requests at debug level only. Health checks set
   * it: their own line already carries the cause, and the dashboard polls them.
   */
  quietUpstream?: boolean;
}

const context = new AsyncLocalStorage<LogContext>();

/** Runs `fn` with log entries (including connectors' upstream requests) attributed to this connection. */
export function withLogContext<T>(ctx: LogContext, fn: () => Promise<T>): Promise<T> {
  return context.run(ctx, fn);
}

type Details = Record<string, string | number | boolean | null | undefined>;

function formatLine(entry: ServerLogEntry): string {
  const parts = [entry.at, entry.level.toUpperCase().padEnd(5), `[${entry.scope}]`];
  if (entry.connectionName) parts.push(`(${entry.connectionName})`);
  parts.push(entry.message);
  for (const [key, value] of Object.entries(entry.details)) {
    const text = String(value);
    parts.push(`${key}=${/\s/.test(text) ? JSON.stringify(text) : text}`);
  }
  return parts.join(" ");
}

function write(level: ServerLogLevel, scope: string, message: string, details: Details = {}): void {
  if (LEVELS[level] < LEVELS[env.LOG_LEVEL]) return;
  const ctx = context.getStore();
  const clean: ServerLogEntry["details"] = {};
  for (const [key, value] of Object.entries(details)) {
    if (value !== undefined) clean[key] = value;
  }
  const entry: ServerLogEntry = {
    id: nextId++,
    at: new Date().toISOString(),
    level,
    scope,
    message,
    connectionId: ctx?.connectionId ?? null,
    connectionName: ctx?.connectionName ?? null,
    details: clean,
  };
  buffer.push(entry);
  if (buffer.length > BUFFER_SIZE) buffer.shift();
  const line = formatLine(entry);
  if (level === "error" || level === "warn") console.error(line);
  else console.log(line);
}

export const log = {
  debug: (scope: string, message: string, details?: Details) => write("debug", scope, message, details),
  info: (scope: string, message: string, details?: Details) => write("info", scope, message, details),
  warn: (scope: string, message: string, details?: Details) => write("warn", scope, message, details),
  error: (scope: string, message: string, details?: Details) => write("error", scope, message, details),
};

export interface LogQuery {
  minLevel?: ServerLogLevel;
  connectionId?: string;
  limit?: number;
}

/** Newest first. */
export function recentLogEntries({ minLevel = "debug", connectionId, limit = 200 }: LogQuery = {}): ServerLogEntry[] {
  const out: ServerLogEntry[] = [];
  for (let i = buffer.length - 1; i >= 0 && out.length < limit; i--) {
    const entry = buffer[i]!;
    if (LEVELS[entry.level] < LEVELS[minLevel]) continue;
    if (connectionId && entry.connectionId !== connectionId) continue;
    out.push(entry);
  }
  return out;
}

/**
 * Connectors report each request they make to their app. Failures and auth
 * problems are warnings; other 4xx (a 404 for a wrong id, a 422 validation
 * error) are info; successes are debug, so they only appear with
 * LOG_LEVEL=debug.
 */
function logUpstream(event: UpstreamRequestEvent): void {
  const ctx = context.getStore();
  const details: Details = {
    method: event.method,
    url: event.url,
    status: event.status ?? null,
    ms: event.durationMs,
    for: ctx?.action,
  };
  if (ctx?.quietUpstream) {
    log.debug("upstream", event.error ?? `${event.app} API ${event.status}`, details);
  } else if (event.status === undefined) {
    log.warn("upstream", `${event.app} request failed: ${event.error ?? "no response"}`, details);
  } else if (event.status === 401 || event.status === 403 || event.status >= 500) {
    log.warn("upstream", event.error ?? `${event.app} API ${event.status}`, details);
  } else if (event.status >= 400 || event.error) {
    log.info("upstream", event.error ?? `${event.app} API ${event.status}`, details);
  } else {
    log.debug("upstream", `${event.app} API ${event.status}`, details);
  }
}

/** Call once at startup. */
export function installProcessLogging(): void {
  setUpstreamLogger(logUpstream);
  process.on("unhandledRejection", (reason) => {
    log.error("server", `Unhandled promise rejection: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`);
  });
  process.on("uncaughtException", (err) => {
    log.error("server", `Uncaught exception: ${err.stack ?? err.message}`);
    process.exit(1);
  });
}
