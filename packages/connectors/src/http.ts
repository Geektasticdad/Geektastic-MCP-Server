/**
 * Shared HTTP plumbing for connector clients: one place that turns Node's
 * opaque `TypeError: fetch failed` into a message that says *why* the app
 * couldn't be reached, applies a timeout, and reports every upstream request
 * to the server's logger.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** How long one upstream request may take before it's abandoned. */
export const UPSTREAM_TIMEOUT_MS = 30_000;

export interface UpstreamRequestEvent {
  /** Connector display name, e.g. "Family Tree". */
  app: string;
  method: string;
  /** Origin + path only: the query string is dropped (it can hold search text such as people's names). */
  url: string;
  /** HTTP status; absent when no response came back. */
  status?: number;
  durationMs: number;
  /** Set when the request failed: the network cause, or the API's error message. */
  error?: string;
}

type UpstreamLogger = (event: UpstreamRequestEvent) => void;

let upstreamLogger: UpstreamLogger | null = null;

/** The server installs this once at startup; connectors stay free of logging dependencies. */
export function setUpstreamLogger(logger: UpstreamLogger | null): void {
  upstreamLogger = logger;
}

function report(event: UpstreamRequestEvent): void {
  try {
    upstreamLogger?.(event);
  } catch {
    // Logging must never break a tool call.
  }
}

function stripQuery(url: string): string {
  const i = url.indexOf("?");
  return i === -1 ? url : url.slice(0, i);
}

/** Thrown when the app's API answers with a non-2xx status. */
export class UpstreamHttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "UpstreamHttpError";
  }
}

/** Thrown when no HTTP response came back at all (DNS, refused, TLS, timeout...). */
export class UpstreamNetworkError extends Error {
  constructor(
    message: string,
    public readonly code: string | undefined,
  ) {
    super(message);
    this.name = "UpstreamNetworkError";
  }
}

interface ErrnoLike {
  code?: string;
  message?: string;
  name?: string;
  hostname?: string;
  address?: string;
  port?: number;
  cause?: unknown;
  errors?: unknown[];
}

/** Walks `cause` (and AggregateError's `errors`) to the most specific error, the one with a `code`. */
function rootCause(err: unknown): ErrnoLike | undefined {
  let current = err as ErrnoLike | undefined;
  for (let depth = 0; current && depth < 6; depth++) {
    if (current.code) return current;
    if (Array.isArray(current.errors) && current.errors.length > 0) {
      current = current.errors[0] as ErrnoLike;
      continue;
    }
    if (!current.cause) return current;
    current = current.cause as ErrnoLike;
  }
  return current;
}

const TLS_CODES = new Set([
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

function hintFor(code: string | undefined, isTimeout: boolean): string {
  if (isTimeout) {
    return `no answer within ${UPSTREAM_TIMEOUT_MS / 1000}s. Is the app up, and is a firewall dropping traffic from the MCP server?`;
  }
  switch (code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "the host name doesn't resolve from the MCP server. Check the connection's base URL, and that DNS works inside the MCP server's container.";
    case "ECONNREFUSED":
      return "nothing is accepting connections there. Is the app running, and is the port in the base URL right?";
    case "ECONNRESET":
    case "UND_ERR_SOCKET":
      return "the connection was dropped mid-request, often by a reverse proxy, or by http:// vs https:// pointing at the wrong port.";
    case "ETIMEDOUT":
    case "UND_ERR_CONNECT_TIMEOUT":
      return "connecting timed out. Is the host up, and reachable from the MCP server's network?";
    case "EHOSTUNREACH":
    case "ENETUNREACH":
      return "there's no network route from the MCP server to that host.";
    case "ERR_SSL_TLSV1_UNRECOGNIZED_NAME":
      return (
        "the server at that address doesn't host this host name, so it refused the TLS handshake. The MCP server's " +
        "DNS probably resolves the name to a different server than the public one (a local DNS record pointing at a " +
        "reverse proxy that has no site for it). Compare the address below with the public DNS answer."
      );
    case "EPROTO":
    case "ERR_SSL_WRONG_VERSION_NUMBER":
      return "the TLS handshake failed. The base URL may say https:// for a port that only speaks http://.";
    default:
      if (code && (TLS_CODES.has(code) || code.startsWith("CERT_") || code.startsWith("ERR_TLS"))) {
        return "the app's TLS certificate isn't trusted by the MCP server (self-signed, expired, or for another host name).";
      }
      if (code?.startsWith("ERR_SSL_")) {
        return "the TLS handshake failed, so the server at that address may not be the app (check which address the name resolves to).";
      }
      return "";
  }
}

/** A one-line explanation of a failed fetch, e.g. "ECONNREFUSED 10.0.0.5:8995 — nothing is accepting connections there…". */
export function describeNetworkError(err: unknown): { code: string | undefined; text: string } {
  const top = err as ErrnoLike | undefined;
  const isTimeout = top?.name === "TimeoutError" || top?.name === "AbortError";
  const root = rootCause(err);
  const code = isTimeout ? "TIMEOUT" : root?.code;
  const where = root?.address ? `${root.address}${root.port ? `:${root.port}` : ""}` : (root?.hostname ?? "");
  const detail = isTimeout
    ? "timed out"
    : [root?.code, where].filter(Boolean).join(" ") || root?.message || top?.message || String(err);
  const hint = hintFor(root?.code, isTimeout);
  return { code, text: hint ? `${detail}: ${hint}` : detail };
}

/**
 * Which addresses the MCP server resolves the URL's host to, e.g. "family.example.com resolved to
 * 10.0.0.5". Most connection failures are split DNS or a stale record, so this is the first thing to
 * compare. Empty for IP-literal hosts or when the lookup itself fails (ENOTFOUND says that already).
 */
async function resolvedAddresses(url: string): Promise<string> {
  try {
    const host = new URL(url).hostname;
    if (!host || isIP(host.replace(/^\[|\]$/g, ""))) return "";
    const found = await lookup(host, { all: true });
    return found.length ? `${host} resolved to ${found.map((a) => a.address).join(", ")}` : "";
  } catch {
    return "";
  }
}

/** An HTML error page (proxy, web server, login) becomes its title, not a wall of markup. */
function summarizeNonJson(text: string): string {
  if (!/^\s*</.test(text)) return text;
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(text)?.[1]?.trim();
  return `an HTML page${title ? ` ("${title}")` : ""} instead of JSON, so the base URL may point at the wrong site or path`;
}

/**
 * One JSON request for a connector client. Adds a timeout, turns network
 * failures into an UpstreamNetworkError naming the cause, treats a 2xx body
 * that isn't JSON (an HTML login or proxy page, usually) as a wrong base URL,
 * and throws UpstreamHttpError for non-2xx with `formatError`'s message.
 * Every request is reported once to the server's logger (method, URL without
 * query, status, duration, error). `app` is the connector's display name.
 */
export async function upstreamJson<T>(
  app: string,
  url: string,
  init: RequestInit,
  formatError: (status: number, body: unknown, text: string, statusText: string) => string,
): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const logUrl = stripQuery(url);
  const started = Date.now();
  const done = (status: number | undefined, error?: string) =>
    report({ app, method, url: logUrl, status, durationMs: Date.now() - started, error });

  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    text = await res.text();
  } catch (err) {
    const { code, text: why } = describeNetworkError(err);
    let origin = url;
    try {
      origin = new URL(url).origin;
    } catch {
      // keep the raw URL
    }
    const resolved = await resolvedAddresses(url);
    const text = resolved ? `${why} [${resolved}]` : why;
    done(undefined, text);
    throw new UpstreamNetworkError(`${app} unreachable at ${origin} (${text})`, code);
  }

  let body: unknown;
  let parsed = true;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = false;
  }

  if (!res.ok) {
    const errorText = parsed ? text : summarizeNonJson(text);
    const message = `${app} API ${res.status}: ${formatError(res.status, body, errorText, res.statusText)}`;
    done(res.status, message);
    throw new UpstreamHttpError(message, res.status);
  }
  if (!parsed) {
    const type = res.headers.get("content-type") ?? "unknown content type";
    const message =
      `${app} API returned a non-JSON response (${res.status}, ${type}) from ${logUrl}. ` +
      "Check that the connection's base URL is the app's root address, with no path.";
    done(res.status, message);
    throw new UpstreamHttpError(message, res.status);
  }
  done(res.status);
  return body as T;
}
