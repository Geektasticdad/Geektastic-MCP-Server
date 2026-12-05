import { prisma } from "../db.js";
import { log } from "./logger.js";

interface LogPromptCallInput {
  mcpTokenId?: string | null;
  oauthAccessTokenId?: string | null;
  connectionId: string | null;
  promptName: string;
  status: "success" | "error";
  durationMs: number;
  errorSummary?: string | null;
}

export async function logPromptCall(input: LogPromptCallInput): Promise<void> {
  if (input.status === "error") {
    // Also to stdout and the Server Log, so failures show up in `docker logs`.
    log.warn("prompt", `${input.promptName} failed: ${input.errorSummary ?? "no detail"}`, { ms: input.durationMs });
  }
  // A failed log write must not turn a successful call into a failed one.
  try {
    await prisma.promptCallLog.create({
      data: {
        tokenId: input.mcpTokenId ?? null,
        oauthAccessTokenId: input.oauthAccessTokenId ?? null,
        connectionId: input.connectionId,
        promptName: input.promptName,
        status: input.status,
        durationMs: input.durationMs,
        errorSummary: input.errorSummary?.slice(0, 1000) ?? null,
      },
    });
  } catch (err) {
    log.error("prompt", `Couldn't write the prompt call log for ${input.promptName}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
