import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "../api/client";
import type { ServerLogEntry, ServerLogLevel } from "@geektastic/shared";

const levelClass: Record<ServerLogLevel, string> = {
  debug: "text-slate-500",
  info: "text-sky-400",
  warn: "text-amber-400",
  error: "text-red-400",
};

/**
 * The server's own recent log: health checks, failed requests to connected
 * apps (with the network cause), failed tool/prompt calls, startup. Admin only.
 */
export function ServerLog({ connectionId }: { connectionId?: string }) {
  const [level, setLevel] = useState<ServerLogLevel>("info");

  const { data, isLoading, error } = useQuery({
    queryKey: ["server-log", level, connectionId],
    queryFn: async () => {
      const params = new URLSearchParams({ level });
      if (connectionId) params.set("connectionId", connectionId);
      const res = await api.get<{ entries: ServerLogEntry[] }>(`/api/logs/server?${params.toString()}`);
      return res.entries;
    },
    refetchInterval: 10000,
  });

  const entries = data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={level}
          onChange={(e) => setLevel(e.target.value as ServerLogLevel)}
          className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
        >
          <option value="debug">Debug and up</option>
          <option value="info">Info and up</option>
          <option value="warn">Warnings and errors</option>
          <option value="error">Errors only</option>
        </select>
        <p className="text-xs text-slate-500">
          Kept in memory (the last 500 lines), so it starts empty after a restart. The container's logs have the same
          lines. Successful requests to connected apps are only logged with LOG_LEVEL=debug.
        </p>
      </div>

      {error && (
        <div className="max-w-2xl rounded-md bg-red-950 px-3 py-2 text-sm text-red-300">
          {error instanceof ApiError ? error.message : "Failed to load the server log"}
        </div>
      )}

      {isLoading ? (
        <p className="text-slate-400">Loading...</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-slate-800">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-slate-900 text-slate-400">
              <tr>
                <th className="px-4 py-2">When</th>
                <th className="px-4 py-2">Level</th>
                <th className="px-4 py-2">Source</th>
                <th className="px-4 py-2">Message</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const details = Object.entries(entry.details);
                return (
                  <tr key={entry.id} className="border-t border-slate-800 align-top">
                    <td className="whitespace-nowrap px-4 py-2 text-slate-400">
                      {new Date(entry.at).toLocaleString()}
                    </td>
                    <td className={`px-4 py-2 font-medium uppercase ${levelClass[entry.level]}`}>{entry.level}</td>
                    <td className="px-4 py-2 text-xs text-slate-300">
                      <div className="font-mono">{entry.scope}</div>
                      {entry.connectionName && !connectionId && (
                        <div className="text-slate-500">{entry.connectionName}</div>
                      )}
                    </td>
                    <td className="px-4 py-2 text-slate-200">
                      <div className="whitespace-pre-wrap break-words">{entry.message}</div>
                      {details.length > 0 && (
                        <div className="mt-1 font-mono text-xs text-slate-500">
                          {details.map(([key, value]) => `${key}=${String(value)}`).join("  ")}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-3 text-slate-500">
                    Nothing logged at this level since the server started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
