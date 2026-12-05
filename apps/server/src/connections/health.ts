import type { HealthCheckResult } from "@geektastic/connectors";
import { getConnector } from "@geektastic/connectors";
import { decryptSecret } from "../crypto/secrets.js";
import { log, withLogContext } from "../logging/logger.js";

interface ConnectionRowLike {
  id: string;
  name: string;
  appType: string;
  baseUrl: string;
  encryptedCredentials: string;
}

/** Last known result per connection, so background checks log changes instead of every poll. */
const lastOk = new Map<string, boolean>();

/**
 * Runs a connection's health check and logs the outcome.
 * - "test" (the admin pressed Test now): always logged.
 * - "background" (connections list, dashboard): logged only when the result
 *   changes, i.e. the first failure and the recovery, so polling doesn't flood the log.
 */
export async function checkConnectionHealth(
  row: ConnectionRowLike,
  source: "test" | "background",
): Promise<HealthCheckResult> {
  const connector = getConnector(row.appType);
  if (!connector) return { ok: false, detail: `Unknown connector "${row.appType}"` };

  const started = Date.now();
  const result = await withLogContext(
    { connectionId: row.id, connectionName: row.name, action: "health check", quietUpstream: true },
    async (): Promise<HealthCheckResult> => {
      try {
        const credentials = decryptSecret<Record<string, unknown>>(row.encryptedCredentials);
        return await connector.healthCheck({ baseUrl: row.baseUrl, ...credentials });
      } catch (err) {
        return { ok: false, detail: err instanceof Error ? err.message : String(err) };
      }
    },
  );

  const previous = lastOk.get(row.id);
  lastOk.set(row.id, result.ok);
  const details = { app: connector.displayName, baseUrl: row.baseUrl, ms: Date.now() - started, source };
  await withLogContext({ connectionId: row.id, connectionName: row.name, action: "health check" }, async () => {
    if (!result.ok && (source === "test" || previous !== false)) {
      log.warn("health", `Health check failed: ${result.detail ?? "no detail"}`, details);
    } else if (result.ok && source === "test") {
      log.info("health", `Health check passed: ${result.detail ?? "ok"}`, details);
    } else if (result.ok && previous === false) {
      log.info("health", `Connection recovered: ${result.detail ?? "ok"}`, details);
    }
  });
  return result;
}
