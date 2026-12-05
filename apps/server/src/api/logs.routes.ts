import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAdmin, requireAuth } from "../auth/middleware.js";
import { recentLogEntries } from "../logging/logger.js";
import type { ToolCallLogEntry } from "@geektastic/shared";

export const logsRouter = Router();
logsRouter.use(requireAuth);

const querySchema = z.object({
  status: z.enum(["success", "error"]).optional(),
  toolName: z.string().optional(),
  connectionId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().optional(),
});

logsRouter.get("/", async (req, res) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { status, toolName, connectionId, limit, cursor } = parsed.data;

  const rows = await prisma.toolCallLog.findMany({
    where: {
      status,
      toolName: toolName ? { contains: toolName, mode: "insensitive" } : undefined,
      connectionId: connectionId ?? undefined,
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
  });

  const logs: ToolCallLogEntry[] = rows.map((row) => ({
    id: row.id,
    connectionId: row.connectionId,
    toolName: row.toolName,
    status: row.status,
    durationMs: row.durationMs,
    errorSummary: row.errorSummary,
    createdAt: row.createdAt.toISOString(),
  }));

  res.json({ logs, nextCursor: rows.length === limit ? rows[rows.length - 1]?.id : null });
});

const serverLogQuerySchema = z.object({
  level: z.enum(["debug", "info", "warn", "error"]).default("info"),
  connectionId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

/**
 * The server's own recent log (health checks, failed upstream requests, failed
 * calls, startup), newest first. In memory only, so it starts empty after a
 * restart; `docker logs` has the same lines. Admin only: it names hosts.
 */
logsRouter.get("/server", requireAdmin, (req, res) => {
  const parsed = serverLogQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { level, connectionId, limit } = parsed.data;
  res.json({ entries: recentLogEntries({ minLevel: level, connectionId, limit }) });
});
