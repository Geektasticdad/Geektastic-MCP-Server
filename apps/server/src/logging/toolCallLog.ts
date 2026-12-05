import { prisma } from "../db.js";
import { log } from "./logger.js";

interface LogToolCallInput {
  mcpTokenId?: string | null;
  oauthAccessTokenId?: string | null;
  connectionId: string | null;
  toolName: string;
  status: "success" | "error";
  durationMs: number;
  errorSummary?: string | null;
}

export async function logToolCall(input: LogToolCallInput): Promise<void> {
  if (input.status === "error") {
    // Also to stdout and the Server Log, so failures show up in `docker logs`.
    log.warn("tool", `${input.toolName} failed: ${input.errorSummary ?? "no detail"}`, { ms: input.durationMs });
  }
  // A failed log write must not turn a successful call into a failed one.
  try {
    await prisma.toolCallLog.create({
      data: {
        tokenId: input.mcpTokenId ?? null,
        oauthAccessTokenId: input.oauthAccessTokenId ?? null,
        connectionId: input.connectionId,
        toolName: input.toolName,
        status: input.status,
        durationMs: input.durationMs,
        errorSummary: input.errorSummary?.slice(0, 1000) ?? null,
      },
    });
  } catch (err) {
    log.error("tool", `Couldn't write the tool call log for ${input.toolName}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
